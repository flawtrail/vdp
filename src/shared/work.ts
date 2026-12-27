// A short calculation that the browser does before it sends, instead of a CAPTCHA from another
// company. One report costs a second or two, and more when it is large or when many come in a day:
// see `hardness` in src/server/limits.ts.
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8 } from "./bytes.ts";

export function enough(task: string, answer: number, bits: number): boolean {
  // Without this, an answer from something that isn't our server would be looked for forever.
  if (!(bits >= 0 && bits <= 32)) throw new Error("That isn't a calculation.");
  if (!Number.isSafeInteger(answer) || answer < 0) return false;
  const h = sha256(utf8(`${task}.${answer}`));
  let zeros = 0;
  for (const byte of h) {
    if (byte) return zeros + Math.clz32(byte) - 24 >= bits;
    zeros += 8;
  }
  return true;
}

export function work(task: string, bits: number): number {
  for (let answer = 0; ; answer++) if (enough(task, answer, bits)) return answer;
}
