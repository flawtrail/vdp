import { CORNER_STYLES, contrast, MENU_STYLES, TONES, TYPEFACES } from "@flawtrail/design";
import { describe, expect, it } from "vitest";
import { tabIcon } from "../src/server/pages.ts";
import { barClass, theme } from "../src/server/theme.ts";
import * as choices from "../src/shared/page.ts";

const least = "name: Nordlys\naddress: https://security.nordlys.example\nlook:\n  ";
const page = (look = "dark: true") => choices.readPage(least + look);

describe("the look", () => {
  it("has the same choices as Flawtrail", () => {
    expect(choices.TONES.toSorted()).toEqual([...TONES].toSorted());
    expect(choices.MENUS.toSorted()).toEqual([...MENU_STYLES].toSorted());
    expect(choices.CORNERS.toSorted()).toEqual([...CORNER_STYLES].toSorted());
    expect(choices.TYPEFACES.toSorted()).toEqual([...TYPEFACES].toSorted());
  });
  it("follows the company's colour, also when it's written in capitals", () => {
    const { look } = page('colour: "#0F5C4D"');
    expect(theme(look)).toContain("#0f5c4d");
    expect(theme(look)).toBe(theme(page('colour: "#0f5c4d"').look));
    expect(theme(look)).not.toBe(theme(page().look));
  });
  it("is dark only when the company lets it be", () => {
    expect(theme(page('colour: "#0f5c4d"').look)).toContain("prefers-color-scheme");
    expect(theme(page('colour: "#0f5c4d"\n  dark: false').look)).not.toContain("prefers-color-scheme");
  });
  it("has the bar in the company's colour, light or dark", () => {
    expect(new Set(choices.MENUS.map((m) => barClass(page(`menu: ${m}`).look))).size).toBe(3);
  });
  it("draws a letter for the tab that can be read on any colour", () => {
    for (const colour of ["#0f5c4d", "#ffe14d", "#ffffff", "#000000", "#808080"]) {
      const [, behind, letter] = /<rect[^>]* fill="(#[0-9a-f]{6})".*<text[^>]* fill="(#[0-9a-f]{6})">N<\/text>/.exec(tabIcon(page(`colour: "${colour}"`)).text)!;
      expect(behind).toBe(colour);
      expect(contrast(letter!, colour)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
