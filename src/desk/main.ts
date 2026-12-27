// A small desk in the terminal, for trying the page out, and for companies without Flawtrail.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, parse } from "node:path";
import { parseArgs } from "node:util";
import { readVector, scoreOf, severityOf } from "../shared/cvss.ts";
import { type Attached, cleanName, missing, type Place, type Report, SEVERITIES, type Severity, type State, type Step, STEPS } from "../shared/letters.ts";
import { readPage } from "../shared/page.ts";
import { PAGE_FILE, typeOf } from "../shared/publication.ts";
import { generateIdentity, looksSealed, open } from "../shared/seal.ts";
import { isBox } from "../shared/secret.ts";
import { makeSigningKeys, ownerOfSecret } from "../shared/sign.ts";
import { type Company, Desk, type Reporter } from "./client.ts";

const HELP = `The desk: where the company fetches reports and answers them.

  pnpm desk setup <address> <name>     make your keys, and a page to begin with
  pnpm desk publish <folder>           send the page in that folder
  pnpm desk look                       fetch and open what has come
  pnpm desk answer <number> <text>     write to whoever sent it
  pnpm desk remove <number or box>     delete their box on the page

With answer:
  --from <name>      who you are
  --file <path>      a file to go along, as many as you like
  --step <step>      ${STEPS.join(", ")}
  --score <score>    a CVSS line, or ${SEVERITIES.join(", ")}
  --why <text>       why it has that score
  --next <day>       when they hear from you again, such as 2027-01-06
  --publish <day>    from when they may write about it

Everywhere:
  --desk <folder>    where your keys and reports lie, normally ./desk
  --at <address>     where the page answers, if that isn't its address
`;

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { from: { type: "string" }, file: { type: "string", multiple: true }, step: { type: "string" }, score: { type: "string" }, why: { type: "string" }, next: { type: "string" }, publish: { type: "string" }, desk: { type: "string", default: "desk" }, at: { type: "string" }, help: { type: "boolean", short: "h" } } });
const [command, ...rest] = positionals;
const keys = join(o.desk, "keys.json");
const reports = join(o.desk, "reports");
const company = async () =>
  JSON.parse(
    await readFile(keys, "utf8").catch(() => {
      throw new Error(`There are no keys in ${o.desk}. Make them with: pnpm desk setup <address> <name>`);
    }),
  ) as Company;
const desk = async () => new Desk(await company(), o.at);

async function setup(address = "", name = ""): Promise<void> {
  if (!name) throw new Error("Say where the page is going to be, and what the company is called: pnpm desk setup https://security.example.com \"Example\"");
  const made: Company = { address: new URL(/^https?:/.test(address) ? address : `https://${address}`).origin, name, identity: await generateIdentity(), secret: makeSigningKeys().secret, made: new Date().toISOString().slice(0, 10) };
  await mkdir(reports, { recursive: true, mode: 0o700 });
  // Never over the old ones: reports that are sealed with them couldn't be opened again.
  await writeFile(keys, `${JSON.stringify(made, null, 2)}\n`, { flag: "wx", mode: 0o600 }).catch((e: NodeJS.ErrnoException) => {
    throw e.code === "EEXIST" ? new Error(`There are keys in ${o.desk} already.`) : e;
  });
  const page = join(o.desk, "page");
  await mkdir(page, { recursive: true });
  const start = await readFile(new URL("../../examples/start/page.yaml", import.meta.url), "utf8");
  await writeFile(join(page, PAGE_FILE), start.replaceAll("https://security.example.com", made.address).replace("name: Example", `name: ${JSON.stringify(name)}`));
  await writeFile(join(page, "key.txt"), await new Desk(made).key());
  console.log(`Your keys are in ${keys}. Keep a copy in a safe place: without them, nobody can open the reports.\n\nStart the page with\n  ADDRESS=${made.address}\n  OWNER=${ownerOfSecret(made.secret)}\n\nThen change ${join(page, PAGE_FILE)} as you like, and send it with\n  pnpm desk publish ${page}`);
}

