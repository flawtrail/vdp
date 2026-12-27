// The private link of somebody who reports. One secret of 160 bits is all they keep, after the #
// in the address, where browsers don't send it anywhere. Everything else is made from it:
//
//   door      shows the server that you may look in your box. It keeps only a hash of it.
//   box       names the place on the server where the answers wait. It is made from the door, so
//             the server sees at once whether the two belong together.
//   identity  opens what is sealed for you. It never leaves the browser.
//   hand      signs what you write later, so the company knows it is still you. Neither does it.
//
// None of them can be turned back into the secret, or into one of the others.
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { bech32 } from "@scure/base";
import { utf8 } from "./bytes.ts";
import { SECRET } from "./sign.ts";

// Without the letters that look like digits, so it can be read out loud or written down.
const LETTERS = "0123456789abcdefghjkmnpqrstvwxyz";
const BYTES = 20;
const LENGTH = (BYTES * 8) / 5;

function spell(bytes: Uint8Array): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += LETTERS[(value >>> bits) & 31];
      value &= (1 << bits) - 1;
    }
  }
  return bits ? out + LETTERS[(value << (5 - bits)) & 31] : out;
}

/** A new secret, in groups of four. */
export const makeSecret = (): string => spell(randomBytes(BYTES)).match(/.{4}/g)!.join("-");

/** The secret in what somebody pasted: a whole link, or only its end. Null when it isn't all there. */
export function readSecret(text: string): string | null {
  const plain = text
    .slice(text.lastIndexOf("#") + 1)
    .toLowerCase()
    .replace(/[\s-]/g, "")
    .replaceAll("o", "0")
    .replace(/[il]/g, "1");
  if (plain.length !== LENGTH || [...plain].some((c) => !LETTERS.includes(c))) return null;
  return plain.match(/.{4}/g)!.join("-");
}

export interface Keys {
  box: string;
  door: string;
  identity: string;
  hand: string;
}

export function keysOf(secret: string): Keys {
  const whole = readSecret(secret);
  if (!whole) throw new Error("That isn't a whole secret.");
  const from = utf8(whole.replaceAll("-", ""));
  const derive = (use: string, length: number) => hkdf(sha256, from, utf8("flawtrail-vdp/1"), utf8(use), length);
  const door = bytesToHex(derive("door", 32));
  return {
    box: boxOf(door),
    door,
    identity: bech32.encodeFromBytes("AGE-SECRET-KEY-PQ-", derive("identity", 32)).toUpperCase(),
    hand: bech32.encodeFromBytes(SECRET, derive("hand", 32)).toUpperCase(),
  };
}

/** The box that a door belongs to. */
export const boxOf = (door: string): string => spell(sha256(utf8(`flawtrail-vdp/1 box\0${door}`)).slice(0, 10));
export const isBox = (text: string): boolean => /^[0-9a-hjkmnp-tv-z]{16}$/.test(text);
