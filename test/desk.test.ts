import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { utf8 } from "../src/shared/bytes.ts";
import { type Attached, heading, readAnswer, type Report, send } from "../src/shared/letters.ts";
import { recipientOf, seal } from "../src/shared/seal.ts";
import { type Keys, keysOf, makeSecret } from "../src/shared/secret.ts";
import { ownerOfSecret } from "../src/shared/sign.ts";
import { type Running, start } from "./start.ts";

// Each command is a program of its own that has to start.
vi.setConfig({ testTimeout: 30_000 });

const run = promisify(execFile);
let site: Running;
let folder: string;
const desk = async (...args: string[]) => {
  try {
    return (await run(process.execPath, ["src/desk/main.ts", ...args, "--desk", folder])).stdout;
  } catch (e) {
    return `failed: ${(e as { stderr: string }).stderr}`;
  }
};
beforeAll(async () => {
  site = await start();
  folder = await mkdtemp(join(tmpdir(), "vdp-desk-"));
});
afterAll(async () => {
  await site.stop();
  await rm(folder, { recursive: true, force: true });
});

/** Stores what came for the company, as the server does. */
const arrived = (sealed: Uint8Array) =>
  site.store.receive(
    (async function* () {
      yield sealed;
    })(),
    1e9,
  );
async function put(keys: Keys, sealed: Uint8Array): Promise<string> {
  const both = { own: await arrived(sealed), company: await arrived(sealed) };
  if (site.store.has(keys.box)) await site.store.reply(keys.box, both);
  else await site.store.create(keys.box, keys.door, both, "2026", "VR");
  return site.store.look(keys.box).number;
}
/** Stores a report, as the form does. */
async function report(title: string, files: Attached[] = []) {
  const keys = keysOf(makeSecret());
  const letter: Report = { ...heading(keys.box, { n: 1, seen: 0 }), kind: "report", reply: await recipientOf(keys.identity), hand: ownerOfSecret(keys.hand), language: "en", title, where: "portal", how: "Like this", bad: { by: "word", severity: "high" }, asked: [], name: "", email: "" };
  const sealed = await send({ letter, files }, "report", keys.hand, await recipientOf(site.company.identity));
  return { keys, letter, sealed, number: await put(keys, sealed) };
}

it("makes keys once, and never over old ones", async () => {
  expect(await desk("setup", site.address, "Example", "&", "Co")).toContain(`ADDRESS=${site.address}`);
  const keys = await readFile(join(folder, "keys.json"), "utf8");
  if (process.platform !== "win32") expect((await stat(join(folder, "keys.json"))).mode & 0o777).toBe(0o600);
  expect(await desk("setup", site.address, "Example")).toMatch(/^failed: There are already keys/);
  expect(await readFile(join(folder, "keys.json"), "utf8")).toBe(keys);
  expect(await readFile(join(folder, "page", "page.yaml"), "utf8")).toContain('name: "Example & Co"');
  // The page of this test has its own owner.
  await writeFile(join(folder, "keys.json"), JSON.stringify(site.company));
});

it("sends the page, fetches a report and answers it", async () => {
  expect(await desk("publish", join(folder, "page"))).toContain("Published at");
  expect(await (await fetch(`${site.address}/en`)).text()).toContain("Example &#38; Co");
  expect(await desk("fetch")).toBe("No new reports.\n");

  const own = await seal(utf8("encrypted at home"), await recipientOf(site.company.identity));
  const { keys, number } = await report("Red \u001b[31malert\u0007 \u202Egnp.exe", [{ name: "notes.txt.age", type: "", data: own }, { name: "..\\..\\evil.bat", type: "", data: utf8("x") }, { name: "evil.bat", type: "", data: utf8("another") }, { name: "NUL.txt", type: "", data: utf8("nul") }]);
  const said = await desk("fetch");
  expect(said).toContain(`${number}  new`);
  expect(said).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/);
  expect((await readdir(join(folder, "reports", number, "files"))).toSorted()).toEqual(["evil-2.bat", "evil.bat", "file-NUL.txt", "notes.txt"]);
  expect(await readFile(join(folder, "reports", number, "files", "notes.txt"), "utf8")).toBe("encrypted at home");
  expect(site.store.waiting()).toEqual([]);

  expect(await desk("reply", number, "Thank", "you.", "--from", "Maria", "--status", "confirmed", "--severity", "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", "--reason", "Everybody can do it", "--next", "2027-01-06")).toContain(`Reply to ${number} sent`);
  const answers = site.store.look(keys.box).envelopes.filter((e) => !e.mine);
  const read = await Promise.all(answers.map(async (e) => (await readAnswer(await readFile(site.store.find(keys.box, e.id, "reporter")!.path), keys.box, keys.identity, site.config.owner)).letter));
  expect(read).toMatchObject([{ kind: "state", step: "confirmed", next: "2027-01-06", score: { severity: "critical", score: 9.8 } }, { kind: "message", from: "Maria", text: "Thank you." }]);

  await Promise.all(([[["reply", number], "nothing to send"], [["reply", "VR-1", "x"], "no report VR-1"], [["reply", "../../x", "x"], "no report"], [["reply", number, "x", "--status", "done"], "--status has to be"], [["reply", number, "x", "--severity", "9"], "--severity has to be"], [["dance"], "Unknown command: dance"]] as const).map(async ([args, why]) => expect(await desk(...args), args.join(" ")).toMatch(new RegExp(`^failed: .*${why}`))));

  expect(await desk("delete", number)).toContain("Deleted from the server");
  expect(site.store.has(keys.box)).toBe(false);
});

