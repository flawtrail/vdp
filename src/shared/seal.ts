// Sealing is the age format (https://age-encryption.org) and nothing of our own: a new key for each
// envelope, and that key sealed for whoever may open it. With keys that a quantum computer of the
// future doesn't open either, because reports are worth keeping for somebody who can wait.
import { Decrypter, Encrypter, identityToRecipient } from "age-encryption";
import { utf8 } from "./bytes.ts";

export { generateIdentity } from "age-encryption";
export const recipientOf = identityToRecipient;

const RECIPIENT = /^age1pq1[02-9ac-hj-np-z]{1900,2000}$/;
export const isRecipient = (text: string): boolean => RECIPIENT.test(text);

export async function seal(content: Uint8Array, recipient: string): Promise<Uint8Array> {
  if (!isRecipient(recipient)) throw new Error("That isn't a key to seal with.");
  const e = new Encrypter();
  e.addRecipient(recipient);
  return e.encrypt(content);
}

export async function open(sealed: Uint8Array, identity: string): Promise<Uint8Array> {
  const d = new Decrypter();
  d.addIdentity(identity);
  return d.decrypt(sealed);
}

const START = utf8("age-encryption.org/v1\n-> ");
/** Whether it is an envelope at all. The server can't know more than that. */
export const looksSealed = (data: Uint8Array): boolean => data.length > 200 && START.every((b, i) => data[i] === b);
