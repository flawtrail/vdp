import { readdir, readFile } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { utf8 } from "../src/shared/bytes.ts";
import { signature } from "../src/shared/desk.ts";
import { type Attached, pack } from "../src/shared/letters.ts";
import type { Show } from "../src/shared/publication.ts";
import { makeSigningKeys } from "../src/shared/sign.ts";
import { type Running, start } from "./start.ts";

let site: Running;
let nordlys: string;
beforeAll(async () => {
  site = await start();
  nordlys = (await readFile("examples/nordlys/page.yaml", "utf8")).replace(/^address: .*$/m, `address: ${site.address}`);
});
afterAll(() => site.stop());

const FRONT: Show = { page: "front", language: "en" };
const least = (more = "") => `name: Nordlys\naddress: ${site.address}\n${more}`;
const file = (name: string, data: Uint8Array | string): Attached => ({ name, type: "", data: typeof data === "string" ? utf8(data) : data });
const css = (text: string) => file("style.css", text);
const logo = async () => file("logo.svg", await readFile("examples/nordlys/logo.svg"));
const base64 = (data: Uint8Array | string) => Buffer.from(data).toString("base64");
/** The style sheets in a document: ours, the look, and the company's. */
const sheets = (html: string) => [...html.matchAll(/<style([^>]*)>(.*?)<\/style>/gs)].map(([, media, text]) => [media, text]);
const own = async (text: string, beside: Attached[] = []) => sheets(await site.desk.preview(least(), [css(text), ...beside], FRONT)).slice(2);

const post = (body: Uint8Array, { path = "/preview", method = "POST", signed = body, secret = site.company.secret } = {}) =>
  fetch(`${site.address}/api/desk${path}`, { method, headers: { authorization: signature(secret, site.address, method, `/api/desk${path}`, signed) }, body: body as BodyInit });
const draft = async (show: unknown = FRONT, yaml = least(), more = {}) => pack({ letter: { v: 1, address: site.address, at: new Date().toISOString(), key: await site.desk.key(), show, ...more } as never, files: [file("page.yaml", yaml)] });
const said = async (r: Response) => [r.status, ...Object.values((await r.json()) as { error: string; message: string })];

