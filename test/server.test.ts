import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Company, Desk } from "../src/desk/client.ts";
import { addressOf, each, hardness, Inside, quickly } from "../src/server/limits.ts";
import { Sites } from "../src/server/site.ts";
import { Store } from "../src/server/store.ts";
import { join as bytes, utf8 } from "../src/shared/bytes.ts";
import { signature } from "../src/shared/desk.ts";
import { type Attached, type Copy, heading, pack, readAnswer, readCopy, type Report, send } from "../src/shared/letters.ts";
import { generateIdentity, recipientOf, seal } from "../src/shared/seal.ts";
import { type Keys, keysOf, makeSecret } from "../src/shared/secret.ts";
import { makeSigningKeys, ownerOfSecret, sign } from "../src/shared/sign.ts";
import { work } from "../src/shared/work.ts";
import { type Running, start } from "./start.ts";

let site: Running;
beforeAll(async () => {
  site = await start();
  await site.publish("nordlys");
});
afterAll(() => site.stop());

const get = (path: string, headers: Record<string, string> = {}, s = site) => fetch(s.address + path, { headers, redirect: "manual" });
const problem = async (r: Response) => [r.status, ((await r.json()) as { error: string }).error];

/** What a browser sends for a new report. */
async function envelopes(s: Running, keys: Keys, files: Attached[] = []) {
  const report: Report = { ...heading(keys.box, { n: 1, seen: 0 }), kind: "report", reply: await recipientOf(keys.identity), hand: ownerOfSecret(keys.hand), language: "en", title: "A hole", where: "", how: "Like this", bad: { by: "unsure" }, asked: [], name: "", email: "" };
  const copy: Copy = { v: 1, box: keys.box, kind: "copy", letter: report, files: [], owner: s.config.owner };
  const own = await send({ letter: copy, files: [] }, "copy", keys.hand, await recipientOf(keys.identity));
  return { report, own, company: await send({ letter: report, files }, "report", keys.hand, await recipientOf(s.company.identity)) };
}
const two = (own: Uint8Array, company: Uint8Array) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(own.length);
  return bytes(length, own, company);
};
const doorOf = ({ door }: { door: string }) => ({ authorization: `Door ${door}` });
async function solved(s: Running, size = 100_000, keys = keysOf(makeSecret())): Promise<string> {
  const res = await get(`/api/task?size=${size}`, doorOf(keys), s);
  // Sent all the same, to see that the upload is refused too.
  if (!res.ok) return "none";
  const { task, bits } = (await res.json()) as { task: string; bits: number };
  return `${task} ${work(task, bits)}`;
}
async function post(s: Running, keys: Keys, body: Uint8Array, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${s.address}/api/boxes/${keys.box}`, { method: "POST", headers: { ...doorOf(keys), work: await solved(s, body.length, keys), ...headers }, body: body as BodyInit });
}
async function report(s = site, files: Attached[] = []) {
  const keys = keysOf(makeSecret());
  const made = await envelopes(s, keys, files);
  const res = await post(s, keys, two(made.own, made.company));
  expect(res.status).toBe(201);
  return { keys, ...made, number: ((await res.json()) as { number: string }).number };
}

describe("the pages", () => {
  it("go to the language that the browser asks for", async () => {
    const where = async (language: string) => (await get("/", { "accept-language": language })).headers.get("location");
    expect(await where("nn-NO,nn;q=0.9,en;q=0.5")).toBe("/nb");
    expect(await where("en;q=0.4,no;q=0.8")).toBe("/nb");
    expect(await where("fr-FR,de;q=0.8")).toBe("/en");
    expect((await get("/policy", { "accept-language": "nb" })).headers.get("location")).toBe("/nb/policy");
    expect((await get("/fr/policy")).status).toBe(404);
  });
  it("let the browser run nothing but what comes from here", async () => {
    for (const path of ["/en", "/en/report", "/en/r", "/en/nope", "/theme.css", "/key.txt", "/api/task", "/api/nope"]) {
      const { headers } = await get(path);
      const policy = headers.get("content-security-policy")!;
      expect(policy, path).toContain("default-src 'none'; script-src 'self'");
      expect(policy, path).not.toMatch(/unsafe|https?:|\*/);
      expect([headers.get("x-content-type-options"), headers.get("referrer-policy"), headers.get("x-frame-options")], path).toEqual(["nosniff", "no-referrer", "DENY"]);
    }
    const logo = await get("/files/logo.svg");
    expect(logo.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox");
  });
  it("have no code or styles of their own in them", async () => {
    for (const path of ["/en", "/en/policy", "/en/report", "/en/r"]) {
      const html = await (await get(path)).text();
      // Data for our own code is fine, code isn't.
      expect(html.match(/<script(?![^>]*(src=|type="application\/json"))[^>]*>/g), path).toBeNull();
      expect(html, path).not.toMatch(/ on[a-z]+=|<style| style=|javascript:/);
      expect([...html.matchAll(/(?:src|href)="(https?:[^"]*)"/g)].map((m) => m[1]).filter((u) => !u!.startsWith(site.address) && !/^https:\/\/(age-encryption\.org|flawtrail\.com|github\.com)/.test(u!)), path).toEqual([]);
    }
  });
  it("show what the company wrote as text", async () => {
    const other = await start();
    await other.publish("nordlys", (y) => y.replace(/^team: .*$/m, "").replace(/^name: .*$/m, 'name: "<img src=x onerror=alert(1)> & \\"Co\\""'));
    const html = await (await get("/en", {}, other)).text();
    expect(html).toContain("&#60;img src=x onerror=alert(1)&#62; &#38;");
    expect(html).not.toContain("<img src=x");
    await other.stop();
  });
  it("have a security.txt that can be read by machines", async () => {
    const text = await (await get("/.well-known/security.txt")).text();
    expect(text).toMatch(new RegExp(`^Contact: ${site.address}/report\n`));
    const expires = Date.parse(/^Expires: (.*)$/m.exec(text)![1]!);
    expect(expires).toBeGreaterThan(Date.now());
    expect(expires).toBeLessThan(Date.now() + 366 * 86_400_000);
    for (const field of ["Encryption", "Policy", "Preferred-Languages", "Canonical"]) expect(text).toMatch(new RegExp(`^${field}: \\S`, "m"));
  });
  it("give out nothing else", async () => {
    for (const path of ["/files/page.yaml", "/files/..%2f..%2fcount.json", "/assets/..%2f..%2fpackage.json", "/assets/../package.json", "/files/logo.svg/x", "/boxes", "/data/count.json", "/.env", "/__proto__", "/en/constructor", "/constructor"]) expect((await get(path)).status, path).toBe(404);
    expect(await problem(await fetch(`${site.address}/en`, { method: "POST", body: "x" }))).toEqual([405, "method"]);
  });
  it("say that there is nothing yet, before a page was published", async () => {
    const empty = await start();
    expect((await get("/", {}, empty)).status).toBe(503);
    expect((await get("/health", {}, empty)).status).toBe(200);
    expect((await get("/api/task", {}, empty)).status).toBe(200);
    expect(await problem(await fetch(`${empty.address}/api/boxes/${keysOf(makeSecret()).box}`, { method: "POST" }))).toEqual([404, "missing"]);
    await empty.stop();
  });
  it("stand strange questions", async () => {
    const say = (text: string) =>
      new Promise<string>((done) => {
        let got = "";
        const s = connect(Number(new URL(site.address).port), "localhost", () => s.write(text));
        s.on("data", (d) => (got += d)).on("close", () => done(got)).on("error", () => done(got));
      });
    expect(await say("GET // HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n")).toMatch(/^HTTP\/1.1 400/);
    expect(await say("GET http://evil.example/en HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n")).not.toContain("evil.example");
    expect(await say(`GET /en HTTP/1.1\r\nhost: x\r\ncookie: ${"a".repeat(20_000)}\r\n\r\n`)).toMatch(/^HTTP\/1.1 431/);
    expect(site.lines.filter((l) => l.startsWith("Something went wrong"))).toEqual([]);
  });
});

describe("a report", () => {
  it("goes to the company and back, and leaves the page when it was fetched", async () => {
    const files = [{ name: "../../etc/passwd", type: "text/plain", data: utf8("two invoices") }];
    const r = await report(site, files);
    const mine = (path = "") => get(`/api/boxes/${r.keys.box}${path}`, doorOf(r.keys));
    const w = (await site.desk.status()).waiting.find((x) => x.box === r.keys.box)!;
    expect(w).toMatchObject({ number: r.number, first: true, size: r.company.length });
    const got = await site.desk.open(w, null);
    expect(got.letter).toEqual(r.report);
    expect(got.files).toEqual([{ ...files[0], name: "passwd" }]);

    expect(await (await mine()).json()).toMatchObject({ number: r.number, waiting: true, envelopes: [{ mine: true }] });
    await site.desk.fetched(w);
    expect(existsSync(join(site.data, "boxes", r.keys.box, `${w.id}.age`))).toBe(false);
    await expect(site.desk.fetched(w)).rejects.toThrow("Not found.");
    await site.desk.say(r.report, { n: 1, seen: 1 }, "Maria", "Thank you.");
    const shown = (await (await mine()).json()) as { waiting: boolean; envelopes: { id: string; mine: boolean }[] };
    expect(shown.waiting).toBe(false);
    const answer = new Uint8Array(await (await mine(`/${shown.envelopes.find((e) => !e.mine)!.id}`)).arrayBuffer());
    expect((await readAnswer(answer, r.keys.box, r.keys.identity, site.config.owner)).letter).toMatchObject({ from: "Maria", text: "Thank you." });
    const own = new Uint8Array(await (await mine(`/${shown.envelopes.find((e) => e.mine)!.id}`)).arrayBuffer());
    expect((await readCopy(own, r.keys.box, r.keys.identity, ownerOfSecret(r.keys.hand))).letter).toEqual(r.report);

    await site.desk.remove(r.keys.box);
    expect((await mine()).status).toBe(404);
    expect(existsSync(join(site.data, "boxes", r.keys.box))).toBe(false);
  });
  it("can't be reached without its key, nor told apart from one that isn't there", async () => {
    const r = await report();
    const other = keysOf(makeSecret());
    const ask = (box: string, door: string) => get(`/api/boxes/${box}`, doorOf({ door }));
    const [wrong, none] = [await ask(r.keys.box, other.door), await ask(other.box, other.door)];
    expect([wrong.status, await wrong.text()]).toEqual([none.status, await none.text()]);
    expect(await problem(await get(`/api/boxes/${r.keys.box}`))).toEqual([400, "door"]);
    // What is for the company isn't given to the reporter either, and the other way around.
    const w = (await site.desk.status()).waiting.find((x) => x.box === r.keys.box)!;
    expect((await get(`/api/boxes/${r.keys.box}/${w.id}`, doorOf(r.keys))).status).toBe(404);
    const { envelopes: [own] } = (await (await ask(r.keys.box, r.keys.door)).json()) as { envelopes: { id: string }[] };
    await expect(site.desk.open({ ...w, id: own!.id }, null)).rejects.toThrow("Not found.");
  });
  it("lies on the disk without anything that tells who or what", async () => {
    const r = await report(site, [{ name: "invoice.png", type: "image/png", data: utf8("PROOF") }]);
    const folder = join(site.data, "boxes", r.keys.box);
    const all = Buffer.concat(await Promise.all((await readdir(folder)).map((f) => readFile(join(folder, f))))).toString("latin1") + site.lines.join("\n");
    for (const secret of ["invoice", "PROOF", "A hole", r.keys.door, r.keys.hand, r.keys.identity, "127.0.0.1", "::1"]) expect(all).not.toContain(secret);
    expect(await readdir(join(site.data, "coming"))).toEqual([]);
  });
  it("has to be sealed", async () => {
    const keys = keysOf(makeSecret());
    const { own, company } = await envelopes(site, keys);
    const plain = utf8("I found a hole. ".repeat(100));
    const huge = Buffer.alloc(4, 0xff);
    for (const body of [two(own, plain), two(plain, company), two(own, company.subarray(0, 100)), bytes(huge, own, company), plain, new Uint8Array(3), new Uint8Array()]) expect(await problem(await post(site, keys, body))).toEqual([400, "sealed"]);
    expect(site.store.has(keys.box)).toBe(false);
    expect(await readdir(join(site.data, "coming"))).toEqual([]);
  });
  it("needs its own calculation", async () => {
    const keys = keysOf(makeSecret());
    const { own, company } = await envelopes(site, keys);
    const task = await solved(site);
    expect((await post(site, keys, two(own, company), { work: task })).status).toBe(201);
    const later = keysOf(makeSecret());
    for (const wrong of [task, "", "1.2 3", task.replace(/^./, "9"), `${(await solved(site)).split(" ")[0]} -1`]) expect(await problem(await post(site, later, two(own, company), { work: wrong }))).toEqual([403, "work"]);
  });
  it("can't take somebody else's box", async () => {
    const r = await report();
    const [other, none] = [keysOf(makeSecret()), keysOf(makeSecret())];
    // The same words as for a box that isn't there.
    for (const { box } of [r.keys, none]) expect(await problem(await post(site, { ...r.keys, box, door: other.door }, two(r.own, r.company)))).toEqual([404, "missing"]);
  });
  it("only comes from the page itself", async () => {
    expect(await problem(await get("/api/task", { "sec-fetch-site": "cross-site" }))).toEqual([403, "elsewhere"]);
    expect((await get("/api/task", { "sec-fetch-site": "same-origin" })).status).toBe(200);
  });
  it("isn't larger than the page allows", async () => {
    const keys = keysOf(makeSecret());
    const { own } = await envelopes(site, keys);
    expect(await problem(await post(site, keys, two(own, new Uint8Array(30 * 1024 * 1024))))).toEqual([413, "size"]);
  });
  it("two at once from the same reporter both arrive", async () => {
    const r = await report();
    const sent = await Promise.all([1, 2].map(() => post(site, r.keys, two(r.own, r.company))));
    expect(sent.map((s) => s.status)).toEqual([201, 201]);
    expect((await site.desk.status()).waiting.filter((w) => w.box === r.keys.box)).toHaveLength(3);
  });
});

describe("limits", () => {
  it("stop one address, and say so before anything is sent", async () => {
    const small = await start({ LIMIT_HOUR: "2", PROXIES: "1" });
    await small.publish("nordlys");
    const from = (ip: string) => ({ "x-forwarded-for": `6.6.6.6, ${ip}` });
    const one = async (ip: string) => {
      const keys = keysOf(makeSecret());
      const { own, company } = await envelopes(small, keys);
      const body = two(own, company);
      const task = await get(`/api/task?size=${body.length}`, { ...from(ip), ...doorOf(keys) }, small);
      if (!task.ok) return problem(task);
      const { task: t, bits } = (await task.json()) as { task: string; bits: number };
      return (await post(small, keys, body, { ...from(ip), work: `${t} ${work(t, bits)}` })).status;
    };
    // `solved` asks for a task too, without a proxy in front, which is another address.
    expect([await one("10.0.0.1"), await one("10.0.0.1"), await one("10.0.0.1"), await one("10.0.0.2")]).toEqual([201, 201, [429, "limit"], 201]);
    // Everybody in one IPv6 net counts as one.
    expect([await one("2001:db8:1:2::1"), await one("2001:db8:1:2:ffff::9"), await one("2001:db8:1:2:3::4")]).toEqual([201, 201, [429, "limit"]]);
    await small.stop();
  });
  it("never shut the page because many have written: it only costs more", async () => {
    const small = await start({ LIMIT_DAY: "2" });
    await small.publish("nordlys");
    const bits = async (size = 100, keys = keysOf(makeSecret())) => ((await (await get(`/api/task?size=${size}`, doorOf(keys), small)).json()) as { bits: number }).bits;
    expect([await bits(), await bits(25 * 1024 * 1024)]).toEqual([4, 7]);
    const { keys } = await report(small);
    await report(small);
    expect([await bits(), await bits(100, keys)]).toEqual([5, 4]);
    await report(small);
    await report(small);
    expect(await bits()).toBe(7);
    await small.stop();
    expect(hardness(18, { size: 200 * 1024 * 1024, today: 1e6, day: 1, used: 1 })).toBe(24);
  });
  it("keep some room for those who have written already", async () => {
    const full = await start({ LIMIT_DISK_MB: "50" });
    await full.publish("nordlys", (y) => y.replace(/^form:$/m, "form:\n  max size: 47"));
    const { keys } = await report(full, [{ name: "a", type: "", data: (await readFile(process.execPath)).subarray(0, 46 * 1024 * 1024) }]);
    expect(await problem(await get("/api/task?size=1", doorOf(keysOf(makeSecret())), full))).toEqual([507, "full"]);
    expect(full.lines.filter((l) => l.includes("The disk limit of"))).toHaveLength(1);
    expect((await get("/api/task?size=1", doorOf(keys), full)).status).toBe(200);
    await full.stop();
  }, 20_000);
  it("count an upload when it begins, and take two at a time", async () => {
    const small = await start({ LIMIT_HOUR: "1" });
    await small.publish("nordlys");
    const lines: string[] = [];
    const begin = async () => {
      const keys = keysOf(makeSecret());
      const work = await solved(small, 1000, keys);
      const s = connect(Number(new URL(small.address).port), "localhost");
      s.on("error", () => {}).on("data", (d) => lines.push(String(d).split("\r\n")[0]!)).write(`POST /api/boxes/${keys.box} HTTP/1.1\r\nhost: x\r\nauthorization: Door ${keys.door}\r\nwork: ${work}\r\ncontent-length: 1000\r\n\r\nxx`);
      return s;
    };
    const open = [await begin(), await begin()];
    await expect.poll(async () => (await get("/api/task?size=1", {}, small)).status).toBe(200);
    open.push(await begin());
    await expect.poll(() => lines).toEqual(["HTTP/1.1 429 Too Many Requests"]);
    open.forEach((s) => s.destroy());
    await new Promise((r) => setTimeout(r, 50));
    const more = [await begin(), await begin()];
    await expect.poll(async () => (await get("/api/task?size=1", {}, small)).status).toBe(429);
    more.forEach((s) => s.destroy());
    await small.stop();
  });
  it("let go of somebody who sends almost nothing", async () => {
    const keys = keysOf(makeSecret());
    const { own, company } = await envelopes(site, keys);
    const work = await solved(site, 5000, keys);
    let got = "";
    const s = connect(Number(new URL(site.address).port), "localhost");
    s.on("data", (d) => (got += d)).write(`POST /api/boxes/${keys.box} HTTP/1.1\r\nhost: x\r\nauthorization: Door ${keys.door}\r\nwork: ${work}\r\ncontent-length: 5000\r\n\r\n`);
    s.write(two(own, company).subarray(0, 1000));
    await expect.poll(async () => (await readdir(join(site.data, "coming"))).length).toBe(1);
    const real = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => real + 61_000);
    s.write("x");
    await expect.poll(() => got).toContain("408");
    clock.mockRestore();
    s.destroy();
    await expect.poll(async () => (await readdir(join(site.data, "coming"))).length).toBe(0);
  });
  it("hold for those who fetch, and for what nobody asked for", async () => {
    const r = await report(site, [{ name: "a", type: "", data: new Uint8Array(1000) }]);
    const id = site.store.look(r.keys.box).envelopes[0]!.id;
    // A file that is so large that it can't all lie in the pipes.
    await writeFile(site.store.find(r.keys.box, id, "reporter")!.path, new Uint8Array(40 * 1024 * 1024));
    site.store.find(r.keys.box, id, "reporter")!;
    const ask = () => get(`/api/boxes/${r.keys.box}/${id}`, doorOf(r.keys));
    const inside = new Inside();
    const from = { key: "a", wide: "b" };
    const taken = Array.from({ length: 9 }, () => inside.enter(each("reading", from, 8)));
    expect(taken.map(Boolean)).toEqual([...Array<boolean>(8).fill(true), false]);
    taken[0]!();
    taken[0]!();
    expect([!!inside.enter(each("reading", from, 8)), !!inside.enter(each("reading", from, 8))]).toEqual([true, false]);
    expect((await ask()).status).toBe(200);
    const res = await new Promise<string>((done) => {
      let got = "";
      const s = connect(Number(new URL(site.address).port), "localhost", () => s.write("GET /health HTTP/1.1\r\nhost: x\r\ncontent-length: 1000\r\n\r\nx"));
      s.on("data", (d) => (got += d)).on("close", () => done(got));
    });
    expect(res).toMatch(/^HTTP\/1.1 400/);
  });
  it("know who asks, whatever the proxy writes", () => {
    const who = (said: string) => addressOf({ headers: { "x-forwarded-for": said }, socket: {} } as never, 1);
    expect(who("2001:db8::a:1:2:3:4")).toEqual(who("2001:db8:0:a:9:9:9:9"));
    expect(who("2001:db8::a:1:2:3:4").key).not.toBe(who("2001:db8::b:1:2:3:4").key);
    expect(who("2001:db8::a:1:2:3:4").wide).toBe(who("2001:db8::b:1:2:3:4").wide);
    expect(who("[2001:db8::1]:443")).toEqual(who("2001:DB8::2"));
    expect(who("10.0.0.1:5123")).toEqual({ key: "10.0.0.1", wide: null });
    expect(who("::ffff:10.0.0.1")).toEqual(who("10.0.0.1"));
    expect(who("9.9.9.9, 10.0.0.1").key).toBe("10.0.0.1");
  });
  it("count only what has really come", async () => {
    const full = await start({ LIMIT_DISK_MB: "50" });
    await full.publish("nordlys", (y) => y.replace(/^form:$/m, "form:\n  max size: 40"));
    const keys = keysOf(makeSecret());
    // Says that a lot will come, and sends a little.
    const { own, company } = await envelopes(full, keys);
    const task = await solved(full, 20 * 1024 * 1024, keys);
    const s = connect(Number(new URL(full.address).port), "localhost");
    s.on("error", () => {}).write(`POST /api/boxes/${keys.box} HTTP/1.1\r\nhost: x\r\nauthorization: Door ${keys.door}\r\nwork: ${task}\r\ncontent-length: ${20 * 1024 * 1024}\r\n\r\n`);
    s.write(two(own, company));
    await report(full);
    s.destroy();
    await expect.poll(async () => (await readdir(join(full.data, "coming"))).length).toBe(0);
    const before = full.store.size;
    const large = (await readFile(process.execPath)).subarray(0, 20 * 1024 * 1024);
    await report(full, [{ name: "a", type: "", data: large }]);
    await report(full, [{ name: "b", type: "", data: large }]);
    const last = keysOf(makeSecret());
    const third = await envelopes(full, last, [{ name: "c", type: "", data: large }]);
    expect(await problem(await post(full, last, two(third.own, third.company)))).toEqual([507, "full"]);
    expect(full.lines.filter((l) => l.includes("The disk limit of"))).toHaveLength(1);
    // Fetching makes room again.
    for (const w of (await full.desk.status()).waiting) await full.desk.fetched(w);
    expect(full.store.size).toBeLessThan(before + 50_000);
    expect((await post(full, last, two(third.own, third.company))).status).toBe(201);
    await full.stop();
  }, 20_000);
});

describe("when something goes wrong here", () => {
  it("they hear that it didn't arrive, it is in the log, and nothing is left over", async () => {
    const s = await start();
    await s.publish("nordlys");
    const keys = keysOf(makeSecret());
    const { own, company } = await envelopes(s, keys);
    // A file where the folder should be.
    await writeFile(join(s.data, "boxes", keys.box), "");
    expect(await problem(await post(s, keys, two(own, company)))).toEqual([500, "fault"]);
    expect(s.lines.at(-1)).toContain("Something went wrong");
    expect([s.store.size, await readdir(join(s.data, "coming"))]).toEqual([0, []]);
    await s.stop();
  });
  it("what comes at the last moment isn't deleted with the old", async () => {
    const s = await start();
    await s.publish("nordlys");
    const r = await report(s);
    const later = Date.now() + 366 * 86_400_000;
    const come = async function* () {
      yield r.company;
    };
    const letters = { own: await s.store.receive(come(), 1e9), company: await s.store.receive(come(), 1e9) };
    vi.useFakeTimers({ now: later, toFake: ["Date"] });
    const [, tidied] = await Promise.all([s.store.reply(r.keys.box, letters), s.store.tidy(400, 365, later)]);
    vi.useRealTimers();
    expect(tidied.removed).toEqual([]);
    expect(s.store.has(r.keys.box)).toBe(true);
    await s.stop();
  });
});

describe("the company's side", () => {
  const ask = (authorization: string | undefined, method = "GET", path = "/status", body?: Uint8Array, s = site) => fetch(`${s.address}/api/desk${path}`, { method, headers: authorization ? { authorization } : {}, ...(body ? { body: body as BodyInit } : {}) });
  const nothing = new Uint8Array();
  it("is shut for everybody else", async () => {
    const { secret } = site.company;
    const good = () => signature(secret, site.address, "GET", "/api/desk/status", nothing);
    expect((await ask(good())).status).toBe(200);
    const again = good();
    await ask(again);
    for (const wrong of [
      undefined,
      "Bearer x",
      again,
      signature(makeSigningKeys().secret, site.address, "GET", "/api/desk/status", nothing),
      signature(secret, "https://other.example", "GET", "/api/desk/status", nothing),
      signature(secret, site.address, "DELETE", "/api/desk/status", nothing),
      signature(secret, site.address, "GET", "/api/desk/page", nothing),
      signature(secret, site.address, "GET", "/api/desk/status", utf8("x")),
      good().replace(/T\d\d/, "T99"),
    ]) expect(await problem(await ask(wrong)), wrong).toEqual([401, "signature"]);
  });
  it("can't be changed on the way", async () => {
    const r = await report();
    const path = `/boxes/${r.keys.box}`;
    const [mine, theirs] = [await seal(utf8("a"), r.report.reply), await seal(utf8("b"), r.report.reply)];
    const swapped = await ask(signature(site.company.secret, site.address, "POST", `/api/desk${path}`, mine), "POST", path, theirs);
    expect(await problem(swapped)).toEqual([401, "signature"]);
    expect(site.store.look(r.keys.box).envelopes).toHaveLength(1);
    expect(await readdir(join(site.data, "coming"))).toEqual([]);
  });
  it("is checked by the server's own code just as by the browser's", () => {
    const [us, them] = [makeSigningKeys(), makeSigningKeys()];
    const s = sign(us.secret, "desk", "about", utf8("x"));
    expect([quickly(us.owner, "desk", "about", utf8("x"), s), quickly(them.owner, "desk", "about", utf8("x"), s), quickly(us.owner, "page", "about", utf8("x"), s), quickly(us.owner, "desk", "about", utf8("y"), s)]).toEqual([true, false, false, false]);
  });
  it("sees when visitors get another key, or an older page", async () => {
    const s = await start();
    await s.publish("nordlys");
    const { published } = await s.desk.status();
    expect(await s.desk.problems(published, published)).toEqual([]);
    expect(await s.desk.problems(published, "2099-01-01T00:00:00.000Z")).toEqual(["The page on the server is older than the last one you published."]);
    const other = new Desk({ ...s.company, identity: await generateIdentity() });
    expect(await other.problems(published, null)).toHaveLength(2);
    await s.stop();
  });
  it("puts no answer in a box that isn't there", async () => {
    const r = await report();
    await site.desk.remove(r.keys.box);
    await expect(site.desk.say(r.report, { n: 1, seen: 1 }, "Maria", "Hello?")).rejects.toThrow("Not found.");
  });
});

describe("the page that the company publishes", () => {
  const publication = async (company: Company, at: string, yaml: string, address = company.address) => {
    const content = pack({ letter: { v: 1, address, at, key: await new Desk(company).key() } as never, files: [{ name: "page.yaml", type: "text/yaml", data: utf8(yaml) }] });
    return bytes(sign(company.secret, "page", company.address, content), content);
  };
  const put = (s: Running, body: Uint8Array) => fetch(`${s.address}/api/desk/page`, { method: "PUT", headers: { authorization: signature(s.company.secret, s.address, "PUT", "/api/desk/page", body) }, body: body as BodyInit });
  const said = async (r: Response) => ((await r.json()) as { message: string }).message;
  it("stays when a new one is wrong, and never goes back to an older one", async () => {
    const s = await start();
    const yaml = (name: string) => `name: ${name}\naddress: ${s.address}\n`;
    const first = await publication(s.company, "2026-12-01T10:00:00.000Z", yaml("First"));
    expect((await put(s, first)).status).toBe(200);
    expect((await put(s, await publication(s.company, "2026-12-02T10:00:00.000Z", yaml("Second")))).status).toBe(200);
    expect(await said(await put(s, first))).toBe("A newer version of the page is already published.");
    expect(await said(await put(s, await publication(s.company, "2026-12-03T10:00:00.000Z", `${yaml("Third")}colour: red\n`)))).toMatch(/colour/);
    expect(await said(await put(s, await publication(s.company, "2026-12-03T10:00:00.000Z", yaml("X"), "https://other.example")))).toContain("other.example");
    const stranger = { ...s.company, secret: makeSigningKeys().secret };
    expect(await said(await put(s, await publication(stranger, "2026-12-04T10:00:00.000Z", yaml("Evil"))))).toBe("This page isn't signed by OWNER for this address.");
    expect(await (await get("/en", {}, s)).text()).toMatch(/<title>.*Second<\/title>/);
    await s.stop();
  });
  it("can be had back, to the byte, by the company and nobody else", async () => {
    const s = await start();
    const ask = (secret = s.company.secret) => fetch(`${s.address}/api/desk/page`, { headers: { authorization: signature(secret, s.address, "GET", "/api/desk/page", new Uint8Array()) } });
    expect(await problem(await ask())).toEqual([404, "missing"]);
    await expect(s.desk.published()).rejects.toThrow("No page has been published on this server.");
    const at = "2026-12-01T10:00:00.000Z";
    const yaml = `name: First\naddress: ${s.address}\n`;
    const sent = await publication(s.company, at, yaml);
    await put(s, sent);
    // One that is refused isn't what is published.
    await put(s, await publication(s.company, "2026-12-02T10:00:00.000Z", `${yaml}colour: red\n`));
    const res = await ask();
    expect([res.status, res.headers.get("content-type"), res.headers.get("cache-control")]).toEqual([200, "application/octet-stream", "no-store"]);
    expect(Buffer.from(await res.arrayBuffer()).equals(sent)).toBe(true);
    expect(await s.desk.published()).toEqual({ at, files: [{ name: "page.yaml", type: "text/yaml", data: utf8(yaml) }] });
    expect(await problem(await ask(makeSigningKeys().secret))).toEqual([401, "signature"]);
    // A server that somebody has taken over can't give us a page of its own.
    sent[sent.length - 2]! ^= 1;
    await writeFile(join(s.data, "page.published"), sent);
    await expect(s.desk.published()).rejects.toThrow("isn't signed with your key");
    await s.stop();
  });
  it("isn't there to be had when it is read from a folder", async () => {
    const s = await start();
    const folder = join(s.data, "page");
    await mkdir(folder);
    await writeFile(join(folder, "page.yaml"), `name: From Git\naddress: ${s.address}\n`);
    await writeFile(join(folder, "key.txt"), await s.desk.key());
    await s.publish("nordlys");
    const sites = new Sites({ ...s.config, folder }, () => {});
    await sites.refresh();
    expect([sites.now?.page.name, await sites.sent()]).toEqual(["From Git", null]);
    await s.stop();
  });
  it("takes no reports while it is paused, but answers still come through", async () => {
    const s = await start();
    await s.publish("nordlys");
    const r = await report(s);
    await s.publish("nordlys", (y) => y.replace(/^messages:$/m, "messages:\n  - kind: closed\n    text: { en: We are moving. }"));
    expect(await (await get("/en/report", {}, s)).text()).toContain("We are moving.");
    const keys = keysOf(makeSecret());
    const { own, company } = await envelopes(s, keys);
    expect(await problem(await post(s, keys, two(own, company)))).toEqual([403, "closed"]);
    expect((await post(s, r.keys, two(r.own, r.company))).status).toBe(201);
    await s.stop();
  });
});

describe("the store", () => {
  const only = async function* (data: Uint8Array) {
    yield data;
  };
  it("is the same after a new start, without what was half done", async () => {
    const s = await start();
    await s.publish("nordlys");
    const r = await report(s);
    const folder = join(s.data, "boxes", r.keys.box);
    await writeFile(join(folder, "x.age"), "left over");
    await writeFile(join(folder, "box.json.1.half"), "{");
    await writeFile(join(s.data, "coming", "y"), "half a report");
    const [broken, unfinished] = [keysOf(makeSecret()).box, keysOf(makeSecret()).box];
    for (const name of [broken, unfinished, "notes of the owner"]) await mkdir(join(s.data, "boxes", name));
    await writeFile(join(s.data, "boxes", broken, "box.json"), "{ oh no");
    const again = await Store.open(s.data);
    expect(again.look(r.keys.box)).toEqual(s.store.look(r.keys.box));
    expect(again.size).toBe(s.store.size);
    expect(again.opens(r.keys.box, r.keys.door)).toBe(true);
    expect(again.broken).toEqual([broken]);
    expect((await readdir(folder)).length).toBe(3);
    expect(await readdir(join(s.data, "coming"))).toEqual([]);
    expect((await readdir(join(s.data, "boxes"))).toSorted()).toEqual([broken, "notes of the owner", r.keys.box].toSorted());
    // The next one gets the next number.
    const keys = keysOf(makeSecret());
    const sealed = await seal(utf8("x"), await recipientOf(await generateIdentity()));
    expect(await again.create(keys.box, keys.door, { own: await again.receive(only(sealed), 1e9), company: await again.receive(only(sealed), 1e9) }, "2026", "NE")).toEqual({ number: "NE-2026-002" });
    await s.stop();
  });
  it("forgets what nobody fetched, tells them, and lets old boxes go", async () => {
    const s = await start();
    await s.publish("nordlys");
    const r = await report(s);
    const in_ = (days: number) => Date.now() + days * 86_400_000;
    expect(await s.store.tidy(30, 365, in_(29))).toEqual({ dropped: [], removed: [] });
    expect(await s.store.tidy(30, 365, in_(31))).toEqual({ dropped: [r.number], removed: [] });
    expect(s.store.look(r.keys.box)).toMatchObject({ waiting: false, dropped: expect.any(String), envelopes: [{ mine: true }] });
    expect(await s.store.tidy(30, 365, in_(366))).toEqual({ dropped: [], removed: [r.number] });
    expect(s.store.size).toBe(0);
    await s.stop();
  });
});
