// Sealing and sending, for the form and for the private page.
import { join } from "../shared/bytes.ts";
import { type Attached, type Copy, send as sealFor } from "../shared/letters.ts";
import { recipientOf } from "../shared/seal.ts";
import type { Keys } from "../shared/secret.ts";
import { enough } from "../shared/work.ts";
import { facts, pause } from "./dom.ts";

export interface Sealed {
  keys: Keys;
  /** For the company, and the reporter's own copy, with only the names of the files. */
  company: Uint8Array;
  own: Uint8Array;
}

export async function sealLetter(keys: Keys, letter: Copy["letter"], files: Attached[], owner = facts.owner): Promise<Sealed> {
  const company = await sealFor({ letter, files }, letter.kind === "report" ? "report" : "reply", keys.hand, facts.recipient);
  const copy: Copy = { v: 1, box: keys.box, kind: "copy", letter, files: files.map((f) => ({ name: f.name, size: f.data.length })), owner };
  return { keys, company, own: await sealFor({ letter: copy, files: [] }, "copy", keys.hand, await recipientOf(keys.identity)) };
}

export type Failure = "offline" | "limit" | "full" | "taken" | { why: string };
/** Says why it wasn't sent, in a way that the page has words for. */
export class NotSent extends Error {
  reason: Failure;
  constructor(reason: Failure) {
    super("not sent");
    this.reason = reason;
  }
}

const reasonOf = ({ error, message }: { error?: string; message?: string }): Failure => (error === "limit" || error === "full" || error === "taken" ? error : { why: message ?? "" });

/** The short calculation. In small pieces, so that the page doesn't stand still. */
async function calculate(size: number, { door }: Keys): Promise<string> {
  const answer = await fetch(`/api/task?size=${size}`, { headers: { authorization: `Door ${door}` }, cache: "no-store" }).catch(() => null);
  const got = (await answer?.json().catch(() => null)) as { task: string; bits: number; error?: string; message?: string } | null;
  if (!got) throw new NotSent("offline");
  if (!answer!.ok) throw new NotSent(reasonOf(got));
  const { task, bits } = got;
  for (let n = 0; ; n++) {
    if (enough(task, n, bits)) return `${task} ${n}`;
    if (n % 1500 === 1499) await pause();
  }
}

export async function post({ keys, own, company }: Sealed, onProgress: (percent: number) => void): Promise<{ number: string }> {
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, own.length);
  const body = join(length, own, company);
  const work = await calculate(body.length, keys);
  // fetch can't say how far it has come.
  return new Promise((sent, failed) => {
    const x = new XMLHttpRequest();
    x.open("POST", `/api/boxes/${keys.box}`);
    x.setRequestHeader("authorization", `Door ${keys.door}`);
    x.setRequestHeader("work", work);
    x.setRequestHeader("content-type", "application/octet-stream");
    x.upload.onprogress = (e) => onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    x.onerror = x.onabort = x.ontimeout = () => failed(new NotSent("offline"));
    x.onload = () => {
      try {
        const got = JSON.parse(x.responseText) as { number: string; error?: string; message?: string };
        if (x.status === 201) return sent(got);
        failed(new NotSent(reasonOf(got)));
      } catch {
        // A proxy in front said something of its own.
        failed(new NotSent("offline"));
      }
    };
    x.send(body);
  });
}
