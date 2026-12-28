// page.yaml: all that a company says on its page, and how the page looks. Flawtrail writes this
// file, or somebody keeps it in Git. docs/PAGE.md explains each part, and page.schema.json is made
// from what is here, for editors that help while you write.
import { LineCounter, parse, parseDocument } from "yaml";
import * as z from "zod";
import { type Period, readSpan } from "./dates.ts";
import { SEVERITIES } from "./letters.ts";

// The same choices as in Flawtrail under Settings, Appearance. They stand here too, because this file
// runs without being bundled; test/theme.test.ts compares them with the package's.
export const TONES = ["cool", "neutral", "warm", "tinted"] as const;
export const MENUS = ["colour", "light", "dark"] as const;
export const CORNERS = ["sharp", "standard", "round"] as const;
export const TYPEFACES = ["Schibsted Grotesk", "Inter", "IBM Plex Sans", "Source Sans 3", "Manrope", "Hanken Grotesk", "Source Serif 4", "Lora"] as const;
export const LANGUAGE_CODE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

const Line = z.string().trim().min(1).max(5000);
/** The same in every language, or one for each: "Yes" or { en: Yes, nb: Ja }. */
const Words = z.union([Line, z.record(z.string().regex(LANGUAGE_CODE), Line)]);
export type Words = z.infer<typeof Words>;

const Colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'has to be a colour like "#0f3d36", with quotation marks');
const When = z.string().regex(/^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "has to be a day: 2026-12-22 for once, 12-22 for every year");
const Span = z.string().refine((s) => readSpan(s), "has to be a time like 3 working days, 7 days or 2 weeks");
const Question = z.strictObject({ question: Words, help: Words.optional(), options: z.array(Words).min(2).max(6).optional() });
/** A file beside page.yaml. */
const Beside = z.string().regex(/^[\w-][\w.-]{0,100}\.(svg|png|jpg|jpeg|webp|avif)$/i, "has to be the name of a picture beside this file");

export const MESSAGE_KINDS = ["away", "known", "closed", "news"] as const;

const bySeverity = <T extends z.ZodType>(value: T) => z.strictObject(Object.fromEntries(SEVERITIES.map((s) => [s, value.optional()])) as Record<(typeof SEVERITIES)[number], z.ZodOptional<T>>);

