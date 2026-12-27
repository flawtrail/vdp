// Signing shows who something comes from: the company, for its page and each answer, so that a
// stolen password for the server isn't enough to change either. And the one who reported, for
// what they write later. Ed25519.
import { ed25519 } from "@noble/curves/ed25519.js";
import { bech32 } from "@scure/base";
import { join, utf8 } from "./bytes.ts";

const PUBLIC = "flawtrail";
export const SECRET = "flawtrail-secret-";

export interface SigningKeys {
  /** `flawtrail1…`: the page is told this one, as OWNER. */
  owner: string;
  /** `FLAWTRAIL-SECRET-1…`: stays with whoever answers. */
  secret: string;
}

const ownerOf = (key: Uint8Array) => bech32.encodeFromBytes(PUBLIC, ed25519.getPublicKey(key));

export function makeSigningKeys(): SigningKeys {
  const key = ed25519.utils.randomSecretKey();
  return { owner: ownerOf(key), secret: bech32.encodeFromBytes(SECRET, key).toUpperCase() };
}

function decode(text: string, prefix: string): Uint8Array {
  let read;
  try {
    read = bech32.decodeToBytes(text);
  } catch {
    throw new Error("That key has a letter wrong, or some are missing.");
  }
  if (read.prefix.toLowerCase() !== prefix || read.bytes.length !== 32) throw new Error("That is another kind of key.");
  return read.bytes;
}

export const readOwner = (text: string): Uint8Array => decode(text.trim(), PUBLIC);
export const ownerOfSecret = (secret: string): string => ownerOf(decode(secret.trim(), SECRET));

/** What a signature is for. It is signed too, so one for an answer is no good for a page. */
export type Purpose = "page" | "desk" | "report" | "reply" | "copy" | "answer";
export const message = (purpose: Purpose, about: string, content: Uint8Array) => join(utf8(`flawtrail-vdp/1 ${purpose}\0${about}\0`), content);

export const SIGNATURE_BYTES = 64;
export const sign = (secret: string, purpose: Purpose, about: string, content: Uint8Array): Uint8Array => ed25519.sign(message(purpose, about, content), decode(secret.trim(), SECRET));

export function signedBy(owner: string, purpose: Purpose, about: string, content: Uint8Array, signature: Uint8Array): boolean {
  try {
    return signature.length === SIGNATURE_BYTES && ed25519.verify(signature, message(purpose, about, content), readOwner(owner));
  } catch {
    return false;
  }
}
