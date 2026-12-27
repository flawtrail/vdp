// All that the server answers. A list of routes and no framework, so that it can be read in one go.
import { open } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { hash, same } from "../shared/bytes.ts";
import { today } from "../shared/dates.ts";
import { Doorkeeper, type Status } from "../shared/desk.ts";
import { looksSealed } from "../shared/seal.ts";
import { isBox } from "../shared/secret.ts";
import type { Locale } from "../shared/words.ts";
import type { Built } from "./built.ts";
import type { Config } from "./config.ts";
import type { Html } from "./html.ts";
import { addressOf, Counter, Tasks } from "./limits.ts";
import * as pages from "./pages.ts";
import { isClosed } from "./promises.ts";
import type { Sites } from "./site.ts";
import { Full, type Store } from "./store.ts";

const MB = 1024 * 1024;
/** The reporter's own copy has no files in it, so it is never large. */
const OWN = 2 * MB;
/** What the company sends: a page with its pictures, and answers with files. */
const PAGE = 10 * MB;
const ANSWER = 210 * MB;
/** So much of an envelope shows whether it is one. */
const START = 300;

interface Parts {
  config: Config;
  store: Store;
  sites: Sites;
  built: Built;
  locales: Map<string, Locale>;
  version: string;
  log: (line: string) => void;
  now?: () => Date;
}

/** An answer that isn't what was asked for, with words for whoever asked. */
class Refused extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * The browser runs only what comes from here, and asks nobody else for anything. So neither a
 * mistake of ours nor a style sheet of the company's can send what somebody writes to others.
 */
const SAFE = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "x-frame-options": "DENY",
};

