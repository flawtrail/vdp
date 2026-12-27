// The page's own words. Each language is a file in locales, and English is the one that has all.
import type en from "../../locales/en.json";
import type { Span } from "./dates.ts";

export type Locale = typeof en;
type Vars = Record<string, string | number>;

/** Puts values where a text has {name}. What it doesn't know stays as it is. */
export const fill = (text: string, vars: Vars): string => text.replace(/\{([^{}]{1,40})\}/g, (all, key: string) => (Object.hasOwn(vars, key) ? String(vars[key]) : all));

/** "3 working days", or "every 2 weeks". */
export const spanText = (span: Span, words: Locale, language: string, kind: "span" | "every" = "span"): string => fill(new Intl.PluralRules(language).select(span.n) === "one" ? words[kind][span.unit].one : words[kind][span.unit].other, { n: span.n });
/** "4 January", with the year when it isn't this one's near future. */
export function dayText(day: string, language: string, now = new Date(), year = false): string {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  const near = !year && Math.abs(d.getTime() - now.getTime()) < 200 * 86_400_000;
  return new Intl.DateTimeFormat(language === "en" ? "en-GB" : language, { day: "numeric", month: "long", timeZone: "UTC", ...(near ? {} : { year: "numeric" }) }).format(d);
}

export type Piece = { kind: "text" | "bold"; text: string } | { kind: "link"; text: string; to: string };
/** **bold** and [links](https://…) in a text. Nothing else, and never HTML. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(/\*\*([^*]+)\*\*|\[([^\][]+)\]\(((?:https:\/\/|mailto:|tel:|\/(?![/\\]))[^\s()<>"]+)\)/g)) {
    if (m.index > at) out.push({ kind: "text", text: text.slice(at, m.index) });
    out.push(m[1] ? { kind: "bold", text: m[1] } : { kind: "link", text: m[2]!, to: m[3]! });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ kind: "text", text: text.slice(at) });
  return out;
}
