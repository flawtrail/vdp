// All that the server answers. A list of routes and no framework, so that it can be read in one go.
import { open } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { hash, same } from "../shared/bytes.ts";
import { today } from "../shared/dates.ts";
import { Doorkeeper, type Status } from "../shared/desk.ts";
import { looksSealed } from "../shared/seal.ts";
import { boxOf, isBox } from "../shared/secret.ts";
import type { Locale } from "../shared/words.ts";
import type { Built } from "./built.ts";
import type { Config } from "./config.ts";
import type { Html } from "./html.ts";
import { addressOf, Counter, each, type From, hardness, Inside, quickly, Tasks } from "./limits.ts";
import * as pages from "./pages.ts";
import { preview } from "./preview.ts";
import { isClosed } from "./promises.ts";
import { readDraft, type Site, type Sites } from "./site.ts";
import { type Arrived, Full, type Store } from "./store.ts";

const MB = 1024 * 1024;
/** The reporter's own copy has no files in it, so it is never large. */
const OWN = MB;
/** What the company sends: a page with its pictures, and answers with files. */
const PAGE = 10 * MB;
const ANSWER = 210 * MB;
/** So much of an envelope shows whether it is one. */
const START = 300;
/** A new report isn't taken into the last tenth of the room, so that those who have written can go on. */
const ROOM = 0.9;
/** Bytes that have to come in a minute. Somebody on a train manages that. */
const SLOWEST = 60_000;
/** How long a page is kept before it is made again. */
const KEPT_MS = 10_000;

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

