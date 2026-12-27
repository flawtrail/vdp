// What a company sends to its page: the page itself, the files beside it, and the key that reports
// are sealed with. All of it signed, so the server takes it from the company and from nobody else.
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import * as z from "zod";
import { utf8 } from "./bytes.ts";
import { isRecipient } from "./seal.ts";
import { sign, signedBy } from "./sign.ts";

/**
 * The key that reports are sealed with, as a file that `age -R` reads as it is. Lines with # are
 * comments to age, and that is where the signature lies.
 */
export function writeKey(name: string, recipient: string, made: string, secret: string): string {
  if (!isRecipient(recipient)) throw new Error("That isn't a key to seal with.");
  return [`# Seal reports to ${name.replace(/\s+/g, " ")} with this key: age -R key.txt -o report.age report.txt`, `# made ${made}`, `# signed ${bytesToHex(sign(secret, "page", "key", utf8(`${made} ${recipient}`)))}`, recipient, ""].join("\n");
}

export function readKey(file: string, owner: string): { recipient: string; made: string } {
  // age seals for every key in the file, so a second one would be somebody who reads along.
  const keys = file.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  if (keys.length > 1) throw new Error("key.txt has more than one key in it.");
  const recipient = keys[0] ?? "";
  const made = /^# made (\d{4}-\d{2}-\d{2})\s*$/m.exec(file)?.[1] ?? "";
  const signature = /^# signed ([0-9a-f]{128})\s*$/m.exec(file)?.[1];
  if (!isRecipient(recipient)) throw new Error("key.txt has no key that reports can be sealed with.");
  if (!signature || !signedBy(owner, "page", "key", utf8(`${made} ${recipient}`), hexToBytes(signature))) throw new Error("key.txt isn't signed by OWNER, so it isn't used.");
  return { recipient, made };
}

/** Beside page.yaml: a logo, a style sheet, pictures and fonts. Nothing that runs. */
export const FILE_TYPES: Record<string, string> = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", css: "text/css; charset=utf-8", woff2: "font/woff2" };
export const typeOf = (name: string): string | undefined => (/^[\w-][\w.-]{0,100}$/.test(name) ? FILE_TYPES[name.split(".").at(-1)!.toLowerCase()] : undefined);

export const Publication = z.object({ v: z.literal(1), address: z.url(), at: z.iso.datetime(), key: z.string().max(5000) });
export type Publication = z.infer<typeof Publication>;
export const PAGE_FILE = "page.yaml";
