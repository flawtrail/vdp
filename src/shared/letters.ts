// What is inside an envelope: a signature, and a parcel with a letter and its files. The server
// never sees any of this. docs/PROTOCOL.md says the same in words, for whoever writes another tool.
import * as z from "zod/mini";
import { join, utf8 } from "./bytes.ts";
import { isRecipient, open, recipientOf, seal } from "./seal.ts";
import { isBox } from "./secret.ts";
import { type Purpose, ownerOfSecret, sign, SIGNATURE_BYTES, signedBy } from "./sign.ts";

export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const STEPS = ["read", "confirmed", "fixed", "closed"] as const;
export type Step = (typeof STEPS)[number];

const line = (max: number) => z.string().check(z.trim(), z.maxLength(max));
const filled = (max: number) => line(max).check(z.minLength(1));
const text = z.string().check(z.maxLength(100_000));
const day = z.iso.date();
const vector = z.string().check(z.maxLength(300), z.regex(/^CVSS:(3\.1|4\.0)(\/[A-Z]{1,3}:[A-Za-z]{1,6})+$/));
/** `n` counts what each side has written, so that the other one sees when something is missing. `seen` is the last one from the other side that whoever wrote it had read. */
const base = { v: z.literal(1), id: z.uuid(), n: z.int().check(z.gte(1)), seen: z.int().check(z.gte(0)), box: z.string().check(z.refine(isBox)), at: z.iso.datetime() };
const empty = z.literal("");

export const Bad = z.discriminatedUnion("by", [z.object({ by: z.literal("unsure") }), z.object({ by: z.literal("word"), severity: z.enum(SEVERITIES) }), z.object({ by: z.literal("cvss"), vector })]);
export type Bad = z.infer<typeof Bad>;

/** The first one, from somebody who found something. */
const Report = z.object({
  ...base,
  kind: z.literal("report"),
  /** What answers are sealed with, and who signs what comes after this. */
  reply: z.string().check(z.refine(isRecipient)),
  hand: line(100),
  language: line(20),
  title: filled(300),
  where: line(500),
  how: text,
  bad: Bad,
  asked: z.array(z.object({ question: line(500), answer: line(5000) })).check(z.maxLength(20)),
  name: line(120),
  email: z.union([empty, z.email().check(z.maxLength(200))]),
});
/** A message, from either side. The company says who writes. */
const Message = z.object({ ...base, kind: z.literal("message"), from: line(120), text });
/** Whether to be thanked, and as whom. Null is without a name. */
const Credit = z.object({ ...base, kind: z.literal("credit"), name: z.nullable(filled(120)), link: z.union([empty, z.url({ protocol: /^https$/ }).check(z.maxLength(300))]) });
/** Where it is now. Only what is in it changes. */
const State = z.object({
  ...base,
  kind: z.literal("state"),
  step: z.optional(z.enum(STEPS)),
  reason: z.optional(line(1000)),
  score: z.optional(z.object({ severity: z.enum(SEVERITIES), score: z.optional(z.number().check(z.gte(0), z.lte(10))), vector: z.optional(vector), why: line(300) })),
  /** They hear from us again before this day is over. */
  next: z.optional(day),
  /** They may write about it from this day. */
  publish: z.optional(day),
});

export type Report = z.infer<typeof Report>;
export type Message = z.infer<typeof Message>;
export type Credit = z.infer<typeof Credit>;
export type State = z.infer<typeof State>;
export const FromReporter = z.discriminatedUnion("kind", [Report, Message, Credit]);
export const FromCompany = z.discriminatedUnion("kind", [State, Message]);
/**
 * What somebody keeps of what they wrote, sealed for themselves. The key that the company signs
 * with is in it, as it was that day: whoever takes over the page later can't then put answers of
 * their own there.
 */
const Copy = z.object({ v: z.literal(1), box: base.box, kind: z.literal("copy"), letter: FromReporter, files: z.array(z.object({ name: z.string(), size: z.number() })), owner: line(100) });
export type Copy = z.infer<typeof Copy>;
export type Letter = Report | Message | Credit | State | Copy;

export interface Attached {
  name: string;
  type: string;
  data: Uint8Array;
}
export interface Parcel<L = Letter> {
  letter: L;
  files: Attached[];
}

// The page forbids making code out of text, so the checks shouldn't try.
z.config({ jitless: true });

const START = utf8("FTVDP1\n");
const MOST = { letter: 1024 * 1024, files: 20 };
const Head = z.object({ letter: z.unknown(), files: z.array(z.object({ name: line(1000), type: line(200), size: z.int().check(z.gte(0)) })).check(z.maxLength(MOST.files)) });