const unsealed = () => new Refused(400, "sealed", "Only encrypted reports are accepted here.");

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
  const door = new Doorkeeper(config.owner, config.address, quickly);
  const tasks = new Tasks();
  const counter = new Counter();
  const inside = new Inside();
  const room = config.limits.disk * MB;
  let told = 0;
  /** In the log once an hour, however many try. */
  function full(): Refused {
    if (Date.now() - told > 3_600_000) {
      told = Date.now();
      log(`The disk limit of ${config.limits.disk} MB is reached. Download the waiting reports, or raise LIMIT_DISK_MB.`);
    }
    return new Refused(507, "full", "There isn't room for more reports right now.");
  }
  const names = Object.fromEntries([...locales].map(([l, w]) => [l, w.language]));
  const secure = config.address.startsWith("https:");

  function send(res: ServerResponse, status: number, type: string, body: Uint8Array | string, headers: Record<string, string> = {}): void {
    const data = typeof body === "string" ? Buffer.from(body) : body;
    res.writeHead(status, { ...SAFE, ...(secure ? { "strict-transport-security": "max-age=31536000" } : {}), "cache-control": "no-store", "content-type": type, "content-length": data.length, ...headers });
    res.end(res.req.method === "HEAD" ? undefined : data);
  }
  const json = (res: ServerResponse, value: unknown, status = 200) => send(res, status, "application/json", JSON.stringify(value));
  /** An envelope can be large, so it goes from the disk to them without lying in the memory. */
  async function hand(req: IncomingMessage, res: ServerResponse, found: { path: string; size: number }): Promise<void> {
    const leave = inside.enter([["reading", 300], ...each("reading", addressOf(req, config.proxies), 8)]);
    if (!leave) throw new Refused(429, "limit", "Too many uploads at once. Try again in a moment.");
    res.once("close", leave);
    const file = await open(found.path);
    res.writeHead(200, { ...SAFE, "cache-control": "no-store", "content-type": "application/octet-stream", "content-length": found.size });
    await pipeline(file.createReadStream(), res).catch(() => res.destroy());
  }
  const page = (res: ServerResponse, content: Html, status = 200) => send(res, status, "text/html; charset=utf-8", content.text, { "cache-control": "no-cache" });

  /** How long a body is has to be said first, and Node reads no more than that. */
  function check(req: IncomingMessage, most: number): void {
    const length = Number(req.headers["content-length"] ?? NaN);
    if (!Number.isInteger(length) || length < 0) throw new Refused(411, "length", "Content-Length is required.");
    if (length > most) throw new Refused(413, "size", `The limit is ${Math.floor(most / MB)} MB.`);
  }
  /** Without closing the connection when we stop reading, so that they hear why. */
  async function* partsOf(req: IncomingMessage): AsyncGenerator<Buffer> {
    let [since, got] = [Date.now(), 0];
    for await (const part of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
      got += part.length;
      if (Date.now() - since > 60_000) {
        if (got < SLOWEST) throw new Refused(408, "slow", "The connection is too slow.");
        [since, got] = [Date.now(), 0];
      }
      yield part;
    }
  }
  /** Puts an envelope on the disk, after a look at how it begins. */
  async function receive(parts: AsyncIterable<Buffer>) {
    async function* sealed(): AsyncGenerator<Buffer> {
      let start: Buffer | null = Buffer.alloc(0);
      for await (const part of parts) {
        if (start) {
          start = Buffer.concat([start, part]);
          if (start.length < START) continue;
          if (!looksSealed(start)) throw unsealed();
          yield start;
          start = null;
        } else yield part;
      }
      if (start) throw unsealed();
    }
    return store.receive(sealed(), room).catch((e: unknown) => {
      throw e instanceof Full ? full() : e;
    });
  }
  /** Two envelopes in one body: how long the first is, the reporter's own copy, and the company's. */
  async function two(req: IncomingMessage): Promise<{ own: Arrived; company: Arrived }> {
    const parts = partsOf(req);
    let have: Buffer = Buffer.alloc(0);
    async function* take(length: number): AsyncGenerator<Buffer> {
      for (let left = length; left > 0; ) {
        if (!have.length) {
          const { value, done } = await parts.next();
          if (done && length === Infinity) return;
          if (done) throw unsealed();
          have = value;
        }
        const got = have.subarray(0, left);
        have = have.subarray(got.length);
        left -= got.length;
        yield got;
      }
    }
    try {
      const length = (await buffer(take(4))).readUInt32BE(0);
      if (length > OWN) throw unsealed();
      const own = await receive(take(length));
      try {
        return { own, company: await receive(take(Infinity)) };
      } catch (e) {
        await store.forget(own);
        throw e;
      }
    } finally {
      // Lets go of the request, so that what is left of it can be passed over.
      await parts.return(undefined);
    }
  }

  // ── For whoever reports ──
  /** What only they know. In this header, because servers in front leave it out of their logs. */
  const doorOf = (req: IncomingMessage) => /^Door ([0-9a-f]{64})$/.exec(req.headers.authorization ?? "")?.[1] ?? null;
  /** Somebody who has written already is never stopped by how many others write. */
  const limits = (from: From, known: boolean) => {
    const { hour } = config.limits;
    return { begun: each("begun", from, hour * 4), sent: each(known ? "again" : "new", from, known ? hour * 4 : hour) };
  };
  /** Says no before somebody sends much for nothing. */
  function allow(from: From, known: boolean): void {
    if (store.size >= room * (known ? 1 : ROOM)) throw full();
    const { begun, sent } = limits(from, known);
    if (!counter.fits([...begun, ...sent])) throw new Refused(429, "limit", "Too many requests. Try again later.");
  }
  function task(req: IncomingMessage, res: ServerResponse, url: URL): void {
    const size = Number(url.searchParams.get("size") ?? "0");
    if (!Number.isInteger(size) || size < 0) throw new Refused(400, "size", "The size is missing.");
    const key = doorOf(req);
    const known = !!key && store.has(boxOf(key));
    allow(addressOf(req, config.proxies), known);
    json(res, tasks.make(hardness(config.limits.work, { size, today: known ? 0 : counter.today(), day: config.limits.day, used: store.size / room }), size));
  }

  async function box(req: IncomingMessage, res: ServerResponse, name: string, id: string | undefined): Promise<void> {
    const site = sites.now;
    if (!isBox(name) || !site) throw new Refused(404, "missing", "Not found.");
    const key = doorOf(req);
    if (!key) throw new Refused(400, "door", "The Authorization header is missing.");
    // Seen without looking whether there is such a box, so nobody learns that either.
    if (boxOf(key) !== name) throw new Refused(404, "missing", "Not found.");
    const known = store.opens(name, key);

    if (req.method === "POST" && !id) {
      const from = addressOf(req, config.proxies);
      allow(from, known);
      if (!known && isClosed(site.page, now())) throw new Refused(403, "closed", "New reports aren't accepted right now.");
      check(req, site.page.form["max size"] * MB * 1.02 + OWN);
      if (!tasks.done(req.headers.work as string | undefined, Number(req.headers["content-length"]))) throw new Refused(403, "work", "The proof of work is missing or was already used.");
      const leave = inside.enter(each("sending", from, 2));
      if (!leave) throw new Refused(429, "limit", "Too many uploads at once. Try again in a moment.");
      const { begun, sent } = limits(from, known);
      counter.count(begun);
      try {
        const letters = await two(req);
        try {
          const made = known ? (await store.reply(name, letters), true) : await store.create(name, key, letters, today(site.page["time zone"], now()).slice(0, 4), site.page.reference ?? "VR");
          if (!made) throw new Refused(409, "taken", "This link is already in use. Send the report again to get a new one.");
        } catch (e) {
          await Promise.all([store.forget(letters.own), store.forget(letters.company)]);
          throw e;
        }
        counter.count(sent);
        if (!known) counter.report();
        log(`${store.look(name).number}: ${known ? "they wrote again" : `a new report, ${(letters.company.size / MB).toFixed(1)} MB`}.`);
      } finally {
        leave();
      }
      return json(res, { number: store.look(name).number }, 201);
    }
    if (!known) throw new Refused(404, "missing", "Not found.");
    if (req.method === "GET" && !id) return json(res, store.look(name));
    if (req.method === "GET" && id) {
      const found = store.find(name, id, "reporter");
      if (found) return hand(req, res, found);
    }
    throw new Refused(404, "missing", "Not found.");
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
    if (what === "preview" && req.method === "POST") {
      check(req, PAGE);
      const leave = inside.enter([["previewing", 4]]);
      if (!leave) throw new Refused(429, "limit", "Too many previews at once. Try again in a moment.");
      try {
        const body = await buffer(req);
        signed(hash(body));
        // Nobody else sees it: it isn't kept, and the log doesn't mention it.
        return showDraft(res, body);
      } finally {
        leave();
      }
    }
    const known = what === "boxes" && isBox(name) && store.has(name);
    if (what === "boxes" && !known) throw new Refused(404, "missing", "Not found.");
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
    if (what === "page" && req.method === "GET") {
      const sent = await sites.sent();
      if (!sent) throw new Refused(404, "missing", "No page has been published on this server.");
      return send(res, 200, "application/octet-stream", sent);
    }
    if (known && req.method === "GET" && id) {
      const found = store.find(name, id, "company");
      if (found) return hand(req, res, found);
    }
    if (known && req.method === "DELETE" && (id ? await store.fetched(name, id) : await store.remove(name))) return json(res, { ok: true });
    throw new Refused(404, "missing", "Not found.");
  }

  /** What the company asked to see of a page that isn't published yet. */
  function showDraft(res: ServerResponse, draft: Uint8Array): void {
    const wrong = (message: string) => new Refused(400, "page", message);
    let read: ReturnType<typeof readDraft>;
    try {
      read = readDraft(draft, config);
    } catch (e) {
      throw wrong((e as Error).message);
    }
    const { site, show, data } = read;
    if (show.page === "data") return json(res, { page: data });
    if (!site.page.languages.includes(show.language)) throw wrong(`${show.language} isn't listed under languages.`);
    const whole = preview(pages[show.page](ctxOf(site, show.language)), site, built);
    if (!whole) throw new Refused(413, "size", "The texts and the CSS of this page are too large for a preview.");
    send(res, 200, "text/html; charset=utf-8", whole);
  }

  // ── The pages ──
  const ctxOf = (site: Site, language: string): pages.Ctx => ({ site, language, words: locales.get(language) ?? locales.get("en")!, built, names, owner: config.owner, now: now() });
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

  /** Pages are the same for everybody, so they aren't made again for each one who asks. */
  const made = new Map<string, { content: Html; until: number }>();
  function keptPage(name: string, version: string, make: () => Html): Html {
    const at = Date.now();
    const old = made.get(name);
    if (old && old.until > at && name.startsWith(version)) return old.content;
    for (const [n, m] of made) if (m.until <= at) made.delete(n);
    const content = make();
    made.set(name, { content, until: at + KEPT_MS });
    return content;
  }

  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== "POST" && req.method !== "PUT" && (Number(req.headers["content-length"] ?? 0) || req.headers["transfer-encoding"])) {
      res.setHeader("connection", "close");
      throw new Refused(400, "body", "This request can't have a body.");
    }
    const url = URL.parse(req.url ?? "/", "http://page");
    if (!url) throw new Refused(400, "address", "Invalid address.");
    const path = url.pathname;
    const parts = path.split("/");
    if (path === "/health") return json(res, { ok: true });
    if (parts[1] === "api") {
      if (parts[2] === "desk") return desk(req, res, path);
      // Only the page's own code talks to these.
      const site = req.headers["sec-fetch-site"];
      if (site && site !== "same-origin") throw new Refused(403, "elsewhere", "Requests from other sites aren't allowed.");
      if (path === "/api/task" && req.method === "GET") return task(req, res, url);
      if (parts[2] === "boxes" && parts[3] && parts.length <= 5) return box(req, res, parts[3], parts[4]);
      throw new Refused(404, "missing", "Not found.");
    }
    if (req.method !== "GET" && req.method !== "HEAD") throw new Refused(405, "method", "Only GET is allowed here.");
    if (parts[1] === "assets") {
      const file = built.files.get(parts[2] ?? "");
      if (!file || parts.length > 3) throw new Refused(404, "missing", "Not found.");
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
      if (!file || parts.length > 3) throw new Refused(404, "missing", "Not found.");
      // A picture can be a small page of its own when it is opened alone. Then it can do nothing.
      return send(res, 200, file.type, file.data, { "cache-control": keep, ...(file.type === "image/svg+xml" ? { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } : {}) });
    }

    const { languages } = site.page;
    const make: Record<string, (c: pages.Ctx) => Html> = { "": pages.front, "/policy": pages.policy, "/report": pages.report, "/r": pages.privatePage };
    const chosen = languages.includes(parts[1]!) ? parts[1]! : null;
    const rest = (chosen ? path.slice(chosen.length + 1) : path).replace(/\/$/, "");
    if (!chosen && make[rest]) {
      return send(res, 302, "text/plain", "", { location: `/${best(req, languages)}${rest}`, vary: "accept-language" });
    }
    const language = chosen ?? best(req, languages);
    const ctx = ctxOf(site, language);
    const found = make[rest];
    return found ? page(res, keptPage(`${site.version} ${language}${rest}`, site.version, () => found(ctx))) : page(res, keptPage(`${site.version} ${language} missing`, site.version, () => pages.missing(ctx)), 404);
  }

  // A large report over a slow line takes its time, as long as something comes.
  const server = createServer({ requestTimeout: 1_800_000, headersTimeout: 15_000, maxHeaderSize: 16 * 1024 }, (req, res) => {
    answer(req, res).catch((e: unknown) => {
      if (res.headersSent) return res.destroy();
      // Somebody who is still sending only hears why we said no when we listen to the end. Not for long.
      if (!req.complete && res.getHeader("connection") !== "close") {
        req.resume();
        setTimeout(() => req.complete || req.destroy(), 30_000).unref();
      }
      if (e instanceof Refused) return send(res, e.status, "application/json", JSON.stringify({ error: e.code, message: e.message }));
      // Somebody who hung up isn't a fault.
      if ((e as NodeJS.ErrnoException).code === "ECONNRESET" || res.destroyed) return res.destroy();
      log(`Something went wrong: ${(e as Error).stack ?? String(e)}`);
      send(res, 500, "application/json", JSON.stringify({ error: "fault", message: "Something went wrong here." }));
    });
  });
  server.setTimeout(60_000);
  server.maxConnections = 2000;
  // Behind a proxy they all come from the same place, and it has limits of its own.
  if (!config.proxies)
    server.on("connection", (socket) => {
      const leave = inside.enter([[`connected ${socket.remoteAddress ?? ""}`, 100]]);
      if (leave) socket.once("close", leave);
      else socket.destroy();
    });
  return server;
}
