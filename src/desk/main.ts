// Reads and answers reports from the terminal: to try the page out, and for companies without Flawtrail.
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

const HELP = `Read and answer reports from the terminal.

  pnpm desk setup <address> <name>     create your keys and a page to start from
  pnpm desk publish <folder>           publish the page in that folder
  pnpm desk pull <folder>              get the published page back into a folder
  pnpm desk fetch                      download and decrypt new reports
  pnpm desk reply <number> <text>      reply to the reporter
  pnpm desk delete <number or box>     delete a report from the server

Options for reply:
  --from <name>       your name
  --file <path>       attach a file. Can be repeated
  --status <status>   ${STEPS.join(", ")}
  --severity <value>  a CVSS vector, or ${SEVERITIES.join(", ")}
  --reason <text>     why you chose that severity
  --next <date>       date of your next update, such as 2027-01-06
  --disclose <date>   date from which they can publish it

Options for all commands:
  --desk <folder>     folder with your keys and reports. Default: ./desk
  --at <address>      connect to the server at another address than the page's own
`;

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { from: { type: "string" }, file: { type: "string", multiple: true }, status: { type: "string" }, severity: { type: "string" }, reason: { type: "string" }, next: { type: "string" }, disclose: { type: "string" }, desk: { type: "string", default: "desk" }, at: { type: "string" }, help: { type: "boolean", short: "h" } } });
const [command, ...rest] = positionals;
const keys = join(o.desk, "keys.json");
const reports = join(o.desk, "reports");
const company = async () =>
  JSON.parse(
    await readFile(keys, "utf8").catch(() => {
      throw new Error(`There are no keys in ${o.desk}. Create them with: pnpm desk setup <address> <name>`);
    }),
  ) as Company;
const desk = async () => new Desk(await company(), o.at);

async function setup(address = "", name = ""): Promise<void> {
  if (!name) throw new Error("The address and the name of the company are missing: pnpm desk setup https://security.example.com \"Example\"");
  const made: Company = { address: new URL(/^https?:/.test(address) ? address : `https://${address}`).origin, name, identity: await generateIdentity(), secret: makeSigningKeys().secret, made: new Date().toISOString().slice(0, 10) };
  await mkdir(reports, { recursive: true, mode: 0o700 });
  // Never over the old ones: reports that are encrypted with them couldn't be opened again.
  await writeFile(keys, `${JSON.stringify(made, null, 2)}\n`, { flag: "wx", mode: 0o600 }).catch((e: NodeJS.ErrnoException) => {
    throw e.code === "EEXIST" ? new Error(`There are already keys in ${o.desk}.`) : e;
  });
  const page = join(o.desk, "page");
  await mkdir(page, { recursive: true });
  const start = await readFile(new URL("../../examples/start/page.yaml", import.meta.url), "utf8");
  await writeFile(join(page, PAGE_FILE), start.replaceAll("https://security.example.com", made.address).replace("name: Example", `name: ${JSON.stringify(name)}`));
  await writeFile(join(page, "key.txt"), await new Desk(made).key());
  console.log(`Your keys are in ${keys}. Keep a copy in a safe place: without them, nobody can decrypt the reports.\n\nStart the server with\n  ADDRESS=${made.address}\n  OWNER=${ownerOfSecret(made.secret)}\n\nThen edit ${join(page, PAGE_FILE)} and publish it with\n  pnpm desk publish ${page}`);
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
  console.log(`Published at ${page.address}.`);
}

/** For whoever lost the folder. Nothing in it is written over: what differs there may be what somebody is working on. */
async function pull(folder = ""): Promise<void> {
  if (!folder) throw new Error("The folder is missing: pnpm desk pull <folder>");
  const { at, files } = await (await desk()).published();
  const differs = async ({ name, data }: Attached) => {
    const here = await readFile(join(folder, name)).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return null;
      throw e;
    });
    return here && !here.equals(data) ? [name] : [];
  };
  const other = (await Promise.all(files.map(differs))).flat();
  if (other.length) throw new Error(`${other.join(", ")} in ${folder} isn't the same as on the server. Nothing was changed. Choose another folder.`);
  await mkdir(folder, { recursive: true });
  for (const { name, data } of files) await writeFile(join(folder, name), data);
  console.log(`${files.map((f) => f.name).join(", ")} saved in ${folder}, as published ${at.slice(0, 10)}.`);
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

