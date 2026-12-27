import { describe, expect, it } from "vitest";
import { colours, contrast } from "../src/server/colours.ts";
import { readPage } from "../src/shared/page.ts";

const look = (colour: string, top = "colour") => readPage(`name: X\naddress: https://x.example\nlook: { colour: "${colour}", top: ${top} }`).look;

describe("the colours", () => {
  // Every hue, from nearly white to nearly black, and grey.
  const chosen = ["#0f3d36", "#3a2fe0", "#1f4e79", "#f2f0ea", "#ffe600", "#ff7a59", "#00ff88", "#ff00ff", "#808080", "#000000", "#ffffff", "#e30613", "#7fd6b6", "#767676"];
  it.each(chosen.flatMap((c) => ["colour", "white"].map((top) => [c, top] as const)))("can be read with %s, %s on top", (colour, top) => {
    for (const [mode, v] of Object.entries(colours(look(colour, top)))) {
      const pairs: [string, string, number][] = [["ink", "bg", 7], ["ink", "card", 7], ["soft", "bg", 4.5], ["soft", "card", 4.5], ["go", "bg", 4.5], ["go", "card", 4.5], ["go-ink", "go", 4.5], ["on", "brand", 4.5], ["on-soft", "brand", 4.5], ["edges", "bg", 3], ["yes", "bg", 4.5], ["no", "bg", 4.5], ["yes", "card", 4.5], ["no", "card", 4.5], ...["critical", "high", "medium", "low", "notice", "urgent"].map((x): [string, string, number] => [x, `on-${x}`, 4.5])];
      for (const [a, b, least] of pairs) expect(contrast(v[a]!, v[b]!), `${mode}: ${a} ${v[a]} on ${b} ${v[b]}`).toBeGreaterThanOrEqual(least);
    }
  });
  it("are the company's own where it counts", () => {
    expect(colours(look("#0f3d36")).light).toMatchObject({ brand: "#0f3d36", on: "#ffffff", go: "#0f3d36" });
  });
});