async function publish(folder = ""): Promise<void> {
  const yaml = await readFile(join(folder, PAGE_FILE), "utf8");
  const page = readPage(yaml);
  const beside: Attached[] = [];
  for (const name of await readdir(folder)) {
    const type = typeOf(name);
    if (type) beside.push({ name, type, data: await readFile(join(folder, name)) });
  }
  await writeFile(join(o.desk, "published.txt"), `${await (await desk()).publish(yaml, beside)}\n`);
  console.log(`Sent. It is at ${page.address}.`);
}

/** What a stranger wrote may only be text here: nothing that moves the cursor, or turns the text around. */
const plain = (text: string) => text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");

/** Saves a file under its name, or as "notes-2.txt" when there is one already. Nothing is ever written over. */
async function saveNew(folder: string, wanted: string, data: Uint8Array): Promise<string> {
  // Windows takes some names for devices, whatever comes after the first dot.
  const name = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(wanted) ? `file-${wanted}` : wanted;
  const { name: stem, ext } = parse(name);
  for (let n = 1; ; n++) {
    const next = n === 1 ? name : `${stem}-${n}${ext}`;
    try {
      await writeFile(join(folder, next), data, { flag: "wx", mode: 0o600 });
      return next;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
}

interface Kept extends Reporter {
  number: string;
  title: string;
  folder: string;
  /** Which letters have come, and their numbers. */
  letters: Record<string, number>;
  /** How many we have written to them. */
  answers: number;
}
/** Everybody who has written, by their box. The number is only a name: the server chose it. */
async function known(): Promise<Map<string, Kept>> {
  const all = new Map<string, Kept>();
  for (const name of await readdir(reports).catch(() => [])) {
    const text = await readFile(join(reports, name, "report.json"), "utf8").catch(() => null);
    if (!text) continue;
    const kept = JSON.parse(text) as Omit<Kept, "folder">;
    all.set(kept.box, { ...kept, folder: join(reports, name) });
  }
  return all;
}
const keep = ({ folder, ...kept }: Kept) => writeFile(join(folder, "report.json"), `${JSON.stringify(kept, null, 2)}\n`, { mode: 0o600 });

async function look(): Promise<void> {
  const [d, { identity }] = [await desk(), await company()];
  const { waiting, published } = await d.status();
  const last = await readFile(join(o.desk, "published.txt"), "utf8").then((t) => t.trim(), () => null);
  for (const problem of await d.problems(published, last)) console.log(`Look out: ${problem} Somebody may have changed something on the server.`);
  if (!waiting.length) return console.log("Nothing new.");
  const all = await known();
  for (const w of waiting) {
    const before = all.get(w.box);
    const sealed = await d.fetch(w);
    // Anybody can send something that nobody can read. It is put aside, and the next one is looked at.
    const read = await d.read(sealed, w.box, before?.hand ?? null).catch((e: Error) => e);
    const why = read instanceof Error ? read.message : !before && read.letter.kind !== "report" ? "It belongs to a report that isn't here." : before && read.letter.kind === "report" && !(read.letter.id in before.letters) ? "It is a second report in the same box." : "";
    if (read instanceof Error || why) {
      await mkdir(join(o.desk, "unreadable"), { recursive: true, mode: 0o700 });
      const path = join(o.desk, "unreadable", `${w.box}-${w.id}.age`);
      await writeFile(path, sealed, { mode: 0o600 });
      await d.fetched(w);
      console.log(`\n${w.number}  can't be read, ${w.at.slice(0, 10)}\n${plain(why)}\nIt lies in ${path}. To delete the box: pnpm desk remove ${w.box}`);
      continue;
    }
    const { letter, files } = read;
    if (before && letter.id in before.letters) {
      await d.fetched(w);
      console.log(`\n${before.number}  the same letter again, from ${letter.at.slice(0, 10)}. It is left out.`);
      continue;
    }
    let kept = before;
    if (!kept) {
      // A number that is taken belongs to somebody else already.
      const taken = [...all.values()].some((k) => k.number === w.number);
      const number = taken ? `${w.number}-${w.box.slice(0, 4)}` : w.number;
      kept = { ...(letter as Report), number, folder: join(reports, number), letters: {}, answers: 0 };
      all.set(w.box, kept);
    }
    await mkdir(join(kept.folder, "files"), { recursive: true, mode: 0o700 });
    if (before) await writeFile(join(kept.folder, `${letter.n}-${letter.id}.json`), JSON.stringify(letter, null, 2), { mode: 0o600 });
    const saved: string[] = [];
    for (const f of files) {
      // Somebody who sealed it in their own terminal, with the key from the page.
      const inside = looksSealed(f.data) ? await open(f.data, identity).catch(() => null) : null;
      saved.push(await saveNew(join(kept.folder, "files"), cleanName(inside ? f.name.replace(/\.age$/, "") : f.name), inside ?? f.data));
    }
    kept.letters[letter.id] = letter.n;
    await keep(kept);
    await d.fetched(w);
    const bad = letter.kind === "report" ? (letter.bad.by === "word" ? letter.bad.severity : letter.bad.by === "cvss" ? letter.bad.vector : "not sure how bad") : "";
    const text = letter.kind === "report" ? `${letter.title}\n${[letter.where, bad, letter.name || "no name", letter.email].filter(Boolean).join(", ")}\n\n${letter.how}` : letter.kind === "message" ? letter.text : letter.name ? `Thank them as ${letter.name} ${letter.link}` : "Thank them without a name.";
    const holes = missing(Object.values(kept.letters));
    console.log(`\n${kept.number}  ${before ? "wrote again" : "new"}, ${letter.at.slice(0, 10)}\n${plain(text)}${saved.length ? `\n\nFiles in ${join(kept.folder, "files")}: ${plain(saved.join(", "))}` : ""}${holes.length ? `\n\nLetter ${holes.join(", ")} from them hasn't come. The server may be keeping it back.` : ""}`);
  }
}

async function kept(number = ""): Promise<Kept> {
  const found = [...(await known()).values()].find((k) => k.number === number || k.box === number);
  if (!found) throw new Error(`There is no report ${number}. Fetch it first with: pnpm desk look`);
  return found;
}

function scoreFrom(text: string): NonNullable<State["score"]> {
  const why = o.why ?? "";
  if (SEVERITIES.includes(text as Severity)) return { severity: text as Severity, why };
  const read = readVector(text);
  const score = read ? scoreOf(read.version, read.values) : 0;
  const severity = severityOf(score);
  if (!read || !severity) throw new Error("--score has to be a whole CVSS line, or a word.");
  return { severity, score, vector: text.trim().toUpperCase(), why };
}
async function answer(number: string | undefined, text: string): Promise<void> {
  const [d, to] = [await desk(), await kept(number)];
  if (o.step && !STEPS.includes(o.step as Step)) throw new Error(`--step has to be one of ${STEPS.join(", ")}.`);
  const state = { ...(o.step ? { step: o.step as Step } : {}), ...(o.score ? { score: scoreFrom(o.score) } : {}), ...(o.next ? { next: o.next } : {}), ...(o.publish ? { publish: o.publish } : {}) };
  const files = await Promise.all((o.file ?? []).map(async (path) => ({ name: basename(path), type: typeOf(basename(path)) ?? "application/octet-stream", data: await readFile(path) })));
  if (!text && !files.length && !Object.keys(state).length) throw new Error("There is nothing to say yet.");
  // Counted when it has arrived: a number that never comes would look like something is kept back.
  const send = async (how: (place: Place) => Promise<void>) => {
    await how({ n: to.answers + 1, seen: Math.max(0, ...Object.values(to.letters)) });
    to.answers++;
    await keep(to);
  };
  if (Object.keys(state).length) await send((place) => d.tell(to, place, state));
  if (text || files.length) await send((place) => d.say(to, place, o.from ?? "", text, files));
  console.log(`Sent to whoever wrote ${to.number}.`);
}

try {
  if (o.help || !command) console.log(HELP);
  else if (command === "setup") await setup(rest[0], rest.slice(1).join(" "));
  else if (command === "publish") await publish(rest[0]);
  else if (command === "look") await look();
  else if (command === "answer") await answer(rest[0], rest.slice(1).join(" "));
  else if (command === "remove") {
    await (await desk()).remove(isBox(rest[0] ?? "") ? rest[0]! : (await kept(rest[0])).box);
    console.log("Deleted on the page. What you have fetched is still here.");
  } else throw new Error(`There is no ${command}.\n\n${HELP}`);
} catch (e) {
  // The server's own words can be in it.
  console.error(plain((e as Error).message));
  process.exitCode = 1;
}
