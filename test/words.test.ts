import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fill, pieces } from "../src/shared/words.ts";

const read = (file: string) => JSON.parse(readFileSync(new URL(`../locales/${file}`, import.meta.url), "utf8")) as object;
const flat = (x: object, at = ""): [string, string][] => Object.entries(x).flatMap(([k, v]) => (typeof v === "string" ? [[`${at}${k}`, v] as [string, string]] : flat(v as object, `${at}${k}.`)));
const english = new Map(flat(read("en.json")));

describe("the words", () => {
  it.each(readdirSync(new URL("../locales", import.meta.url)).filter((f) => f !== "en.json"))("%s has what English has, with the same places to fill in", (file) => {
    const other = new Map(flat(read(file)));
    expect([...other.keys()].toSorted()).toEqual([...english.keys()].toSorted());
    const places = (t: string) => (t.match(/\{[^}]+\}|\[\[/g) ?? []).toSorted();
    for (const [key, text] of other) expect(places(text), key).toEqual(places(english.get(key)!));
  });
  it("are filled in once, and what isn't known stays", () => {
    expect(fill("{a} and {b} and {next answer}", { a: "{b}", "next answer": "6 January" })).toBe("{b} and {b} and 6 January");
    expect(fill("{constructor}", {})).toBe("{constructor}");
  });
  it("can have bold and links, but no address that runs something", () => {
    expect(pieces("**Yes.** See [this](https://a.example/b) or [that](/rules).").map((p) => p.kind)).toEqual(["bold", "text", "link", "text", "link", "text"]);
    for (const bad of ["[x](javascript:alert(1))", "[x](data:text/html,1)", '[x](https://a"onclick=1)', "[x](http://a.example)"]) expect(pieces(bad).every((p) => p.kind === "text")).toBe(true);
    // Browsers read both of these as another address.
    for (const bad of ["[x](//evil.example)", "[x](/\\evil.example)"]) expect(pieces(bad).every((p) => p.kind === "text")).toBe(true);
  });
});