export const Page = z.strictObject({
  name: Line.max(120).describe("The company's name"),
  address: z.url({ protocol: /^https?$/ }).describe("Where the page is, such as https://security.example.com"),
  languages: z.array(z.string().regex(LANGUAGE_CODE)).min(1).max(20).default(["en"]).describe("The first one is shown to people whose language isn't here"),
  team: Words.optional().describe("Who answers, such as security team"),
  reference: z.string().regex(/^[A-Z][A-Z0-9]{0,7}$/, "has to be up to 8 capital letters").optional().describe("What the numbers of reports begin with: NE for NE-2026-031"),
  "time zone": z.string().default("UTC").refine((zone) => {
    try {
      return !!new Intl.DateTimeFormat("en", { timeZone: zone });
    } catch {
      return false;
    }
  }, "has to be a time zone like Europe/Oslo"),
  look: z
    .strictObject({
      colour: Colour.default("#6046d8").describe("Your colour. Buttons, links and the menu follow from it"),
      tone: z.enum(TONES).default("cool").describe("The greys"),
      menu: z.enum(MENUS).default("light").describe("The bar at the top: in your colour, light or dark"),
      corners: z.enum(CORNERS).default("standard"),
      typeface: z.enum(TYPEFACES).optional().describe("One for everything. Without it, text is Inter and headings are Manrope"),
      logo: Beside.optional().describe("logo.svg is found automatically"),
      "name beside logo": z.boolean().default(true).describe("Turn it off if the logo already has the name in it"),
      dark: z.boolean().default(true).describe("Follow the visitor's dark mode"),
    })
    .prefault({}),
  front: z.strictObject({ title: Words.optional(), text: Words.optional() }).prefault({}),
  response: z
    .strictObject({
      first: z.union([Span, bySeverity(Span).refine((s) => Object.keys(s).length, "needs at least one")]).optional().describe("Time to first response, for all reports or for each severity"),
      updates: Span.optional().describe("How often the reporter hears from you after that"),
      fixed: bySeverity(z.union([Span, Words])).optional().describe("Time to fix, for each severity"),
    })
    .prefault({}),
  reward: Words.optional().describe("What you pay. Left out, the page says that you don't pay for reports"),
  commitments: z.array(z.strictObject({ title: Words, text: Words })).max(6).default([]).describe("Anything else you promise"),
  policy: z
    .strictObject({
      allowed: z.array(Words).max(20).optional(),
      "not allowed": z.array(Words).max(20).optional(),
      "not accepted": z.array(Words).max(30).optional().describe("Common reports that are rarely a real risk"),
      "safe harbour": Words.optional().describe("What you promise people who follow the policy. Have a lawyer read it"),
      disclosure: z.union([Span, Words]).optional().describe("How long people wait before they publish"),
      updated: z.iso.date().optional(),
    })
    .prefault({}),
  scope: z.array(z.strictObject({ asset: Words, note: Words.optional(), "in scope": z.boolean().default(true) })).max(100).default([]).describe("What people may test, and what they may not"),
  form: z
    .strictObject({
      severity: z.array(z.enum(["level", "cvss 4.0", "cvss 3.1"])).default(["level", "cvss 4.0", "cvss 3.1"]).describe("How people can rate the severity. They can always leave it out"),
      questions: z.array(z.union([Words, Question])).max(10).default([]).describe("Your own questions"),
      email: z.boolean().default(false).describe("Lets people leave an email address. You have to email them yourself when you reply"),
      "max size": z.number().int().min(1).max(200).default(25).describe("Of a report with its attachments, in MB"),
    })
    .prefault({}),
  contact: z.strictObject({ email: z.email().optional(), phone: Line.max(60).optional().describe("For emergencies while the page is closed. It is in security.txt too") }).prefault({}),
  holidays: z.array(When).max(200).default([]).describe("Days that aren't working days: 12-25 for every year, 2027-03-26 for once"),
  messages: z
    .array(z.strictObject({ kind: z.enum(MESSAGE_KINDS), from: When.optional(), until: When.optional(), text: Words.optional() }).refine((m) => m.text || m.kind === "away" || m.kind === "closed", "needs a text").refine((m) => !m.until || !m.from || m.from.length === m.until.length, "needs a year in both days, or in none").refine((m) => m.kind !== "away" || (m.from && m.until), "needs from and until"))
    .max(30)
    .default([]),
});
export type Page = z.infer<typeof Page>;

/** What is wrong in the file, in words, with the line. */
export class PageError extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super(`page.yaml can't be used:\n${problems.map((p) => `  ${p}`).join("\n")}`);
    this.name = "PageError";
    this.problems = problems;
  }
}

const near = (a: string, b: string): boolean => {
  if (a === b || Math.abs(a.length - b.length) > 2) return a === b;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((next, _, j) => [...next, j ? Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)) : i], []);
  return row[b.length]! <= 2;
};
/** The names that are possible at a place in the file. */
function names(path: PropertyKey[]): string[] {
  let at: unknown = z.toJSONSchema(Page, { io: "input", unrepresentable: "any" });
  for (const key of path) {
    const s = at as { properties?: Record<string, unknown>; items?: unknown; anyOf?: { properties?: object }[] };
    at = typeof key === "number" ? s.items : (s.properties?.[String(key)] ?? {});
  }
  const s = at as { properties?: object; anyOf?: { properties?: object }[] };
  return [s, ...(s.anyOf ?? [])].flatMap((x) => Object.keys(x.properties ?? {}));
}

