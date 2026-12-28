// The pictures of the page on flawtrail.com and in its guide, light and dark, and twice or three times as
// large as they are there. They are of an invented power company:
//
//   PICTURES=<a folder> pnpm test:browser pictures
//
// Without a folder there is nothing to do.
import { type Browser, type Page, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { mock } from "node:test";
import type { Report } from "../src/shared/letters.ts";
import { type Running, start } from "../test/start.ts";

const out = process.env.PICTURES ?? "";
const SCREEN = { width: 1200, height: 750 };
let site: Running;

type Look = "light" | "dark";
async function open(from: Browser, path: string, colorScheme: Look, deviceScaleFactor: number, viewport = SCREEN): Promise<Page> {
  const page = await (await from.newContext({ viewport, colorScheme, deviceScaleFactor, locale: "en-GB", timezoneId: "Europe/Oslo", reducedMotion: "reduce" })).newPage();
  await page.clock.setFixedTime(new Date());
  await page.goto(site.address + path, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  return page;
}
/** A part of the page, or what a window shows, straight to WebP, which Playwright can't do itself. */
async function save(page: Page, name: string, cut = { x: 0, y: 0, ...SCREEN }): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  // Without it the picture would have one dot for each of the page's.
  const scale = await page.evaluate(() => devicePixelRatio);
  const { data } = await cdp.send("Page.captureScreenshot", { format: "webp", quality: 92, clip: { ...cut, scale }, captureBeyondViewport: true });
  await writeFile(join(out, `${name}.webp`), Buffer.from(data, "base64"));
  console.log(name, `${cut.width} x ${cut.height}`);
}
const pick = (page: Page, question: string, answer: string) => page.getByRole("radiogroup", { name: question }).getByRole("radio", { name: answer, exact: true }).check();

test("pictures", async ({ browser }) => {
  test.skip(!out, "Nobody asked for them.");
  test.setTimeout(120_000);
  await mkdir(out, { recursive: true });
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-08T13:20:00Z") });
  site = await start();
  await site.publish("nordlys");

  let link = "";
  for (const look of ["light", "dark"] as const) {
    await save(await open(browser, "/en", look, 2), `vdp-${look}`);

    const form = await open(browser, "/en/report", look, 3, { width: 900, height: 1000 });
    await form.getByLabel("Title", { exact: true }).fill("Anyone can read other customers’ invoices");
    await form.getByLabel("Affected asset").fill("portal.nordlys.example");
    await form.getByLabel("Description", { exact: true }).fill("Sign in as any customer and open one of your invoices. The address ends with its number.\n\nChange the number by one, and you see the invoice of somebody else: name, address and what they used.");
    await form.getByRole("radio", { name: "CVSS", exact: true }).check();
    for (const [question, answer] of [["Where can it be attacked from?", "The internet"], ["Must a defence be bypassed?", "No"], ["Does it depend on timing or luck?", "No"], ["What access does the attacker need?", "Regular user"], ["Must another person do something?", "No"]] as const) await pick(form, question, answer);
    const metrics = form.locator(".metric");
    await metrics.nth(5).getByRole("radio", { name: "All", exact: true }).check();
    for (const i of [6, 8, 9]) await metrics.nth(i).getByRole("radio", { name: "None", exact: true }).check();
    for (const i of [7, 10]) await metrics.nth(i).getByRole("radio", { name: "No", exact: true }).check();
    await form.evaluate(() => (document.activeElement as HTMLElement).blur());
    // From the score to the end of what it does to this system. The website puts round corners of its own on it.
    await form.locator(".score").evaluate((el: HTMLElement) => Object.assign(el.style, { borderRadius: "0", boxShadow: "none" }));
    await form.waitForTimeout(400);
    const [whole, last] = [(await form.locator(".score").boundingBox())!, (await metrics.nth(7).boundingBox())!];
    const above = await form.evaluate(() => scrollY);
    await save(form, `vdp-score-${look}`, { x: Math.ceil(whole.x) + 1, y: Math.ceil(whole.y + above) + 1, width: Math.floor(whole.width) - 2, height: Math.round(last.y + last.height - whole.y) + 14 });

    if (!link) {
      await form.getByRole("group", { name: "Did you see anyone’s personal data?" }).getByRole("radio", { name: "Yes", exact: true }).check();
      await form.getByLabel("Your name").fill("Astrid H.");
      await form.getByRole("button", { name: "Encrypt and send" }).click();
      link = (await form.locator("#link").textContent())!;
      const mine = (await site.desk.status()).waiting[0]!;
      const report = (await site.desk.open(mine, null)).letter as Report;
      await site.desk.fetched(mine);
      mock.timers.setTime(Date.parse("2026-12-09T08:05:00Z"));
      await site.desk.tell(report, { n: 1, seen: 1 }, { step: "confirmed", score: { severity: "high", score: 8.6, vector: "CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N", why: "The same address can also change where an invoice is sent." }, next: "2026-12-16", publish: "2027-03-08" });
      await site.desk.say(report, { n: 2, seen: 1 }, "Maria", "Thank you, we see it too, and we have started on a fix.\n\nDid you open more invoices than the two in your report? We have to know who to tell.");
      const reply = await open(browser, link.slice(site.address.length), "light", 1);
      mock.timers.setTime(Date.parse("2026-12-09T09:40:00Z"));
      await reply.clock.setFixedTime(new Date());
      await reply.getByLabel("Your reply").fill("Only those two, and I have deleted both.");
      await reply.getByRole("button", { name: "Encrypt and send" }).click();
      await reply.locator(".talk .me").filter({ hasText: "Only those two" }).waitFor();
    }
    const talk = await open(browser, link.slice(site.address.length), look, 2);
    await talk.getByText("Only those two").waitFor();
    await save(talk, `vdp-private-${look}`);
  }
  await site.stop();
});
