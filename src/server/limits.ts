// Against spam and floods, without asking another company who is human. Nothing here is written to
// the disk: which address sent what is forgotten after an hour, or when the page starts again.
import { createHmac, createPublicKey, type KeyObject, randomBytes, verify } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIPv6 } from "node:net";
import { same } from "../shared/bytes.ts";
import { message, type Purpose, readOwner } from "../shared/sign.ts";
import { enough } from "../shared/work.ts";

const MB = 1024 * 1024;
const HOUR = 3_600_000;

/** Who asks. Somebody with IPv6 has at least a /64 to choose from, and often a /48. */
export interface From {
  key: string;
  wide: string | null;
}
function whole(address: string): string[] {
  const [front = "", back] = address.split("%")[0]!.split("::") as [string, string?];
  const [a, b] = [front, back ?? ""].map((s) => (s ? s.split(":") : []));
  const middle = back === undefined ? [] : Array<string>(Math.max(0, 8 - a!.length - b!.length)).fill("0");
  return [...a!, ...middle, ...b!].map((x) => x.replace(/^0+(?=.)/, "").toLowerCase());
}
/** Behind proxies it is the address that the first of ours wrote down. Some write a port after it. */
export function addressOf(req: IncomingMessage, proxies: number): From {
  const said = proxies ? String(req.headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean) : [];
  const text = (said.at(-proxies) ?? req.socket.remoteAddress ?? "").replace(/^\[(.*)\](:\d+)?$/, "$1").replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1").replace(/^::ffff:(?=\d+\.)/i, "");
  if (!isIPv6(text)) return { key: text, wide: null };
  const parts = whole(text);
  return { key: parts.slice(0, 4).join(":"), wide: parts.slice(0, 3).join(":") };
}

/**
 * How hard the calculation is, in bits. The page never shuts because many have written: it costs
 * more to be the next one instead. Large reports cost more too, and so do all when the disk fills.
 */
export function hardness(least: number, { size, today, day, used }: { size: number; today: number; day: number; used: number }): number {
  const large = Math.max(0, Math.ceil(Math.log2(size / (4 * MB))));
  const busy = today < day ? 0 : 1 + Math.floor((today - day) / Math.max(1, day / 2));
  const full = used > 0.75 ? 4 : used > 0.5 ? 2 : 0;
  // More than this takes a phone minutes.
  return Math.max(least, Math.min(24, least + large + busy + full));
}

export class Tasks {
  #key = randomBytes(32);
  #used = new Map<string, number>();
  #sign = (text: string) => createHmac("sha256", this.#key).update(text).digest("hex").slice(0, 32);
  make(bits: number, size: number, now = Date.now()): { task: string; bits: number } {
    const text = `${now + HOUR}.${randomBytes(9).toString("hex")}.${bits}.${size}`;
    return { task: `${text}.${this.#sign(text)}`, bits };
  }
  /** Each task is good for one report, that isn't larger than was said. */
  done(header: string | undefined, size: number, now = Date.now()): boolean {
    const m = /^((\d{13})\.[0-9a-f]{18}\.(\d{1,2})\.(\d{1,12}))\.([0-9a-f]{32}) (\d{1,15})$/.exec(header ?? "");
    if (!m || !same(this.#sign(m[1]!), m[5]!) || Number(m[2]) < now || size > Number(m[4]) || this.#used.has(m[1]!)) return false;
    if (!enough(`${m[1]}.${m[5]}`, Number(m[6]), Number(m[3]))) return false;
    for (const [task, ends] of this.#used) if (ends < now) this.#used.delete(task);
    this.#used.set(m[1]!, Number(m[2]));
    return true;
  }
}

type Count = [key: string, most: number];
/** The same limit for one address, and four times as much for the net around it. */
export const each = (what: string, { key, wide }: From, most: number): Count[] => [[`${what} ${key}`, most], ...(wide ? [[`${what} ${wide}::`, most * 4] as Count] : [])];

/** What happened in the last hour, by whom. */
export class Counter {
  #times = new Map<string, number[]>();
  #reports: number[] = [];
  #swept = 0;
  fits(counts: Count[], now = Date.now()): boolean {
    return counts.every(([key, most]) => (this.#times.get(key) ?? []).filter((t) => now - t < HOUR).length < most);
  }
  count(counts: Count[], now = Date.now()): void {
    for (const [key] of counts) this.#times.set(key, [...(this.#times.get(key) ?? []).filter((t) => now - t < HOUR), now]);
    if (now - this.#swept < 60_000) return;
    this.#swept = now;
    for (const [key, times] of this.#times) if (now - times.at(-1)! >= HOUR) this.#times.delete(key);
  }
  report(now = Date.now()): void {
    this.#reports.push(now);
  }
  /** New reports from everybody in the last day. */
  today(now = Date.now()): number {
    this.#reports = this.#reports.filter((t) => now - t < 24 * HOUR);
    return this.#reports.length;
  }
}

/** How many are doing something right now, so that nobody holds the door for the others. */
export class Inside {
  #now = new Map<string, number>();
  enter(counts: Count[]): (() => void) | null {
    if (counts.some(([key, most]) => (this.#now.get(key) ?? 0) >= most)) return null;
    for (const [key] of counts) this.#now.set(key, (this.#now.get(key) ?? 0) + 1);
    let left = false;
    return () => {
      if (left) return;
      left = true;
      for (const [key] of counts) {
        const n = this.#now.get(key)! - 1;
        if (n) this.#now.set(key, n);
        else this.#now.delete(key);
      }
    };
  }
}

const keys = new Map<string, KeyObject>();
/** The same as `signedBy`, with the server's own code, which is ten times as fast. */
export function quickly(owner: string, purpose: Purpose, about: string, content: Uint8Array, signature: Uint8Array): boolean {
  let key = keys.get(owner);
  if (!key) keys.set(owner, (key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), readOwner(owner)]), format: "der", type: "spki" })));
  return verify(null, message(purpose, about, content), key, signature);
}
