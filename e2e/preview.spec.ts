// A page before it is published, in a frame that may do as little as the one in Flawtrail. It has to look
// like the page that visitors get, so the same page is published here too, and the two are compared.
import { type Browser, expect, type Frame, type Page, test } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { utf8 } from "../src/shared/bytes.ts";
import type { Attached } from "../src/shared/letters.ts";
import type { Show } from "../src/shared/publication.ts";
import { type Running, start } from "../test/start.ts";

const NOW = new Date("2026-12-27T12:00:00Z");
const SHOTS = process.env.SHOTS;
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";
const APP = "https://flawtrail.example/";
const SIZE = { width: 1200, height: 1500 };

const CSS = `@charset "utf-8";
/* An address in a comment: url("/files/nobody.png") </style><p>out</p> */
@import url(more.css);
@import "wide.css" (min-width: 100rem);
@font-face { font-family: "Nordlys Sans"; src: url("/files/nordlys-sans.woff2"); font-weight: 400 700; }
:root { --sk-font-display: "Nordlys Sans"; }
.hero, .write { background: url( 'waves.svg' ) no-repeat right top / 120px, url("https://elsewhere.example/x.png"), url(data:image/png;base64,AAAA); }
.footer::before { content: "url(waves.svg) </style> \\"’"; }
`;
let site: Running;
let yaml: string;
const beside: Attached[] = [];
test.beforeAll(async () => {
  site = await start({}, () => NOW);
  yaml = (await readFile("examples/nordlys/page.yaml", "utf8")).replace(/^address: .*$/m, `address: ${site.address}`);
  const font = (await readdir("dist/assets")).find((n) => n.startsWith("lora-latin-wght"))!;
  beside.push(
    { name: "logo.svg", type: "", data: await readFile("examples/nordlys/logo.svg") },
    { name: "waves.svg", type: "", data: utf8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 6"><style>path{fill:#36b98a}</style><path d="M0 0h12v6z"/></svg>') },
    { name: "nordlys-sans.woff2", type: "", data: await readFile(join("dist/assets", font)) },
    { name: "style.css", type: "", data: utf8(CSS) },
    { name: "more.css", type: "", data: utf8(".expect h2 { text-transform: uppercase; background: url(waves.svg) }") },
    { name: "wide.css", type: "", data: utf8("h1 { display: none }") },
  );
  await site.desk.publish(yaml, beside);
});
test.afterAll(() => site.stop());

async function open(browser: Browser, colorScheme: "light" | "dark" = "light"): Promise<{ page: Page; said: string[] }> {
  const page = await browser.newPage({ viewport: SIZE, colorScheme });
  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  page.on("request", (r) => r.url() === APP || r.url().startsWith("data:") || said.push(`asked ${r.url()}`));
  return { page, said };
}
async function framed(page: Page, html: string): Promise<Frame> {
  const body = `<!doctype html><style>body { margin: 0 } iframe { display: block; border: 0; width: 100vw; height: 100vh }</style><iframe sandbox srcdoc="${html.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></iframe>`;
  await page.route(APP, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", headers: { "content-security-policy": POLICY }, body }));
  await page.goto(APP);
  return page.frames()[1]!;
}
/** Everything that can be seen: where it is, how large, and in which colours. A font that is missing moves almost all of it. */
const seen = (where: Page | Frame) =>
  where.evaluate(async () => {
    await document.fonts.ready;
    return [...document.body.querySelectorAll("*")].flatMap((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      const { color, backgroundColor, fontFamily, display } = getComputedStyle(el);
      return width && display !== "none" ? [[el.localName, x, y, width, height, color, backgroundColor, fontFamily].join(" ")] : [];
    });
  });

for (const [name, show, path] of [
  ["front", { page: "front", language: "en" }, "/en"],
  ["policy", { page: "policy", language: "nb" }, "/nb/policy"],
  ["report", { page: "report", language: "en" }, "/en/report"],
] as [string, Show, string][])
  test(`the preview looks like the page: ${name}`, async ({ browser }) => {
    for (const look of ["light", "dark"] as const) {
      const { page, said } = await open(browser, look);
      const preview = await framed(page, await site.desk.preview(yaml, beside, show));
      const got = await seen(preview);
      // Nothing was refused, and nobody was asked for anything.
      expect(said).toEqual([]);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/preview-${name}-${look}.png` });
      const fonts = await preview.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', "")));
      expect(fonts).toEqual(expect.arrayContaining(["Nordlys Sans", "Inter Variable"]));
      expect(await preview.locator(".logo img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);

      await page.goto(site.address + path);
      expect(got).toEqual(await seen(page));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/real-${name}-${look}.png` });
      await page.close();
    }
  });

test("links in the preview go nowhere, and the form can't be sent", async ({ browser }) => {
  const { page, said } = await open(browser);
  let preview = await framed(page, await site.desk.preview(yaml, beside, { page: "report", language: "en" }));
  await preview.getByLabel("Title", { exact: true }).fill("Something");
  await preview.getByLabel("Title", { exact: true }).press("Enter");
  await preview.getByLabel("Description", { exact: true }).fill("Something");
  await preview.getByRole("button", { name: "Encrypt and send" }).click();
  for (const name of ["Policy", "Norsk", "security.txt", "Runs on Flawtrail"]) await preview.getByRole("link", { name }).click();
  await expect(preview.getByLabel("Title", { exact: true })).toHaveValue("Something");

  preview = await framed(page, await site.desk.preview(yaml, beside, { page: "policy", language: "en" }));
  await preview.getByRole("navigation", { name: "Vulnerability disclosure policy" }).getByRole("link", { name: "Disclosure" }).click();
  await expect(preview.getByRole("heading", { name: "Disclosure", exact: true })).toBeInViewport();
  // Playwright listens for its own clicks, and isn't allowed to in this frame.
  expect(said.filter((s) => !s.startsWith("Blocked script execution"))).toEqual([]);
});