async function fetchNew(): Promise<void> {
  const [d, { identity }] = [await desk(), await company()];
  const { waiting, published } = await d.status();
  const last = await readFile(join(o.desk, "published.txt"), "utf8").then((t) => t.trim(), () => null);
  for (const problem of await d.problems(published, last)) console.log(`Warning: ${problem} Someone may have tampered with the server.`);
  if (!waiting.length) return console.log("No new reports.");
  const all = await known();
  for (const w of waiting) {
    const before = all.get(w.box);
    const sealed = await d.fetch(w);
    // Anybody can send something that nobody can read. It is put aside, and the next one is looked at.
    const read = await d.read(sealed, w.box, before?.hand ?? null).catch((e: Error) => e);
    const why = read instanceof Error ? read.message : !before && read.letter.kind !== "report" ? "It belongs to a report that you don't have." : before && read.letter.kind === "report" && !(read.letter.id in before.letters) ? "There is already a report in this box." : "";
    if (read instanceof Error || why) {
      await mkdir(join(o.desk, "unreadable"), { recursive: true, mode: 0o700 });
      const path = join(o.desk, "unreadable", `${w.box}-${w.id}.age`);
      await writeFile(path, sealed, { mode: 0o600 });
      await d.fetched(w);
      console.log(`\n${w.number}  can't be read, ${w.at.slice(0, 10)}\n${plain(why)}\nSaved as ${path}. To delete it from the server: pnpm desk delete ${w.box}`);
      continue;
    }
    const { letter, files } = read;
    if (before && letter.id in before.letters) {
      await d.fetched(w);
      console.log(`\n${before.number}  the same message again, from ${letter.at.slice(0, 10)}. It was skipped.`);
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
      // Somebody who encrypted it in their own terminal, with the key from the page.
      const inside = looksSealed(f.data) ? await open(f.data, identity).catch(() => null) : null;
      saved.push(await saveNew(join(kept.folder, "files"), cleanName(inside ? f.name.replace(/\.age$/, "") : f.name), inside ?? f.data));
    }
    kept.letters[letter.id] = letter.n;
    await keep(kept);
    await d.fetched(w);
    const bad = letter.kind === "report" ? (letter.bad.by === "word" ? letter.bad.severity : letter.bad.by === "cvss" ? letter.bad.vector : "severity unknown") : "";
    const text = letter.kind === "report" ? `${letter.title}\n${[letter.where, bad, letter.name || "anonymous", letter.email].filter(Boolean).join(", ")}\n\n${letter.how}` : letter.kind === "message" ? letter.text : letter.name ? `Wants credit as ${letter.name} ${letter.link}` : "Wants to stay anonymous.";
    const holes = missing(Object.values(kept.letters));
    console.log(`\n${kept.number}  ${before ? "reply" : "new"}, ${letter.at.slice(0, 10)}\n${plain(text)}${saved.length ? `\n\nFiles in ${join(kept.folder, "files")}: ${plain(saved.join(", "))}` : ""}${holes.length ? `\n\nMessage ${holes.join(", ")} from them is missing. The server may be withholding it.` : ""}`);
  }
}

async function kept(number = ""): Promise<Kept> {
  const found = [...(await known()).values()].find((k) => k.number === number || k.box === number);
  if (!found) throw new Error(`There is no report ${number}. Download it first with: pnpm desk fetch`);
  return found;
}

function scoreFrom(text: string): NonNullable<State["score"]> {
  const why = o.reason ?? "";
  if (SEVERITIES.includes(text as Severity)) return { severity: text as Severity, why };
  const read = readVector(text);
  const score = read ? scoreOf(read.version, read.values) : 0;
  const severity = severityOf(score);
  if (!read || !severity) throw new Error(`--severity has to be a complete CVSS vector, or one of ${SEVERITIES.join(", ")}.`);
  return { severity, score, vector: text.trim().toUpperCase(), why };
}
async function reply(number: string | undefined, text: string): Promise<void> {
  const [d, to] = [await desk(), await kept(number)];
  if (o.status && !STEPS.includes(o.status as Step)) throw new Error(`--status has to be one of ${STEPS.join(", ")}.`);
  const state = { ...(o.status ? { step: o.status as Step } : {}), ...(o.severity ? { score: scoreFrom(o.severity) } : {}), ...(o.next ? { next: o.next } : {}), ...(o.disclose ? { publish: o.disclose } : {}) };
  const files = await Promise.all((o.file ?? []).map(async (path) => ({ name: basename(path), type: typeOf(basename(path)) ?? "application/octet-stream", data: await readFile(path) })));
  if (!text && !files.length && !Object.keys(state).length) throw new Error("There is nothing to send. Add a text, a file or an option.");
  // Counted when it has arrived: a number that never comes would look like something is kept back.
  const send = async (how: (place: Place) => Promise<void>) => {
    await how({ n: to.answers + 1, seen: Math.max(0, ...Object.values(to.letters)) });
    to.answers++;
    await keep(to);
  };
  if (Object.keys(state).length) await send((place) => d.tell(to, place, state));
  if (text || files.length) await send((place) => d.say(to, place, o.from ?? "", text, files));
  console.log(`Reply to ${to.number} sent.`);
}

try {
  if (o.help || !command) console.log(HELP);
  else if (command === "setup") await setup(rest[0], rest.slice(1).join(" "));
  else if (command === "publish") await publish(rest[0]);
  else if (command === "pull") await pull(rest[0]);
  else if (command === "fetch") await fetchNew();
  else if (command === "reply") await reply(rest[0], rest.slice(1).join(" "));
  else if (command === "delete") {
    await (await desk()).remove(isBox(rest[0] ?? "") ? rest[0]! : (await kept(rest[0])).box);
    console.log("Deleted from the server. Your own copy is still here.");
  } else throw new Error(`Unknown command: ${command}.\n\n${HELP}`);
} catch (e) {
  // The server's own words can be in it.
  console.error(plain((e as Error).message));
  process.exitCode = 1;
}