/** A name to show and to save under: no folders, and nothing that can't be seen. */
export function cleanName(name: string): string {
  let last = name.split(/[/\\]/).at(-1)!.replace(/[\p{C}<>:"|?*]/gu, "").replace(/^[.\s]+|[.\s]+$/g, "");
  // Disks count in bytes, and most stop at 255. The end stays, because it says what kind it is.
  while (utf8(last).length > 180) last = [...last].slice(1).join("");
  return last || "file";
}

export function pack({ letter, files }: Parcel): Uint8Array<ArrayBuffer> {
  if (files.length > MOST.files) throw new Error(`The limit is ${MOST.files} files.`);
  const head = utf8(JSON.stringify({ letter, files: files.map((f) => ({ name: cleanName(f.name), type: f.type, size: f.data.length })) }));
  if (head.length > MOST.letter) throw new Error("The text is too long.");
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, head.length);
  return join(START, length, head, ...files.map((f) => f.data));
}

export function unpack(data: Uint8Array): Parcel<unknown> {
  const broken = () => new Error("This isn't a letter, or it is broken.");
  if (data.length < START.length + 4 || !START.every((b, i) => data[i] === b)) throw broken();
  const length = new DataView(data.buffer, data.byteOffset + START.length, 4).getUint32(0);
  let at = START.length + 4 + length;
  if (length > MOST.letter || at > data.length) throw broken();
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(START.length + 4, at)));
  } catch {
    throw broken();
  }
  const head = Head.safeParse(json);
  if (!head.success) throw broken();
  const files = head.data.files.map((f) => {
    const file = { name: cleanName(f.name), type: f.type, data: data.subarray(at, (at += f.size)) };
    if (file.data.length !== f.size) throw broken();
    return file;
  });
  if (at !== data.length) throw broken();
  return { letter: head.data.letter, files };
}

/** Signs a parcel, puts it in an envelope and seals it. */
export async function send(parcel: Parcel, purpose: Purpose, secret: string, recipient: string): Promise<Uint8Array> {
  const content = pack(parcel);
  return seal(join(sign(secret, purpose, about(parcel.letter.box, recipient), content), content), recipient);
}
/** Whom it is sealed for is signed too, so nobody can open it and seal it again for somebody else. */
const about = (box: string, recipient: string) => `${box} ${recipient}`;

async function opened(sealed: Uint8Array, identity: string) {
  const [all, recipient] = await Promise.all([open(sealed, identity), recipientOf(identity)]);
  return { signature: all.subarray(0, SIGNATURE_BYTES), content: all.subarray(SIGNATURE_BYTES), recipient };
}
const forged = () => new Error("The signature doesn't fit: somebody else wrote this, or it was changed.");

/** Opens what the company wrote. `owner` is the company's public key for signing. */
export async function readAnswer(sealed: Uint8Array, box: string, identity: string, owner: string): Promise<Parcel<Message | State>> {
  const { signature, content, recipient } = await opened(sealed, identity);
  if (!signedBy(owner, "answer", about(box, recipient), content, signature)) throw forged();
  const { letter, files } = unpack(content);
  const read = FromCompany.parse(letter);
  if (read.box !== box) throw forged();
  return { letter: read, files };
}

/** Opens what somebody wrote to the company. `hand` is known from their report, and isn't there yet for the report itself. */
export async function readLetter(sealed: Uint8Array, box: string, identity: string, hand: string | null): Promise<Parcel<Report | Message | Credit>> {
  const { signature, content, recipient } = await opened(sealed, identity);
  const { letter, files } = unpack(content);
  const read = FromReporter.parse(letter);
  const by = read.kind === "report" ? read.hand : hand;
  if (read.box !== box || !by || (hand && by !== hand) || !signedBy(by, read.kind === "report" ? "report" : "reply", about(box, recipient), content, signature)) throw forged();
  return { letter: read, files };
}

export async function readCopy(sealed: Uint8Array, box: string, identity: string, hand: string): Promise<Copy> {
  const { signature, content, recipient } = await opened(sealed, identity);
  if (!signedBy(hand, "copy", about(box, recipient), content, signature)) throw forged();
  const copy = Copy.parse(unpack(content).letter);
  if (copy.box !== box) throw forged();
  return copy;
}

/** Which letter it is, from 1, and the last one that we have read from the other side. */
export interface Place {
  n: number;
  seen: number;
}
/** What every letter begins with. */
export const heading = (box: string, { n, seen }: Place) => ({ v: 1 as const, id: crypto.randomUUID(), n, seen, box, at: new Date().toISOString() });
/** The holes in the numbers, up to the last one that we know there was. If nobody has seen the last ones, nobody can miss them. */
export function missing(numbers: number[], known = 0): number[] {
  const all = new Set(numbers);
  // Somebody could write any number, and nobody has a conversation as long as this.
  const last = Math.min(Math.max(known, ...all), 10_000);
  return Array.from({ length: last }, (_, i) => i + 1).filter((n) => !all.has(n));
}
/**
 * Both sides' letters as one conversation. An answer stands after what it answers, whatever the two
 * clocks say, and wherever the server put it. Clocks only decide when two wrote at the same time.
 */
export function inOrder<E extends { letter: Place & { at: string } }>(ours: E[], theirs: E[]): E[] {
  const [a, b] = [ours, theirs].map((side) => side.toSorted((x, y) => x.letter.n - y.letter.n)) as [E[], E[]];
  const all: E[] = [];
  while (a.length && b.length) {
    const [x, y] = [a[0]!.letter, b[0]!.letter];
    const next = x.seen >= y.n ? b : y.seen >= x.n || x.at <= y.at ? a : b;
    all.push(next.shift()!);
  }
  return [...all, ...a, ...b];
}
export const handOf = ownerOfSecret;
