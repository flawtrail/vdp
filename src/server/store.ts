// What has come, still encrypted: envelopes in folders, one folder for each person who reports. There is no
// database. Nothing here can be read without a key that the server doesn't have, apart from when
// something came, how big it is, and in which box it lies.
import { createHash, randomUUID } from "node:crypto";
import { type FileHandle, mkdir, open, readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { hash, same, utf8 } from "../shared/bytes.ts";
import type { Waiting } from "../shared/desk.ts";
import { isBox } from "../shared/secret.ts";

/** Whom an envelope is for: the company, the reporter's own copy, or an answer to the reporter. */
type Kind = "in" | "own" | "out";
interface Envelope {
  id: string;
  kind: Kind;
  at: string;
  size: number;
}
interface Box {
  number: string;
  door: string;
  created: string;
  /** When something last happened. */
  news: string;
  /** When something was deleted because nobody at the company fetched it. */
  dropped?: string;
  envelopes: Envelope[];
}
export interface Shown {
  number: string;
  created: string;
  /** Whether something of theirs is still waiting to be fetched. */
  waiting: boolean;
  dropped: string | null;
  envelopes: { id: string; mine: boolean; at: string; size: number }[];
}

/** Something that has come and lies whole on the disk, but in no box yet. */
export interface Arrived {
  path: string;
  size: number;
  hash: string;
}
interface Letters {
  company: Arrived;
  own: Arrived;
}
export class Full extends Error {}

/** Whole, or not at all: also when the power goes in the middle. */
async function write(path: string, data: Uint8Array | string): Promise<void> {
  const half = `${path}.${randomUUID()}.half`;
  const file = await open(half, "wx", 0o600);
  try {
    await file.writeFile(data);
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(half, path);
}
/** Makes sure that the names in a folder are on the disk too. Windows doesn't let us ask for that. */
async function settle(folder: string): Promise<void> {
  if (process.platform === "win32") return;
  const f = await open(folder, "r");
  await f.sync().finally(() => f.close());
}

export class Store {
  #root: string;
  #boxes = new Map<string, Box>();
  #busy = new Map<string, Promise<unknown>>();
  /** How many reports each year has had. */
  #count: Record<string, number> = {};
  #size = 0;
  /** Boxes that can't be read. They stay where they are, for somebody to look at. */
  readonly broken: string[] = [];

  private constructor(root: string) {
    this.#root = root;
  }

  static async open(root: string): Promise<Store> {
    const store = new Store(root);
    // What was on its way when the server stopped was never answered with "sent".
    await rm(join(root, "coming"), { recursive: true, force: true });
    for (const name of ["boxes", "coming"]) await mkdir(join(root, name), { recursive: true, mode: 0o700 });
    store.#count = await readFile(join(root, "count.json"), "utf8").then((t) => JSON.parse(t) as Record<string, number>, (e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
      return {};
    });
    for (const name of await readdir(join(root, "boxes"))) {
      // Whatever else somebody has put here isn't ours to touch.
      if (!isBox(name)) continue;
      const folder = join(root, "boxes", name);
      const files = await readdir(folder);
      for (const f of files) if (f.endsWith(".half")) await rm(join(folder, f), { force: true });
      if (!files.includes("box.json")) {
        await rm(folder, { recursive: true, force: true });
        continue;
      }
      let box: Box;
      try {
        box = JSON.parse(await readFile(join(folder, "box.json"), "utf8")) as Box;
      } catch {
        store.broken.push(name);
        continue;
      }
      const known = new Set(box.envelopes.map((e) => `${e.id}.age`));
      for (const f of files) if (f.endsWith(".age") && !known.has(f)) await rm(join(folder, f), { force: true });
      store.#boxes.set(name, box);
      store.#size += box.envelopes.reduce((n, e) => n + e.size, 0);
    }
    return store;
  }

  get size(): number {
    return this.#size;
  }
  has(box: string): boolean {
    return this.#boxes.has(box);
  }

  /**
   * Puts what comes straight on the disk, so that a large report doesn't take as much memory. Only
   * what has really come counts, so nobody can take the room by saying that much will come.
   */
  async receive(parts: AsyncIterable<Uint8Array>, most: number): Promise<Arrived> {
    const path = join(this.#root, "coming", randomUUID());
    const sum = createHash("sha256");
    let size = 0;
    let file: FileHandle | null = null;
    try {
      file = await open(path, "wx", 0o600);
      for await (const part of parts) {
        size += part.length;
        this.#size += part.length;
        if (this.#size > most) throw new Full();
        sum.update(part);
        // `write` can stop half way when the disk is nearly full. This one goes on, or fails.
        await file.writeFile(part);
      }
      await file.sync();
      await file.close();
      return { path, size, hash: sum.digest("hex") };
    } catch (e) {
      await file?.close().catch(() => {});
      await this.forget({ path, size, hash: "" });
      throw e;
    }
  }
  /** Lets go of something that came and got no box. */
  async forget(a: Arrived): Promise<void> {
    this.#size -= a.size;
    await rm(a.path, { force: true });
  }
  #folder(box: string): string {
    if (!isBox(box)) throw new Error("That isn't a box.");
    return join(this.#root, "boxes", box);
  }
  /** One thing at a time in each box. */
  async #alone<T>(name: string, task: () => Promise<T>): Promise<T> {
    const before = this.#busy.get(name) ?? Promise.resolve();
    const now = before.then(task, task);
    const quiet = now.catch(() => {});
    this.#busy.set(name, quiet);
    try {
      return await now;
    } finally {
      if (this.#busy.get(name) === quiet) this.#busy.delete(name);
    }
  }
  /** Saves the envelopes first and the list of them last, so the list never promises too much. */
  async #save(name: string, box: Box, add: { kind: Kind; data: Arrived }[], at: string, drop: string[] = []): Promise<void> {
    const folder = this.#folder(name);
    const more = add.map(({ kind, data }) => ({ id: randomUUID(), kind, at, size: data.size }));
    const gone = box.envelopes.filter((e) => drop.includes(e.id));
    const next: Box = { ...box, news: add.length ? at : box.news, envelopes: [...box.envelopes.filter((e) => !gone.includes(e)), ...more] };
    try {
      for (const [i, e] of more.entries()) await rename(add[i]!.data.path, join(folder, `${e.id}.age`));
      await write(join(folder, "box.json"), JSON.stringify(next));
      await settle(folder);
    } catch (e) {
      // Whoever sent it hears that it failed, so none of it stays.
      await Promise.all(more.map((m) => rm(join(folder, `${m.id}.age`), { force: true }).catch(() => {})));
      throw e;
    }
    this.#boxes.set(name, next);
    // What came was counted when it came.
    this.#size -= gone.reduce((n, e) => n + e.size, 0);
    await Promise.all(gone.map((e) => rm(join(folder, `${e.id}.age`), { force: true })));
  }

  /** A new report. Null when the box is taken, which only happens to somebody who tries. */
  async create(name: string, door: string, letters: Letters, year: string, prefix: string): Promise<{ number: string } | null> {
    return this.#alone(name, async () => {
      if (this.#boxes.has(name)) return null;
      const number = await this.#alone("count", async () => {
        const n = (this.#count[year] ?? 0) + 1;
        const next = { ...this.#count, [year]: n };
        await write(join(this.#root, "count.json"), JSON.stringify(next));
        this.#count = next;
        return `${prefix}-${year}-${String(n).padStart(3, "0")}`;
      });
      await mkdir(this.#folder(name), { recursive: true, mode: 0o700 });
      const at = new Date().toISOString();
      await settle(join(this.#root, "boxes"));
      await this.#save(name, { number, door: hash(utf8(door)), created: at, news: at, envelopes: [] }, [{ kind: "in", data: letters.company }, { kind: "own", data: letters.own }], at);
      return { number };
    });
  }

  /** Whether somebody has the door to a box. Says no in the same way when there is no box. */
  opens(name: string, door: string): boolean {
    const kept = this.#boxes.get(name)?.door;
    return same(hash(utf8(door)), kept ?? "0".repeat(64)) && !!kept;
  }
  look(name: string): Shown {
    const box = this.#boxes.get(name)!;
    return { number: box.number, created: box.created, waiting: box.envelopes.some((e) => e.kind === "in"), dropped: box.dropped ?? null, envelopes: box.envelopes.filter((e) => e.kind !== "in").map(({ id, kind, at, size }) => ({ id, mine: kind === "own", at, size })) };
  }
  async reply(name: string, letters: Letters): Promise<void> {
    await this.#alone(name, () => this.#save(name, this.#box(name), [{ kind: "in", data: letters.company }, { kind: "own", data: letters.own }], new Date().toISOString()));
  }
  async answer(name: string, data: Arrived): Promise<void> {
    await this.#alone(name, () => this.#save(name, this.#box(name), [{ kind: "out", data }], new Date().toISOString()));
  }
  #box(name: string): Box {
    const box = this.#boxes.get(name);
    if (!box) throw new Error("There is no such box.");
    return box;
  }
  /** Where an envelope lies: the reporter may read theirs, and the company what is for it. */
  find(name: string, id: string, side: "reporter" | "company"): { path: string; size: number } | null {
    const e = this.#boxes.get(name)?.envelopes.find((x) => x.id === id);
    return e && (side === "company") === (e.kind === "in") ? { path: join(this.#folder(name), `${e.id}.age`), size: e.size } : null;
  }

  waiting(): Waiting[] {
    return [...this.#boxes].flatMap(([box, b]) => b.envelopes.filter((e) => e.kind === "in").map((e) => ({ box, number: b.number, id: e.id, at: e.at, size: e.size, first: e.at === b.created }))).toSorted((a, b) => a.at.localeCompare(b.at));
  }
  /** The company has it, so it goes away here. */
  async fetched(name: string, id: string): Promise<boolean> {
    return this.#alone(name, async () => {
      const box = this.#boxes.get(name);
      if (!box?.envelopes.some((e) => e.id === id && e.kind === "in")) return false;
      await this.#save(name, box, [], box.news, [id]);
      return true;
    });
  }
  /** Everything that somebody wrote and got, for good. */
  async remove(name: string, still: (box: Box) => boolean = () => true): Promise<boolean> {
    return this.#alone(name, async () => {
      const box = this.#boxes.get(name);
      if (!box || !still(box)) return false;
      this.#boxes.delete(name);
      this.#size -= box.envelopes.reduce((n, e) => n + e.size, 0);
      await rm(this.#folder(name), { recursive: true, force: true });
      return true;
    });
  }
  /**
   * Deletes what nobody fetched, and boxes that nothing has happened in for long. Whoever wrote
   * something that nobody fetched keeps their box and their copy, and is told.
   */
  async tidy(unread: number, quiet: number, now = Date.now()): Promise<{ dropped: string[]; removed: string[] }> {
    const older = (at: string, days: number) => now - Date.parse(at) > days * 86_400_000;
    const done = { dropped: [] as string[], removed: [] as string[] };
    for (const [name, box] of [...this.#boxes]) {
      if (older(box.news, quiet)) {
        // Something may come while this waits its turn.
        if (await this.remove(name, (b) => older(b.news, quiet))) done.removed.push(box.number);
        continue;
      }
      const old = (b: Box) => b.envelopes.filter((e) => e.kind === "in" && older(e.at, unread)).map((e) => e.id);
      if (!old(box).length) continue;
      await this.#alone(name, async () => {
        const b = this.#boxes.get(name);
        if (b) await this.#save(name, { ...b, dropped: new Date(now).toISOString() }, [], b.news, old(b));
      });
      done.dropped.push(box.number);
    }
    return done;
  }
}
