// What the company says on its page, read from a folder or from what it published.
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hash, join as bytes, utf8 } from "../shared/bytes.ts";
import { type Attached, unpack } from "../shared/letters.ts";
import { type Page, readPage, written } from "../shared/page.ts";
import { Draft, PAGE_FILE, Publication, readKey, type Show, typeOf } from "../shared/publication.ts";
import { SIGNATURE_BYTES, signedBy } from "../shared/sign.ts";
import type { Config } from "./config.ts";
import { theme } from "./theme.ts";

export interface Beside {
  type: string;
  data: Uint8Array;
}
export interface Site {
  page: Page;
  /** key.txt as it is, and the key in it. */
  key: string;
  recipient: string;
  files: Map<string, Beside>;
  logo: string | null;
  /** The colours, corners and typeface that follow from the page. */
  theme: string;
  version: string;
  published: string | null;
}

const LARGEST = 8 * 1024 * 1024;

export function makeSite(yaml: string, key: string, files: Map<string, Beside>, owner: string, address: string, published: string | null): Site {
  const page = readPage(yaml);
  if (new URL(page.address).origin !== address) throw new Error(`address in page.yaml is ${page.address}, but this server is ${address}.`);
  const { recipient } = readKey(key, owner);
  const named = (wanted: string | undefined, usual: string) => {
    if (wanted && !files.has(wanted)) throw new Error(`page.yaml mentions ${wanted}, but that file is missing.`);
    return wanted ?? (files.has(usual) ? usual : null);
  };
  const logo = named(page.look.logo, "logo.svg");
  const sheet = theme(page.look);
  const version = hash(bytes(utf8(yaml), utf8(key), utf8(sheet), ...[...files].flatMap(([name, f]) => [utf8(name), f.data]))).slice(0, 12);
  return { page, key, recipient, files, logo, theme: sheet, version, published };
}

async function fromFolder(folder: string, config: Config): Promise<Site> {
  const files = new Map<string, Beside>();
  let size = 0;
  for (const name of (await readdir(folder)).toSorted()) {
    const type = typeOf(name);
    if (!type) continue;
    const data = await readFile(join(folder, name));
    if ((size += data.length) > LARGEST) throw new Error("The files next to page.yaml are more than 8 MB in total.");
    files.set(name, { type, data });
  }
  const text = (name: string) =>
    readFile(join(folder, name), "utf8").catch((e: NodeJS.ErrnoException) => {
      throw e.code === "ENOENT" ? new Error(`There is no ${name} in ${folder}.`) : e;
    });
  return makeSite(await text(PAGE_FILE), await text("key.txt"), files, config.owner, config.address, null);
}

/** Checks the signature, and that it isn't an older one that somebody kept. */
export function readPublication(sent: Uint8Array, config: Config, newerThan: string | null): Site {
  const [signature, content] = [sent.subarray(0, SIGNATURE_BYTES), sent.subarray(SIGNATURE_BYTES)];
  if (!signedBy(config.owner, "page", config.address, content, signature)) throw new Error("This page isn't signed by OWNER for this address.");
  const { letter, files } = unpack(content);
  return siteFrom(Publication.parse(letter), files, config, newerThan).site;
}
/**
 * A page that isn't published yet. It comes without the company's signature on it, on purpose: with
 * one, whoever has this server could publish a draft that isn't finished. The request is signed as
 * always, but that signature is no good for a page.
 */
export function readDraft(content: Uint8Array, config: Config): { site: Site; show: Show; data: unknown } {
  const { letter, files } = unpack(content);
  const draft = Draft.parse(letter);
  const { site, yaml } = siteFrom(draft, files, config, null);
  return { site, show: draft.show, data: written(yaml) };
}
function siteFrom({ at, key, address }: Publication, files: Attached[], config: Config, newerThan: string | null): { site: Site; yaml: string } {
  if (address !== config.address) throw new Error(`This page was made for ${address}.`);
  if (newerThan && at <= newerThan) throw new Error("A newer version of the page is already published.");
  const file = files.find((f) => f.name === PAGE_FILE);
  if (!file) throw new Error("page.yaml is missing.");
  const beside = new Map<string, Beside>();
  let size = 0;
  for (const f of files) {
    if (f === file) continue;
    const type = typeOf(f.name);
    if (!type) throw new Error(`${f.name} isn't a file type that a page can have.`);
    if ((size += f.data.length) > LARGEST) throw new Error("The files are more than 8 MB in total.");
    // A copy, so that the rest of what came can be let go.
    beside.set(f.name, { type, data: f.data.slice() });
  }
  const yaml = new TextDecoder().decode(file.data);
  return { site: makeSite(yaml, key, beside, config.owner, config.address, at), yaml };
}

export class Sites {
  now: Site | null = null;
  #config: Config;
  #log: (line: string) => void;
  #problem = "";
  constructor(config: Config, log: (line: string) => void) {
    this.#config = config;
    this.#log = log;
  }
  get #file(): string {
    return join(this.#config.data, "page.published");
  }

  /** Reads the page again. One that is wrong is said in the log, and the one before stays. */
  async refresh(): Promise<void> {
    const { folder } = this.#config;
    if (!folder && this.now) return;
    try {
      const site = folder ? await fromFolder(folder, this.#config) : readPublication(await readFile(this.#file), this.#config, null);
      if (site.version !== this.now?.version) {
        this.now = site;
        this.#log(`The page is ready: ${site.page.name}, version ${site.version}.`);
      }
      this.#problem = "";
    } catch (e) {
      if (!folder && (e as NodeJS.ErrnoException).code === "ENOENT") return;
      const text = (e as Error).message;
      // Once for each problem, and not every few seconds.
      if (text !== this.#problem) this.#log(`${text}\n${this.now ? "The previous version stays up." : "There is no page to show."}`);
      this.#problem = text;
    }
  }
  /** What the company published last, to the byte. */
  async sent(): Promise<Uint8Array | null> {
    if (this.#config.folder) return null;
    return readFile(this.#file).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return null;
      throw e;
    });
  }
  async publish(sent: Uint8Array): Promise<Site> {
    if (this.#config.folder) throw new Error("This page is read from a folder, so change it there.");
    const site = readPublication(sent, this.#config, this.now?.published ?? null);
    await mkdir(this.#config.data, { recursive: true, mode: 0o700 });
    await writeFile(`${this.#file}.half`, sent, { mode: 0o600 });
    await rename(`${this.#file}.half`, this.#file);
    this.now = site;
    this.#log(`A new page was published: version ${site.version}.`);
    return site;
  }
}
