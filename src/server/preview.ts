// A page as one document that needs nothing else: its CSS is in it, its pictures and fonts are data:
// addresses, and nothing in it runs or can be sent. Flawtrail shows it in a frame beside its editor.
//
// It is made from the page that visitors get, so the two can't grow apart. All text in that page is
// escaped (html.ts), so what looks like a tag or an attribute in it is always one of ours.
import type { Built } from "./built.ts";
import { escape, type Html } from "./html.ts";
import type { Beside, Site } from "./site.ts";

/** 1.5 MB, however somebody counts a megabyte. */
const MOST = 1_500_000;

// The parts of CSS that matter here. Comments and strings are found too, because an address in one of
// them isn't an address. None of these can fail halfway, so a file with a mistake takes no longer.
const TEXT = String.raw`"[^"\\\n]*(?:\\[^][^"\\\n]*)*"?|'[^'\\\n]*(?:\\[^][^'\\\n]*)*'?`;
const COMMENT = String.raw`/\*[^]*?(?:\*/|$)`;
const ADDRESS = String.raw`url\(\s*(${TEXT}|[^"')]*)\s*\)?`;
const PARTS = new RegExp(`${COMMENT}|${ADDRESS}|${TEXT}`, "gi");
const BEFORE_IMPORT = new RegExp(String.raw`\s+|${COMMENT}|@charset[^;]*;`, "iy");
const IMPORT = new RegExp(String.raw`@import\s*(?:${ADDRESS}|(${TEXT}))([^;]*);?`, "iy");
const bare = (address: string) => address.trim().replace(/^["']|["']$/g, "");

/** One of our own typefaces, in the CSS that scripts/build.ts made: its family, and the characters that this file has. */
const FACE = /@font-face\{font-family:"?([^;"]+)"?;[^}]*url\([^}]*unicode-range:([^;}]*)\}/g;

interface Sheet {
  css: string;
  /** From `@import "print.css" print`. */
  media: string;
}

/**
 * Leaves the files that a browser wouldn't fetch for this page: for each character it takes the last
 * one in the family that has it. All of them are larger than the whole document may be.
 */
function onlyNeeded(css: string, others: string): string {
  const faces = [...css.matchAll(FACE)].map(([rule, family, range]) => ({ rule, family: family!, ranges: range!.split(",").map((r) => r.trim().slice(2).split("-").map((n) => parseInt(n, 16))) }));
  const text = css.replace(FACE, "") + others;
  const characters = [...new Set(text)].map((c) => c.codePointAt(0)!);
  const needed = new Set<string>();
  for (const family of new Set(faces.map((f) => f.family))) {
    if (!text.includes(family)) continue;
    const files = faces.filter((f) => f.family === family).toReversed();
    for (const c of characters) {
      const found = files.find((f) => f.ranges.some(([from, to = from]) => from! <= c && c <= to!));
      if (found) needed.add(found.rule);
    }
  }
  return css.replace(FACE, (rule) => (needed.has(rule) ? rule : ""));
}

/** The document, or null when it is too large even without any files. */
export function preview({ text }: Html, site: Site, built: Built): string | null {
  const here = new URL("/files/", site.page.address);
  /** What an address stands for, if visitors would get a picture or a font from it. They get nothing from other places, nor from a data: address. */
  const find = (address: string, type = /^(image|font)\//): Beside | null => {
    const url = URL.parse(address, here);
    const [, folder, name = "", ...more] = url?.pathname.split("/") ?? [];
    if (url?.origin !== here.origin || more.length) return null;
    const file = folder === "files" ? site.files.get(name) : folder === "assets" ? built.files.get(name) : null;
    return file && type.test(file.type) ? file : null;
  };
  /** A style sheet of the company's, after those that it imports. The frame can't fetch them. Each is taken once, so they can't go in circles. */
  const taken = new Set<Beside>();
  const sheets = (name: string, media: string): Sheet[] => {
    const file = find(name, /^text\/css/);
    if (!file || taken.has(file)) return [];
    taken.add(file);
    const css = new TextDecoder().decode(file.data);
    const imported: Sheet[] = [];
    let at = 0;
    const next = (what: RegExp) => {
      what.lastIndex = at;
      const found = what.exec(css);
      if (found) at = what.lastIndex;
      return found;
    };
    for (;;) {
      while (next(BEFORE_IMPORT));
      const found = next(IMPORT);
      if (!found) break;
      imported.push(...sheets(bare(found[1] ?? found[2]!), [media, found[3]!.trim()].filter(Boolean).join(" and ")));
    }
    return [...imported, { css: css.slice(at), media }];
  };

  const page = text
    .replace(/<(script|noscript)\b[^>]*>[^]*?<\/\1>|<link\b[^>]*>/g, "")
    // Where nothing is, so that it goes nowhere and still looks like a link.
    .replace(/ href="(?!#)[^"]*"/g, ' href="#-"')
    .replace(' download="key.txt"', "")
    // Without a button that sends, a form with more than one field isn't sent by Enter either.
    .replace(' type="submit"', ' type="button"')
    // Our own code shows the form, and there is none here.
    .replace(' id="form" novalidate hidden', ' id="form"')
    // Without this, a frame looks for #scope in the page around it, and shows that instead.
    .replace("<head>", '<head><base href="about:srcdoc">');
  const own = [{ css: site.theme, media: "" }, ...sheets("style.css", "")];
  const all = [{ css: onlyNeeded(built.files.get(built.css.split("/").at(-1)!)!.data.toString(), page + own.map((s) => s.css).join("")), media: "" }, ...own];

  /** The whole document, with each file as what `shown` says. An empty address leads nowhere, and asks nobody. */
  const make = (shown: (file: Beside) => string): string => {
    const put = (address: string) => {
      const file = find(address);
      return file ? shown(file) : "";
    };
    const styles = all.map(({ css, media }) => {
      const whole = css.replace(PARTS, (part, address?: string) => (address === undefined ? part : `url("${put(bare(address))}")`));
      // This would end the style sheet, also in a string or a comment. To CSS, \/ is the same as /.
      return `<style${media && ` media="${escape(media)}"`}>${whole.replace(/<(?=\/style)/gi, "<\\")}</style>`;
    });
    return page
      .replace(/ src="([^"]*)"/g, (_, address: string) => {
        const src = put(address);
        // Without an address the browser shows the name of the company instead.
        return src && ` src="${src}"`;
      })
      .replace("</head>", () => `${styles.join("\n")}</head>`);
  };

  const times = new Map<Beside, number>();
  let room = MOST - Buffer.byteLength(make((file) => (times.set(file, (times.get(file) ?? 0) + 1), "")));
  if (room < 0) return null;
  // What doesn't fit is left out: first the pictures, then the logo, and fonts last. Without its font
  // every line of the page looks different, and without a picture one place in it is empty. A file that
  // is too large doesn't keep out the smaller ones that come after it.
  const logo = site.logo && site.files.get(site.logo);
  const rank = (file: Beside) => (file.type.startsWith("font/") ? 0 : file === logo ? 1 : 2);
  const kept = new Map<Beside, string>();
  for (const [file, n] of [...times].toSorted(([a], [b]) => rank(a) - rank(b))) {
    const address = `data:${file.type};base64,${Buffer.from(file.data).toString("base64")}`;
    if (address.length * n > room) continue;
    room -= address.length * n;
    kept.set(file, address);
  }
  return make((file) => kept.get(file) ?? "");
}
