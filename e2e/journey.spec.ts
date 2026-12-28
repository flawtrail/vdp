import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { heading, type Report, send } from "../src/shared/letters.ts";
import { keysOf } from "../src/shared/secret.ts";
import { makeSigningKeys } from "../src/shared/sign.ts";
import { type Running, start } from "../test/start.ts";

// Sunday in the Christmas week, when the example is away.
const NOW = new Date("2026-12-27T12:00:00Z");
const SHOTS = process.env.SHOTS;
const picture = (page: Page, name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }) : Promise.resolve());
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGNgGAWjYBSMAggAAAQQAAFVN1rQAAAAAElFTkSuQmCC", "base64");

let site: Running;
test.beforeAll(async () => {
  site = await start({}, () => NOW);
  await site.publish("nordlys");
});
test.afterAll(() => site.stop());

/** A window that complains about anything the browser had to refuse. */
async function open(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}) {
  const context = await browser.newContext({ ...options, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(e.message));
  page.on("console", (m) => m.type() === "error" && wrong.push(m.text()));
  // Everything it asks for has to come from the page itself.
  page.on("request", (r) => /^(blob|data):/.test(r.url()) || r.url().startsWith(site.address) || wrong.push(`asked ${r.url()}`));
  return { page, wrong, context };
}
async function* only(data: Uint8Array) {
  yield data;
}
const pick = (where: Page | Locator, name: string) => where.getByRole("radio", { name, exact: true }).check();
async function writeOne(page: Page, title: string): Promise<void> {
  await page.goto(`${site.address}/en`);
  await page.getByRole("link", { name: "Report a vulnerability" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Description", { exact: true }).fill("Sign in and open an invoice.\nChange the number at the end of the address by one.");
}

test("somebody reports a vulnerability, and hears back", async ({ browser }) => {
  const { page, wrong } = await open(browser);
  await writeOne(page, "Anyone can read other customers’ invoices");
  await page.getByLabel("Affected asset").fill("portal.nordlys.example");
  await page.locator("#file").setInputFiles([{ name: "invoice.png", mimeType: "image/png", buffer: PNG }, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("two invoices") }]);

  // The score, a question at a time.
  await pick(page, "CVSS");
  await expect(page.getByText("11 left")).toBeVisible();
  for (const [question, answer] of [["Where can it be attacked from?", "The internet"], ["Must a defence be bypassed?", "No"], ["Does it depend on timing or luck?", "No"], ["What access does the attacker need?", "Regular user"], ["Must another person do something?", "No"]] as const) await pick(page.getByRole("radiogroup", { name: question }), answer);
  const here = page.locator(".metric");
  await pick(here.nth(5), "All");
  for (const i of [6, 8, 9]) await pick(here.nth(i), "None");
  for (const i of [7, 10]) await pick(here.nth(i), "No");
  await expect(page.locator(".score-now")).toContainText("7.1");
  await expect(page.locator(".score-now")).toContainText("CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N");
  await pick(page.getByRole("group", { name: "Did you see anyone’s personal data?" }), "Yes");
  await page.getByLabel("Your name").fill("Astrid H.");
  await picture(page, "j-form");
  await page.getByRole("button", { name: "Encrypt and send" }).click();
  await expect(page.getByRole("heading", { name: "Report sent" })).toBeVisible();
  await expect(page.locator(".sent .lead")).toHaveText("Thank you. Your report is NE-2026-001, and we’ll respond by 7 January.");
  await page.waitForTimeout(SHOTS ? 900 : 0);
  await picture(page, "j-sent");
  await page.getByRole("button", { name: "Copy link" }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(await page.locator("#link").textContent());
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save as a file" }).click()]);
  expect(await readFile(await file.path(), "utf8")).toContain(link);

  // What lies on the server can't be read there.
  const { waiting } = await site.desk.status();
  const mine = waiting.find((w) => w.number === "NE-2026-001")!;
  const stored = await readFile(site.store.find(mine.box, mine.id, "company")!.path);
  expect(stored.toString("latin1")).not.toContain("invoice");
  const secret = link.split("#")[1]!;
  expect(site.lines.join("\n")).not.toContain(secret);

  // The company opens it.
  const { letter, files } = await site.desk.open(mine, null);
  const report = letter as Report;
  expect(report).toMatchObject({ title: "Anyone can read other customers’ invoices", where: "portal.nordlys.example", name: "Astrid H.", bad: { by: "cvss" }, asked: [{ question: "Did you see anyone’s personal data?", answer: "Yes" }] });
  expect(files.map((f) => [f.name, f.data.length])).toEqual([["invoice.png", PNG.length], ["notes.txt", 12]]);

  // The private page before anybody has answered.
  await page.getByRole("link", { name: "Go to your report" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Anyone can read other customers’ invoices");
  await expect(page.getByText("Not opened yet.")).toBeVisible();
  await site.desk.fetched(mine);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("has received your report and hasn’t replied yet")).toBeVisible();

  // An answer while they are writing. What they write stays.
  await page.getByLabel("Your reply").fill("I deleted both.");
  await site.desk.tell(report, { n: 1, seen: 1 }, { step: "confirmed", score: { severity: "high", score: 8.6, vector: "CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N", why: "Can change them too" }, next: "2027-01-08", publish: "2027-03-27" });
  await site.desk.say(report, { n: 2, seen: 1 }, "Maria", "Thank you, we see it too. Did you open more than the two invoices?", [{ name: "ours.png", type: "image/png", data: PNG }]);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Thank you, we see it too.")).toBeVisible({ timeout: 5000 });
  await expect(page.getByLabel("Your reply")).toHaveValue("I deleted both.");
  await expect(page.locator(".steps [aria-current]")).toHaveText("Confirmed");
  await expect(page.locator("aside")).toContainText("By 8 January");
  await expect(page.locator("aside")).toContainText("from 27 March");
  await expect(page.locator(".both")).toContainText("8.6");
  await expect(page.locator(".both")).toContainText("7.1");
  await expect.poll(() => page.locator(".talk img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(10);

  await page.getByRole("button", { name: "Encrypt and send" }).click();
  await expect(page.locator(".talk .me")).toContainText("I deleted both.");
  // Below what it answers, though the clock in this browser is behind the company's.
  await expect(page.locator(".talk > li").last()).toContainText("I deleted both.");
  await expect(page.getByLabel("Your reply")).toHaveValue("");
  await picture(page, "j-answer");
  const [reply] = (await site.desk.status()).waiting.filter((w) => w.box === mine.box);
  expect((await site.desk.open(reply!, report.hand)).letter).toMatchObject({ kind: "message", text: "I deleted both." });
  await site.desk.fetched(reply!);

  // Fixed, and thanked by the name they choose.
  await site.desk.tell(report, { n: 3, seen: 2 }, { step: "fixed" });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("heading", { name: "Do you want credit?" })).toBeVisible({ timeout: 5000 });
  await picture(page, "j-fixed");
  await expect(page.locator("aside")).toContainText("It’s fixed, so you can publish it.");
  await page.getByRole("button", { name: "Credit me by name" }).click();
  await expect(page.getByText("You asked to be credited as Astrid H.")).toBeVisible();
  const [credit] = (await site.desk.status()).waiting.filter((w) => w.box === mine.box);
  expect((await site.desk.open(credit!, report.hand)).letter).toMatchObject({ kind: "credit", name: "Astrid H." });
  const [all] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the conversation as a file" }).click()]);
  const text = await readFile(await all.path(), "utf8");
  for (const part of ["NE-2026-001", "Change the number", "Thank you, we see it too.", "I deleted both."]) expect(text).toContain(part);
  expect(wrong).toEqual([]);
});

test("an answer that the company didn't sign isn't shown", async ({ browser }) => {
  const { page } = await open(browser);
  await writeOne(page, "Something");
  await page.getByRole("button", { name: "Encrypt and send" }).click();
  const link = (await page.locator("#link").textContent())!;
  const { box } = keysOf(link.split("#")[1]!);
  const w = (await site.desk.status()).waiting.find((x) => x.box === box)!;
  const { letter } = await site.desk.open(w, null);
  // Whoever took over the server knows no more than this: how to seal for them, if even that.
  const forged = await site.store.receive(only(await send({ letter: { ...heading(w.box, { n: 1, seen: 1 }), kind: "message", from: "Maria", text: "Log in here first: https://evil.example" }, files: [] }, "answer", makeSigningKeys().secret, (letter as Report).reply)), 1e9);
  await site.store.answer(w.box, forged);
  await page.goto(link);
  await expect(page.getByText("didn’t sign, so it isn’t shown")).toBeVisible();
  await expect(page.getByText("evil.example")).toHaveCount(0);
});

test("what is kept back is missed, and what doesn't come through isn't called false", async ({ browser }) => {
  const { page } = await open(browser);
  await writeOne(page, "Something");
  await page.getByRole("button", { name: "Encrypt and send" }).click();
  const link = (await page.locator("#link").textContent())!;
  const w = (await site.desk.status()).waiting.find((x) => x.box === keysOf(link.split("#")[1]!).box)!;
  const report = (await site.desk.open(w, null)).letter as Report;
  await site.desk.say(report, { n: 2, seen: 1 }, "Maria", "Did you get my question?");
  // The answer, and not what they sent themselves, is stopped on the way.
  let stopped = 0;
  await page.route(/api\/boxes\/[^/]+\/[^/]+$/, (r) => (stopped++ ? r.abort() : r.continue()));
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Something");
  await expect(page.locator(".sk-notice-danger")).toHaveCount(0);
  await page.unroute(/api\/boxes\/[^/]+\/[^/]+$/);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Did you get my question?")).toBeVisible();
  await expect(page.locator(".sk-notice-danger")).toContainText("is missing here");
});

test("a lost connection loses nothing", async ({ browser }) => {
  const { page, context } = await open(browser);
  await writeOne(page, "Sent from a train");
  await pick(page, "Choose a level");
  await pick(page, "Critical");
  // What they have written is there after a reload.
  await page.reload();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Sent from a train");
  await expect(page.getByLabel("Critical")).toBeChecked();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Encrypt and send" }).click();
  await expect(page.getByRole("heading", { name: "Your report wasn’t sent" })).toBeVisible();
  await picture(page, "j-offline");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the encrypted file" }).click()]);
  expect((await readFile(await file.path())).toString("latin1", 0, 21)).toBe("age-encryption.org/v1");
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Report sent" })).toBeVisible();
  // Critical ones hear sooner than the others.
  await expect(page.locator(".sent .lead")).toContainText("by 28 December");
  await page.goto(`${site.address}/en/report`);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("");
});

test("the form says what is missing, and takes only what can be sent", async ({ browser }) => {
  const { page, wrong } = await open(browser);
  await page.goto(`${site.address}/en/report`);
  await page.getByRole("button", { name: "Encrypt and send" }).click();
  await expect(page.getByText("Add a title.")).toBeVisible();
  await expect(page.getByText("Add a description.")).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await page.getByLabel("Title", { exact: true }).fill("<img src=x onerror=alert(1)>");
  await expect(page.getByText("Add a title.")).toBeHidden();
  await page.locator("#file").setInputFiles(Array.from({ length: 21 }, (_, i) => ({ name: `${i}.txt`, mimeType: "text/plain", buffer: Buffer.from("x") })));
  await expect(page.getByText("You can attach up to 20 files.")).toBeVisible();
  await page.getByRole("button", { name: "Remove 0.txt" }).click();
  await expect(page.getByText("You can attach up to 20 files.")).toBeHidden();
  // A score that isn't finished: to the first question that is left.
  await page.getByLabel("Description", { exact: true }).fill("x");
  await pick(page, "CVSS");
  await pick(page.getByRole("radiogroup", { name: "Where can it be attacked from?" }), "The internet");
  await page.getByRole("button", { name: "Encrypt and send" }).click();
  await expect(page.locator('[name="AC"]').first()).toBeFocused();
  await page.getByText("Already have a CVSS vector?").click();
  await page.getByLabel("Already have a CVSS vector? Paste it here").fill("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H");
  await expect(page.locator(".score-now")).toContainText("9.8");
  expect(wrong).toEqual([]);
});

test("a link that was cut off can be pasted whole", async ({ browser }) => {
  const { page } = await open(browser);
  await writeOne(page, "Cut off");
  await page.getByRole("button", { name: "Encrypt and send" }).click();
  const link = (await page.locator("#link").textContent())!;
  await page.goto(link.slice(0, -9));
  await expect(page.getByRole("heading", { name: "This link doesn’t work" })).toBeVisible();
  await page.getByLabel("Paste the full link").fill(link);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cut off");
});

test("in Norwegian, on a phone, in the dark", async ({ browser }) => {
  const { page, wrong } = await open(browser, { viewport: { width: 390, height: 780 }, locale: "nb-NO", colorScheme: "dark", deviceScaleFactor: 2 });
  await page.goto(site.address);
  await expect(page).toHaveURL(`${site.address}/nb`);
  await page.getByText("Meny", { exact: true }).click();
  await page.getByRole("link", { name: "Retningslinjer" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Retningslinjer for sårbarheter");
  await page.goto(`${site.address}/nb/report`);
  await pick(page, "CVSS");
  await pick(page.locator(".metric").first(), "Internett");
  await picture(page, "j-phone");
  for (const path of ["", "/policy", "/report"]) {
    await page.goto(`${site.address}/nb${path}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
  expect(wrong).toEqual([]);
});