export function readPage(yaml: string): Page {
  const lines = new LineCounter();
  // No aliases: ten short lines of them can become more than fits in memory.
  const doc = parseDocument(yaml, { lineCounter: lines, prettyErrors: false, merge: false });
  const line = (offset: number) => `line ${lines.linePos(offset).line}`;
  if (doc.errors.length) throw new PageError(doc.errors.slice(0, 5).map((e) => `${line(e.pos[0])}: ${e.message.split("\n")[0]}`));
  let content: unknown;
  try {
    content = doc.toJS({ maxAliasCount: 0 });
  } catch {
    throw new PageError(["YAML aliases (& and *) aren't supported. Write the text out in each place."]);
  }
  const read = Page.safeParse(content);
  if (!read.success) throw new PageError(read.error.issues.flatMap((i) => explain(i)).slice(0, 10));
  const page = read.data;
  const known = new Set(page.languages);
  const lost = [...languagesIn(page)].filter((l) => !known.has(l));
  if (lost.length) throw new PageError([`There are texts in ${lost.join(", ")}, but only ${page.languages.join(", ")} is listed under languages.`]);
  return page;

  function where(path: PropertyKey[]): string {
    for (let n = path.length; n > 0; n--) {
      const node = doc.getIn(path.slice(0, n) as string[], true) as { range?: [number, number, number] } | undefined;
      if (node?.range) return `${line(node.range[0])}: `;
    }
    return "";
  }
  function explain(issue: z.core.$ZodIssue): string[] {
    // Of the ways that a value can be written, the one that was tried.
    if (issue.code === "invalid_union") {
      const closest = issue.errors.toSorted((a, b) => (b[0]?.path.length ?? 0) - (a[0]?.path.length ?? 0))[0];
      if (closest?.[0]?.path.length) return closest.flatMap((x) => explain({ ...x, path: [...issue.path, ...x.path] } as z.core.$ZodIssue));
      const own = issue.errors.flat().find((x) => x.code === "custom" || x.code === "invalid_format");
      return [`${where(issue.path)}${issue.path.join(".")} ${own?.message ?? "isn't valid"}`];
    }
    if (issue.code === "unrecognized_keys")
      return issue.keys.map((key) => {
        const meant = names(issue.path).find((n) => near(n, key));
        return `${where([...issue.path, key])}${[...issue.path, key].join(".")} isn't a known setting${meant ? `. Did you mean ${meant}?` : ""}`;
      });
    const missing = issue.code === "invalid_type" && doc.getIn(issue.path as string[]) === undefined;
    const said = missing ? "is missing" : issue.message.replace(/^Invalid input: expected (\w+), received (\w+)$/, "has to be a $1, not a $2").replace(/^Invalid option: expected one of /, "has to be one of ");
    return [`${where(issue.path)}${issue.path.join(".") || "The file"} ${said}`];
  }
}

/** The same file as it was written, without what follows from what isn't there. Only for one that `readPage` has read. */
export const written = (yaml: string): unknown => parse(yaml, { merge: false, maxAliasCount: 0 });

/** A question of the company's own is a text, or a text with more around it. */
export const questionOf = (a: Page["form"]["questions"][number]): z.infer<typeof Question> => (typeof a === "object" && "question" in a ? (a as z.infer<typeof Question>) : { question: a });

const TEXTS = ["team", "front", "response", "reward", "commitments", "policy", "scope", "form", "messages"] as const;
/** Every language that there is a text in. */
function languagesIn(page: Page): Set<string> {
  const out = new Set<string>();
  const look = (x: unknown): void => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) return x.forEach(look);
    const keys = Object.keys(x);
    const words = keys.length > 0 && keys.every((k) => LANGUAGE_CODE.test(k)) && Object.values(x).every((v) => typeof v === "string");
    if (words) keys.forEach((k) => out.add(k));
    else Object.values(x).forEach(look);
  };
  for (const key of TEXTS) look(page[key]);
  return out;
}

/** A text in a language, or in the first one that the page has. */
export function say(words: Words, language: string, first: string): string {
  return typeof words === "string" ? words : (words[language] ?? words[first] ?? Object.values(words)[0]!);
}

export interface Shown {
  kind: (typeof MESSAGE_KINDS)[number];
  text?: Words | undefined;
  from: string | null;
  until: string | null;
}
export const periodOf = (m: Page["messages"][number]): Period | null => (m.from || m.until ? { from: m.from ?? (m.until!.length > 5 ? "0000-01-01" : "01-01"), until: m.until } : null);
