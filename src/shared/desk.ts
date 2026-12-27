// How the company's side talks to its page: every question is signed with the key whose public
// half the page knows as OWNER. There is no password that could be stolen from the server.
import { bytesToHex, hexToBytes, randomBytes } from "@noble/hashes/utils.js";
import * as z from "zod";
import { hash, utf8 } from "./bytes.ts";
import { sign, signedBy } from "./sign.ts";

/** How far two clocks may be apart. */
export const MINUTES = 5;
const about = (method: string, path: string, at: string, once: string) => `${method} ${path} ${at} ${once}`;

/** For the header `authorization`. It covers what is asked, when, and a hash of what is sent. */
export function signature(secret: string, address: string, method: string, path: string, body: Uint8Array): string {
  const at = new Date().toISOString();
  const once = bytesToHex(randomBytes(12));
  const content = hash(body);
  return `Flawtrail ${at} ${once} ${content} ${bytesToHex(sign(secret, "desk", `${address} ${about(method, path, at, once)}`, utf8(content)))}`;
}

/** Who signed a question is known, but one that was overheard could be sent again. So each counts once. */
export class Doorkeeper {
  #seen = new Map<string, number>();
  #owner: string;
  #address: string;
  constructor(owner: string, address: string) {
    this.#owner = owner;
    this.#address = address;
  }
  /** Says no before anything is read. What comes back is the hash that the content has to have. */
  lets(header: string | undefined, method: string, path: string, now = Date.now()): string | null {
    const m = /^Flawtrail (\S{20,30}) ([0-9a-f]{24}) ([0-9a-f]{64}) ([0-9a-f]{128})$/.exec(header ?? "");
    if (!m) return null;
    const [, at, once, content, signed] = m as unknown as [string, string, string, string, string];
    if (!(Math.abs(now - Date.parse(at)) <= MINUTES * 60_000) || this.#seen.has(once)) return null;
    if (!signedBy(this.#owner, "desk", `${this.#address} ${about(method, path, at, once)}`, utf8(content), hexToBytes(signed))) return null;
    for (const [old, time] of this.#seen) if (now - time > 2 * MINUTES * 60_000) this.#seen.delete(old);
    this.#seen.set(once, now);
    return content;
  }
}

export const Waiting = z.object({ box: z.string(), number: z.string(), id: z.string(), at: z.string(), size: z.number(), first: z.boolean() });
export type Waiting = z.infer<typeof Waiting>;
export const Status = z.object({ version: z.string(), address: z.string(), key: z.string(), published: z.string().nullable(), waiting: z.array(Waiting) });
export type Status = z.infer<typeof Status>;
