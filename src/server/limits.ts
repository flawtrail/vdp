// Against spam and floods, without asking another company who is human. Nothing here is written to
// the disk: which address sent what is forgotten after an hour, or when the page starts again.
import { createHmac, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { same } from "../shared/bytes.ts";
import { enough } from "../shared/work.ts";
import type { Limits } from "./config.ts";

const HOUR = 3_600_000;

/** Who asks. Behind proxies it is the address that the first of ours wrote down. */
export function addressOf(req: IncomingMessage, proxies: number): string {
  const said = proxies ? String(req.headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean) : [];
  const address = (said.at(-proxies) ?? req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  // Somebody with IPv6 has at least this many addresses to choose from.
  return address.includes(":") ? address.split(":").slice(0, 4).join(":") : address;
}

export class Tasks {
  #key = randomBytes(32);
  #used = new Map<string, number>();
  readonly bits: number;
  constructor(bits: number) {
    this.bits = bits;
  }
  #sign = (text: string) => createHmac("sha256", this.#key).update(text).digest("hex").slice(0, 32);
  make(now = Date.now()): { task: string; bits: number } {
    const text = `${now + HOUR}.${randomBytes(9).toString("hex")}`;
    return { task: `${text}.${this.#sign(text)}`, bits: this.bits };
  }
  /** Each task is good for one report. */
  done(header: string | undefined, now = Date.now()): boolean {
    const m = /^((\d{13})\.[0-9a-f]{18})\.([0-9a-f]{32}) (\d{1,15})$/.exec(header ?? "");
    if (!m || !same(this.#sign(m[1]!), m[3]!) || Number(m[2]) < now || this.#used.has(m[1]!)) return false;
    if (!enough(`${m[1]}.${m[3]}`, Number(m[4]), this.bits)) return false;
    for (const [task, ends] of this.#used) if (ends < now) this.#used.delete(task);
    this.#used.set(m[1]!, Number(m[2]));
    return true;
  }
}

export class Counter {
  #limits: Limits;
  #from = new Map<string, number[]>();
  #all: number[] = [];
  constructor(limits: Limits) {
    this.#limits = limits;
  }
  /** Whether one more may come, and from whom it is too much. */
  allows(address: string, now = Date.now()): "yes" | "you" | "all" {
    this.#all = this.#all.filter((t) => now - t < 24 * HOUR);
    for (const [who, times] of this.#from) if (now - times.at(-1)! >= HOUR) this.#from.delete(who);
    const mine = (this.#from.get(address) ?? []).filter((t) => now - t < HOUR);
    if (mine.length >= this.#limits.hour) return "you";
    return this.#all.length >= this.#limits.day ? "all" : "yes";
  }
  #inside = new Map<string, number>();
  /** At most two at a time from one address, so nobody holds the door for the others. */
  enter(address: string): (() => void) | null {
    const n = this.#inside.get(address) ?? 0;
    if (n >= 2) return null;
    this.#inside.set(address, n + 1);
    return () => {
      const left = (this.#inside.get(address) ?? 1) - 1;
      if (left > 0) this.#inside.set(address, left);
      else this.#inside.delete(address);
    };
  }
  count(address: string, now = Date.now()): void {
    this.#all.push(now);
    this.#from.set(address, [...(this.#from.get(address) ?? []).filter((t) => now - t < HOUR), now]);
  }
}