export function makeApp({ config, store, sites, built, locales, version, log, now = () => new Date() }: Parts): Server {
  const door = new Doorkeeper(config.owner, config.address);
  const tasks = new Tasks(config.limits.work);
  const counter = new Counter(config.limits);
  const names = Object.fromEntries([...locales].map(([l, w]) => [l, w.language]));
  const secure = config.address.startsWith("https:");

  function send(res: ServerResponse, status: number, type: string, body: Uint8Array | string, headers: Record<string, string> = {}): void {
    const data = typeof body === "string" ? Buffer.from(body) : body;
    res.writeHead(status, { ...SAFE, ...(secure ? { "strict-transport-security": "max-age=31536000" } : {}), "cache-control": "no-store", "content-type": type, "content-length": data.length, ...headers });
    res.end(res.req.method === "HEAD" ? undefined : data);
  }
  const json = (res: ServerResponse, value: unknown, status = 200) => send(res, status, "application/json", JSON.stringify(value));
  /** An envelope can be large, so it goes from the disk to them without lying in the memory. */
  async function hand(res: ServerResponse, found: { path: string; size: number }): Promise<void> {
    const file = await open(found.path);
    res.writeHead(200, { ...SAFE, "cache-control": "no-store", "content-type": "application/octet-stream", "content-length": found.size });
    await pipeline(file.createReadStream(), res).catch(() => res.destroy());
  }
  const page = (res: ServerResponse, content: Html, status = 200) => send(res, status, "text/html; charset=utf-8", content.text, { "cache-control": "no-cache" });

  /** How long a body is has to be said first, and Node reads no more than that. */
  function check(req: IncomingMessage, most: number): void {
    const length = Number(req.headers["content-length"] ?? NaN);
    if (!Number.isInteger(length) || length < 0) throw new Refused(411, "length", "Say how long it is.");
    if (length > most) throw new Refused(413, "size", `That is more than ${Math.floor(most / MB)} MB.`);
  }
  /** Without closing the connection when we stop reading, so that they hear why. */
  const partsOf = (req: IncomingMessage) => req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>;
  /** Puts an envelope on the disk, after a look at how it begins. */
  async function receive(parts: AsyncIterable<Buffer>) {
    async function* sealed(): AsyncGenerator<Buffer> {
      let start: Buffer | null = Buffer.alloc(0);
      for await (const part of parts) {
        if (start) {
          start = Buffer.concat([start, part]);
          if (start.length < START) continue;
          if (!looksSealed(start)) throw new Refused(400, "sealed", "Only sealed envelopes are taken here.");
          yield start;
          start = null;
        } else yield part;
      }
      if (start) throw new Refused(400, "sealed", "Only sealed envelopes are taken here.");
    }
    return store.receive(sealed(), config.limits.disk * MB).catch((e: unknown) => {
      if (!(e instanceof Full)) throw e;
      log(`The letterbox is full: ${config.limits.disk} MB. Fetch what is waiting, or raise LIMIT_DISK_MB.`);
      throw new Refused(507, "full", "The letterbox is full.");
    });
  }
  /** Two envelopes in one body: how long the first is, the reporter's own copy, and the company's. */
  async function two(req: IncomingMessage) {
    const parts = partsOf(req)[Symbol.asyncIterator]();
    let have: Buffer = Buffer.alloc(0);
    const more = async (length: number) => {
      const all = [have];
      for (let n = have.length; n < length; ) {
        const { value, done } = await parts.next();
        if (done) throw new Refused(400, "sealed", "Only sealed envelopes are taken here.");
        all.push(value);
        n += value.length;
      }
      have = Buffer.concat(all);
    };
    await more(4);
    const length = have.readUInt32BE(0);
    if (length > OWN) throw new Refused(400, "sealed", "Only sealed envelopes are taken here.");
    await more(4 + length);
    const own = have.subarray(4, 4 + length);
    if (!looksSealed(own)) throw new Refused(400, "sealed", "Only sealed envelopes are taken here.");
    async function* rest(): AsyncGenerator<Buffer> {
      yield have.subarray(4 + length);
      yield* { [Symbol.asyncIterator]: () => parts };
    }
    return { own, company: await receive(rest()) };
  }
  /** Says no before somebody sends much for nothing. */
  function allow(req: IncomingMessage): string {
    const who = addressOf(req, config.proxies);
    const allowed = store.size < config.limits.disk * MB ? counter.allows(who) : "all";
    if (allowed !== "yes") throw new Refused(429, allowed === "you" ? "limit" : "full", "That is many for now.");
    return who;
  }

  // ── For whoever reports ──
  async function box(req: IncomingMessage, res: ServerResponse, name: string, id: string | undefined): Promise<void> {
    const site = sites.now;
    if (!isBox(name) || !site) throw new Refused(404, "missing", "There is nothing here.");
    const key = String(req.headers.door ?? "");
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Refused(400, "door", "The door is missing.");
    const most = site.page.form["largest report"] * MB * 1.02 + OWN;
    const mine = store.opens(name, key);

    if (req.method === "POST" && !id) {
      const who = allow(req);
      if (!mine && store.has(name)) throw new Refused(409, "taken", "Send it again with a new link.");
      if (!mine && isClosed(site.page, now())) throw new Refused(403, "closed", "The page takes no new reports right now.");
      if (!tasks.done(req.headers.work as string | undefined)) throw new Refused(403, "work", "The calculation is missing, or was used before.");
      check(req, most);
      const leave = counter.enter(who);
      if (!leave) throw new Refused(429, "limit", "Wait until the others are sent.");
      try {
        const letters = await two(req);
        const made = await (mine ? store.reply(name, letters).then(() => true) : store.create(name, key, letters, today(site.page["time zone"], now()).slice(0, 4), site.page.reference ?? "VR")).catch(async (e: unknown) => {
          await store.forget(letters.company);
          throw e;
        });
        if (!made) {
          await store.forget(letters.company);
          throw new Refused(409, "taken", "Send it again with a new link.");
        }
        counter.count(who);
        log(`${store.look(name).number}: ${mine ? "they wrote again" : `a new report, ${(letters.company.size / MB).toFixed(1)} MB`}.`);
      } finally {
        leave();
      }
      return json(res, { number: store.look(name).number }, 201);
    }
    // The same answer for a wrong door and for no box at all.
    if (!mine) throw new Refused(404, "missing", "There is nothing here.");
    if (req.method === "GET" && !id) return json(res, store.look(name));
    if (req.method === "GET" && id) {
      const found = store.find(name, id, "reporter");
      if (found) return hand(res, found);
    }
    throw new Refused(404, "missing", "There is nothing here.");
  }

  // ── For the company, when it has signed what it asks ──
  async function desk(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const content = door.lets(req.headers.authorization, req.method!, path);
    const signed = (h: string) => {
      if (!content || !same(h, content)) throw new Refused(401, "signature", "This isn't signed by OWNER, or the clocks are more than five minutes apart.");
    };
    if (!content) return signed("");
    const [, , , what, name = "", id = ""] = path.split("/");
    if (what === "page" && req.method === "PUT") {
      check(req, PAGE);
      const body = await buffer(req);
      signed(hash(body));
      const site = await sites.publish(body).catch((e: Error) => {
        throw new Refused(400, "page", e.message);
      });
      return json(res, { version: site.version });
    }
    const known = what === "boxes" && isBox(name) && store.has(name);
    if (what === "boxes" && !known) throw new Refused(404, "missing", "There is nothing here.");
    if (known && req.method === "POST" && !id) {
      check(req, ANSWER);
      const answer = await receive(partsOf(req));
      try {
        signed(answer.hash);
        await store.answer(name, answer);
      } catch (e) {
        await store.forget(answer);
        throw e;
      }
      log(`${store.look(name).number}: an answer.`);
      return json(res, { ok: true }, 201);
    }
    // The rest has nothing in it.
    signed(hash(new Uint8Array()));
    if (what === "status" && req.method === "GET") {
      const status: Status = { version, address: config.address, key: sites.now?.key ?? "", published: sites.now?.published ?? null, waiting: store.waiting() };
      return json(res, status);
    }
    if (known && req.method === "GET" && id) {
      const found = store.find(name, id, "company");
      if (found) return hand(res, found);
    }
    if (known && req.method === "DELETE" && (id ? await store.fetched(name, id) : await store.remove(name))) return json(res, { ok: true });
    throw new Refused(404, "missing", "There is nothing here.");
  }

  // ── The pages ──
  const best = (req: IncomingMessage, languages: string[]): string => {
    const asked = String(req.headers["accept-language"] ?? "").slice(0, 500).split(",").map((part) => {
      const [l = "", q] = part.trim().split(";q=");
      return { l: l.toLowerCase(), q: q ? Number(q) : 1 };
    });
    // Norwegians ask for "no", "nb" or "nn", and mean that any of them will do.
    const family = (l: string) => (["no", "nb", "nn"].includes(l) ? "no" : l);
    for (const { l } of asked.toSorted((a, b) => b.q - a.q)) {
      const found = languages.find((x) => x.toLowerCase() === l) ?? languages.find((x) => family(x.split("-")[0]!.toLowerCase()) === family(l.split("-")[0]!));
      if (found) return found;
    }
    return languages[0]!;
  };

  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = URL.parse(req.url ?? "/", "http://page");
    if (!url) throw new Refused(400, "address", "That isn't an address.");
    const path = url.pathname;
    const parts = path.split("/");
    if (path === "/health") return json(res, { ok: true });
    if (parts[1] === "api") {
      if (parts[2] === "desk") return desk(req, res, path);
      // Only the page's own code talks to these.
      const site = req.headers["sec-fetch-site"];
      if (site && site !== "same-origin") throw new Refused(403, "elsewhere", "Only the page itself can ask for this.");
      if (path === "/api/task" && req.method === "GET") {
        allow(req);
        return json(res, tasks.make());
      }
      if (parts[2] === "boxes" && parts[3] && parts.length <= 5) return box(req, res, parts[3], parts[4]);
      throw new Refused(404, "missing", "There is nothing here.");
    }
    if (req.method !== "GET" && req.method !== "HEAD") throw new Refused(405, "method", "Only GET works here.");
    if (parts[1] === "assets") {
      const file = built.files.get(parts[2] ?? "");
      if (!file || parts.length > 3) throw new Refused(404, "missing", "There is nothing here.");
      return send(res, 200, file.type, file.data, { "cache-control": "public, max-age=31536000, immutable" });
    }

    const site = sites.now;
    if (!site) return page(res, pages.empty(locales.get("en")!), 503);
    // With the version in the address it never changes, and without it, it is asked for again.
    const keep = url.search === `?${site.version}` ? "public, max-age=31536000, immutable" : "no-cache";
    if (path === "/theme.css") return send(res, 200, "text/css; charset=utf-8", site.theme, { "cache-control": keep });
    if (path === "/icon.svg") return send(res, 200, "image/svg+xml", pages.tabIcon(site.page).text, { "cache-control": keep });
    if (path === "/key.txt") return send(res, 200, "text/plain; charset=utf-8", site.key, { "cache-control": "no-cache" });
    if (path === "/.well-known/security.txt" || path === "/security.txt") return send(res, 200, "text/plain; charset=utf-8", pages.securityTxt(site.page, now()), { "cache-control": "no-cache" });
    if (path === "/robots.txt") return send(res, 200, "text/plain; charset=utf-8", "User-agent: *\nDisallow: /api/\n", { "cache-control": "no-cache" });
    if (parts[1] === "files") {
      const file = site.files.get(parts[2] ?? "");
      if (!file || parts.length > 3) throw new Refused(404, "missing", "There is nothing here.");
      // A picture can be a small page of its own when it is opened alone. Then it can do nothing.
      return send(res, 200, file.type, file.data, { "cache-control": keep, ...(file.type === "image/svg+xml" ? { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } : {}) });
    }

    const { languages } = site.page;
    const make: Record<string, (c: pages.Ctx) => Html> = { "": pages.front, "/rules": pages.rules, "/report": pages.report, "/r": pages.privatePage };
    const chosen = languages.includes(parts[1]!) ? parts[1]! : null;
    const rest = (chosen ? path.slice(chosen.length + 1) : path).replace(/\/$/, "");
    if (!chosen && make[rest]) {
      return send(res, 302, "text/plain", "", { location: `/${best(req, languages)}${rest}`, vary: "accept-language" });
    }
    const language = chosen ?? best(req, languages);
    const ctx: pages.Ctx = { site, language, words: locales.get(language) ?? locales.get("en")!, built, names, owner: config.owner, now: now() };
    const found = make[rest];
    return found ? page(res, found(ctx)) : page(res, pages.missing(ctx), 404);
  }

  // A large report over a slow line takes its time, as long as something comes.
  const server = createServer({ requestTimeout: 1_800_000, headersTimeout: 15_000, maxHeaderSize: 16 * 1024 }, (req, res) => {
    answer(req, res).catch((e: unknown) => {
      if (res.headersSent) return res.destroy();
      // Somebody who is still sending only hears why we said no when we listen to the end. Not for long.
      if (!req.complete) {
        req.resume();
        setTimeout(() => req.complete || req.destroy(), 30_000).unref();
      }
      if (e instanceof Refused) return send(res, e.status, "application/json", JSON.stringify({ error: e.code, message: e.message }));
      // Somebody who hung up isn't a fault.
      if ((e as NodeJS.ErrnoException).code === "ECONNRESET" || req.destroyed) return res.destroy();
      log(`Something went wrong: ${(e as Error).stack ?? String(e)}`);
      send(res, 500, "application/json", JSON.stringify({ error: "fault", message: "Something went wrong here." }));
    });
  });
  server.setTimeout(60_000);
  server.maxConnections = 2000;
  return server;
}
