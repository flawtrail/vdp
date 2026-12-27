// What the company says on its page, read from a folder or from what it published.
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hash, join as bytes, utf8 } from "../shared/bytes.ts";
import { unpack } from "../shared/letters.ts";
import { type Page, readPage } from "../shared/page.ts";
import { PAGE_FILE, Publication, readKey, typeOf } from "../shared/publication.ts";
import { SIGNATURE_BYTES, signedBy } from "../shared/sign.ts";
import type { Config } from "./config.ts";
import { theme } from "./colours.ts";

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
  mark: string | null;
  /** The style sheets that follow from the page, and what they are called by. */
  theme: string;
  version: string;
  published: string | null;
}

const LARGEST = 8 * 1024 * 1024;

export function makeSite(yaml: string, key: string, files: Map<string, Beside>, owner: string, address: string, published: string | null): Site {
  const page = readPage(yaml);
  if (new URL(page.address).origin !== address) throw new Error(`page.yaml says that the page is at ${page.address}, but this one is at ${address}.`);
  const { recipient } = readKey(key, owner);
  const named = (wanted: string | undefined, usual: string) => {
    if (wanted && !files.has(wanted)) throw new Error(`page.yaml names ${wanted}, but there is no such file.`);
    return wanted ?? (files.has(usual) ? usual : null);
  };
  named(page.look.picture, "");
  const [logo, mark] = [named(page.look.logo, "logo.svg"), named(page.look.mark, "mark.svg")];
  const sheet = theme(page.look, { mark });
  const version = hash(bytes(utf8(yaml), utf8(key), utf8(sheet), ...[...files].flatMap(([name, f]) => [utf8(name), f.data]))).slice(0, 12);
  return { page, key, recipient, files, logo, mark, theme: sheet, version, published };
}

async function fromFolder(folder: string, config: Config): Promise<Site> {
  const files = new Map<string, Beside>();
  let size = 0;
  for (const name of (await readdir(folder)).toSorted()) {
    const type = typeOf(name);
    if (!type) continue;
    const data = await readFile(join(folder, name));
    if ((size += data.length) > LARGEST) throw new Error("The files beside page.yaml are more than 8 MB together.");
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
  const { at, key, address } = Publication.parse(letter);
  if (address !== config.address) throw new Error(`This page is for ${address}.`);
  if (newerThan && at <= newerThan) throw new Error("There is a newer page here already.");
  const yaml = files.find((f) => f.name === PAGE_FILE);
  if (!yaml) throw new Error("There is no page.yaml in it.");
  const beside = new Map<string, Beside>();
  let size = 0;
  for (const f of files) {
    if (f === yaml) continue;
    const type = typeOf(f.name);
    if (!type) throw new Error(`${f.name} isn't a kind of file that a page can have.`);
    if ((size += f.data.length) > LARGEST) throw new Error("The files are more than 8 MB together.");
    // A copy, so that the rest of what came can be let go.
    beside.set(f.name, { type, data: f.data.slice() });
  }
  return makeSite(new TextDecoder().decode(yaml.data), key, beside, config.owner, config.address, at);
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
      if (text !== this.#problem) this.#log(`${text}\n${this.now ? "The page stays as it was." : "There is no page to show."}`);
      this.#problem = text;
    }
  }
  async publish(sent: Uint8Array): Promise<Site> {
    if (this.#config.folder) throw new Error("This page is kept in a folder, so it is changed there.");
    const site = readPublication(sent, this.#config, this.now?.published ?? null);
    await mkdir(this.#config.data, { recursive: true, mode: 0o700 });
    await writeFile(`${this.#file}.half`, sent, { mode: 0o600 });
    await rename(`${this.#file}.half`, this.#file);
    this.now = site;
    this.#log(`A new page was published: version ${site.version}.`);
    return site;
  }
}