describe("a preview", () => {
  it("is one document that needs nothing else and does nothing", async () => {
    const closed = nordlys.replace(/^messages:$/m, "messages:\n  - kind: closed\n    text: { en: We are moving. }");
    for (const [yaml, show, has] of [
      [nordlys, FRONT, "What to expect"],
      [nordlys, { page: "policy", language: "nb" }, "Retningslinjer"],
      [nordlys, { page: "report", language: "en" }, '<form class="form" id="form">'],
      [closed, { page: "report", language: "en" }, "We are moving."],
    ] as [string, Show, string][]) {
      const html = await site.desk.preview(yaml, [await logo()], show);
      expect(html).toContain(has);
      expect(html).not.toMatch(/<(script|noscript|link|iframe|object|meta http)|<[^>]* (on[a-z]+|download|action|srcset)=|type="submit"|\/files\/|\/assets\/|@import/);
      expect([...html.matchAll(/(?:src|href)="([^"]*)"|url\(([^)]*)\)/g)].map((m) => m[1] ?? m[2]!).filter((a) => !/^(#[\w-]+|about:srcdoc|"?data:[^"]*"?)$/.test(a))).toEqual([]);
      expect(html).toContain(`<img src="data:image/svg+xml;base64,${base64((await logo()).data)}"`);
      expect(html.length).toBeLessThan(400_000);
    }
  });
  it("comes as HTML that nobody keeps", async () => {
    const { status, headers } = await post(await draft());
    expect([status, headers.get("content-type"), headers.get("cache-control")]).toEqual([200, "text/html; charset=utf-8", "no-store"]);
    expect(headers.get("content-security-policy")).toContain("default-src 'none'");
  });
  it("has the fonts that the page uses, for the letters that are in it", async () => {
    const fonts = async (yaml: string, beside: Attached[] = []) => [...(await site.desk.preview(yaml, beside, FRONT)).matchAll(/@font-face\{font-family:"?([^;"]+ Variable)"?;[^}]*data:font\/woff2/g)].map((m) => m[1]).toSorted();
    const usual = ["Inter Variable", "JetBrains Mono Variable", "Manrope Variable"];
    expect(await fonts(least())).toEqual(usual);
    expect(await fonts(least("team: Команда"))).toEqual([...usual, ...usual].toSorted());
    expect(await fonts(least("look: { typeface: Lora }"))).toEqual([...usual, "Lora Variable"].toSorted());
    expect(await fonts(least(), [css(':root { --sk-font-display: "Source Serif 4 Variable" }')])).toEqual([...usual, "Source Serif 4 Variable"].toSorted());
  });
  it("has the company's pictures and fonts in its CSS, and nothing from other places", async () => {
    const [png, font] = [file("a.png", "png"), file("b.woff2", "font")];
    const a = `url("data:image/png;base64,${base64("png")}")`;
    for (const [wrote, became] of [
      ["url(a.png)", a],
      ['URL( "/files/a.png?1#x" )', a],
      ["url('../files/a.png')", a],
      [`url(${site.address}/files/a.png)`, a],
      ["url(b.woff2)", `url("data:font/woff2;base64,${base64("font")}")`],
      // What visitors wouldn't see either, or what isn't a picture.
      ...["url(nobody.png)", "url(https://elsewhere.example/files/a.png)", "url(//elsewhere.example/a.png)", "url('data:image/png;base64,AAAA')", "url(style.css)", "url(/files/a.png/x)", "url(/assets/../key.txt)", "url(#x)", "url()", "url(javascript:x)"].map((x) => [x, 'url("")']),
      // Not addresses.
      ...['"url(a.png)"', "'it\\'s url(a.png)'", "/* url(a.png) ' */", '"\\"url(a.png)"'].map((x) => [x, x]),
    ] as [string, string][]) expect(await own(`p { x: ${wrote} } i { y: url(a.png) }`, [png, font]), wrote).toEqual([["", `p { x: ${became} } i { y: ${a} }`]]);
  });
  it("can't be broken out of with CSS", async () => {
    const html = await site.desk.preview(least(), [css('p::before { content: "</style><img src=x>" } /* </STYLE ><b> */ @import url("x.css"); $& $1')], FRONT);
    expect(html.match(/<\/style/gi)).toHaveLength(3);
    expect(sheets(html).at(-1)![1]).toBe('p::before { content: "<\\/style><img src=x>" } /* <\\/STYLE ><b> */ @import url(""); $& $1');
  });
  it("has what the style sheet imports before it, once, as a browser reads it", async () => {
    expect(await own('@charset "utf-8";\n/* a */ @import "a.css"; @import url( b.css ) print;\n@import "https://elsewhere.example/c.css"; @import "a.css"; p { x: y } @import "late.css";', [file("a.css", "@import url(style.css); @import 'b.css' (width > 9px); a {}"), file("b.css", "b {}"), file("late.css", "late {}")])).toEqual([
      [' media="(width > 9px)"'.replace(">", "&#62;"), "b {}"],
      ["", "a {}"],
      ["", 'p { x: y } @import "late.css";'],
    ]);
  });
  it("is never larger than 1.5 MB: pictures are left out first, then the logo, then fonts", async () => {
    const KB = 1024;
    const [big, small, badge, font] = [new Uint8Array(700 * KB), new Uint8Array(50 * KB), new Uint8Array(400 * KB).fill(1), new Uint8Array(400 * KB).fill(2)];
    const html = await site.desk.preview(least("look: { logo: badge.png }"), [css("a { x: url(big.png) } b { x: url(small.png) } @font-face { src: url(f.woff2) }"), file("big.png", big), file("small.png", small), file("badge.png", badge), file("f.woff2", font)], FRONT);
    expect(Buffer.byteLength(html)).toBeLessThanOrEqual(1_500_000);
    expect(["big.png", "small.png", "badge.png", "f.woff2"].filter((_, i) => html.includes(base64([big, small, badge, font][i]!)))).toEqual(["small.png", "badge.png", "f.woff2"]);
    expect(html).toContain('a { x: url("") }');
    // Without its picture, the logo is the name.
    const none = await site.desk.preview(least("look: { logo: badge.png, name beside logo: false }"), [file("badge.png", new Uint8Array(2000 * KB))], FRONT);
    expect(none).toContain('<img alt="Nordlys"');
    // Counted as often as it is there.
    const shown = async (times: number) => (await own("a { x: url(b.png) }".repeat(times), [file("b.png", badge)]))[0]![1]!.split(base64(badge)).length - 1;
    expect([await shown(2), await shown(3)]).toEqual([2, 0]);
  });
  it("says so when there is too much text", async () => {
    await expect(site.desk.preview(least(), [css("/**/".repeat(400_000))], FRONT)).resolves.toContain("What to expect");
    await expect(site.desk.preview(least(), [css("a{}".repeat(500_000))], FRONT)).rejects.toThrow("too large for a preview");
    expect(await said(await post(pack({ letter: { v: 1, address: site.address, at: new Date().toISOString(), key: await site.desk.key(), show: FRONT } as never, files: [file("page.yaml", least()), css("a{}".repeat(500_000))] })))).toEqual([413, "size", expect.any(String)]);
    expect((await said(await post(new Uint8Array(10 * 1024 * 1024 + 1)))).slice(0, 2)).toEqual([413, "size"]);
  });
  it("doesn't take long, whatever is in the CSS", async () => {
    const before = Date.now();
    for (const x of ["/*", "url(", '"', "@import ", " ", "\\", "</style", '@import "', "@charset "]) await site.desk.preview(least(), [css(x.repeat(100_000))], FRONT).catch((e: Error) => expect(e.message).toContain("too large"));
    expect(Date.now() - before).toBeLessThan(5000);
  });

  it("is refused for the same reasons as a page, in the same words", async () => {
    for (const [yaml, beside] of [["name: x", []], [least("colour: red"), []], [least("name: twice"), []], [least().replace(site.address, "https://other.example"), []], [least("look: { logo: no.png }"), []], [least(), [file("x.js", "")]]] as [string, Attached[]][]) {
      const why = await site.desk.publish(yaml, beside).catch((e: Error) => e.message);
      expect(why).toMatch(/^(page\.yaml|address in|x\.js)/);
      for (const show of [FRONT, { page: "data" } as Show]) await expect(site.desk.preview(yaml, beside, show)).rejects.toThrow(why as string);
    }
    expect(await said(await post(await draft(FRONT, "name: x")))).toEqual([400, "page", "page.yaml can't be used:\n  address is missing"]);
    expect(await said(await post(await draft({ page: "front", language: "nb" })))).toEqual([400, "page", "nb isn't listed under languages."]);
    expect(await said(await post(await draft(FRONT, least(), { address: "https://other.example" })))).toEqual([400, "page", "This page was made for https://other.example."]);
    for (const body of [await draft(null), await draft({ page: "private", language: "en" }), utf8("nonsense")]) expect((await said(await post(body))).slice(0, 2)).toEqual([400, "page"]);
  });
  it("is only for the company, and only for looking at", async () => {
    const body = await draft();
    expect((await said(await post(body, { secret: makeSigningKeys().secret }))).slice(0, 2)).toEqual([401, "signature"]);
    expect((await said(await post(body, { signed: await draft(FRONT, least("team: x")) }))).slice(0, 2)).toEqual([401, "signature"]);
    // What the server has seen of a draft can't be published by it: there is no signature for that.
    expect(await said(await post(body, { path: "/page", method: "PUT" }))).toEqual([400, "page", "This page isn't signed by OWNER for this address."]);
  });
  it("is neither kept nor written in the log", async () => {
    const s = await start();
    await s.desk.preview(`name: Secret plans\naddress: ${s.address}`, [], FRONT);
    await s.desk.preview("name: Secret plans", [], FRONT).catch(() => {});
    expect(s.lines).toEqual([]);
    expect((await readdir(s.data, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => f.name)).toEqual([]);
    expect((await fetch(`${s.address}/en`)).status).toBe(503);
    await s.stop();
  });
  it("waits for others when there are many at once", async () => {
    const body = await draft();
    const half = Array.from({ length: 4 }, () => {
      const s = connect(Number(new URL(site.address).port), "localhost");
      s.on("error", () => {}).write(`POST /api/desk/preview HTTP/1.1\r\nhost: x\r\nauthorization: ${signature(site.company.secret, site.address, "POST", "/api/desk/preview", body)}\r\ncontent-length: ${body.length}\r\n\r\nxx`);
      return s;
    });
    await expect.poll(async () => (await post(body)).status).toBe(429);
    expect((await said(await post(body))).slice(0, 2)).toEqual([429, "limit"]);
    half.forEach((s) => s.destroy());
    await expect.poll(async () => (await post(body)).status).toBe(200);
  });
  it("can be what page.yaml says, for tools that don't read YAML", async () => {
    const data = async (yaml: string, beside: Attached[] = []) => JSON.parse(await site.desk.preview(yaml, beside, { page: "data" })) as unknown;
    expect(await data(nordlys)).toEqual({ page: parse(nordlys) });
    // Only what somebody wrote.
    expect(await data(least("look: { dark: false }"))).toEqual({ page: { name: "Nordlys", address: site.address, look: { dark: false } } });
    expect((await post(await draft({ page: "data" }))).headers.get("content-type")).toBe("application/json");
    await expect(data(least("team: &a x\nreward: *a"))).rejects.toThrow("aliases");
  });
});

describe("page.yaml as JSON", () => {
  it("is the same page", async () => {
    const s = await start();
    for (const example of ["nordlys", "kelpie", "havdal", "start"]) {
      const yaml = (await readFile(join("examples", example, "page.yaml"), "utf8")).replace(/^address: .*$/m, `address: ${s.address}`);
      const beside = await readFile(join("examples", example, "logo.svg")).then((data) => [file("logo.svg", data)], () => []);
      const get = async () => (await (await fetch(`${s.address}/en`)).text()).replaceAll(/\?[0-9a-f]{12}/g, "");
      await s.desk.publish(yaml, beside);
      const usual = await get();
      for (const by of [undefined, 2, "\t"]) {
        const json = JSON.stringify(parse(yaml), null, by);
        await s.desk.publish(json, beside);
        expect(await get(), example).toBe(usual);
        expect(await s.desk.preview(json, beside, { page: "data" })).toBe(await s.desk.preview(yaml, beside, { page: "data" }));
      }
    }
    await s.stop();
  });
});