it("gets the page back, and never over something else", async () => {
  const [page, copy] = [join(folder, "page"), join(folder, "copy")];
  const yaml = await readFile(join(page, "page.yaml"), "utf8");
  expect(await desk("pull", copy)).toMatch(/^page\.yaml saved in/);
  expect(await readFile(join(copy, "page.yaml"), "utf8")).toBe(yaml);
  // The same is no reason to stop, and what isn't published stays as it is.
  await writeFile(join(copy, "notes.txt"), "mine");
  expect(await desk("pull", copy)).toContain("saved in");
  await writeFile(join(copy, "page.yaml"), `${yaml}# not done yet\n`);
  expect(await desk("pull", copy)).toMatch(/^failed: page\.yaml in .* isn't the same as on the server\. Nothing was changed\./);
  expect(await readFile(join(copy, "page.yaml"), "utf8")).toContain("# not done yet");
  expect(await readFile(join(copy, "notes.txt"), "utf8")).toBe("mine");
  expect(await desk("pull")).toMatch(/^failed: The folder is missing/);
});

it("goes on when somebody sends what can't be read", async () => {
  const { identity } = site.company;
  // Sealed right, with nonsense inside. Anybody can make one, because the key is public.
  const junk = keysOf(makeSecret());
  await put(junk, await seal(utf8("nonsense"), await recipientOf(identity)));
  const good = await report("A real one");
  const said = await desk("fetch");
  expect(said).toContain("can't be read");
  expect(said).toContain("A real one");
  expect(site.store.waiting()).toEqual([]);
  expect(await readdir(join(folder, "unreadable"))).toHaveLength(1);
  // There is no report from them, so the box is what names it.
  expect(await desk("delete", junk.box)).toContain("Deleted from the server");
  expect(site.store.has(junk.box)).toBe(false);
  expect(site.store.has(good.keys.box)).toBe(true);
});

it("takes one report from each box, one of each letter, and says when one is missing", async () => {
  const { keys, letter, sealed, number } = await report("The first");
  expect(await desk("fetch")).toContain("The first");
  const to = await recipientOf(site.company.identity);
  const say = async (n: number, text: string) => put(keys, await send({ letter: { ...heading(keys.box, { n, seen: 0 }), kind: "message", from: "", text }, files: [] }, "reply", keys.hand, to));

  // The server shows the same envelope again.
  await put(keys, sealed);
  expect(await desk("fetch")).toMatch(/the same message again|can't be read/);
  // Somebody with another hand can't become the one who reported.
  const thief = keysOf(makeSecret());
  await put(keys, await send({ letter: { ...letter, id: crypto.randomUUID(), title: "Mine now", hand: ownerOfSecret(thief.hand) }, files: [] }, "report", thief.hand, to));
  expect(await desk("fetch")).toContain("can't be read");
  expect(JSON.parse(await readFile(join(folder, "reports", number, "report.json"), "utf8"))).toMatchObject({ title: "The first", hand: letter.hand });

  await say(2, "Second");
  expect(await desk("fetch")).not.toContain("is missing");
  await say(4, "Fourth");
  expect(await desk("fetch")).toContain("Message 3 from them is missing");
  await say(3, "Third");
  expect(await desk("fetch")).not.toContain("is missing");

  await desk("reply", number, "One");
  await desk("reply", number, "Two");
  const answers = site.store.look(keys.box).envelopes.filter((e) => !e.mine);
  const read = await Promise.all(answers.map(async (e) => (await readAnswer(await readFile(site.store.find(keys.box, e.id, "reporter")!.path), keys.box, keys.identity, site.config.owner)).letter));
  expect(read.map((l) => l.n)).toEqual([1, 2]);
});

it("says so when the page isn't the one that was sent", async () => {
  await writeFile(join(folder, "published.txt"), "2099-01-01T00:00:00.000Z\n");
  expect(await desk("fetch")).toContain("Warning: The page on the server is older");
});
