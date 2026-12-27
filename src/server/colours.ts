// One colour from the company becomes all that the page needs, light and dark. Whatever they
// choose, the words stay readable: each pair is moved until it has the contrast that WCAG AA asks.
import type { Page } from "../shared/page.ts";

type Lch = [l: number, c: number, h: number];
type Rgb = [number, number, number];
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => linear(Number.parseInt(hex.slice(i, i + 2), 16) / 255)) as Rgb;

function toLch(hex: string): Lch {
  const [r, g, b] = rgb(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(x, y), (Math.atan2(y, x) * 180) / Math.PI];
}
function toHex([l, c, h]: Lch): string {
  const convert = (chroma: number): Rgb => {
    const [x, y] = [chroma * Math.cos((h * Math.PI) / 180), chroma * Math.sin((h * Math.PI) / 180)];
    const [L, M, S] = [(l + 0.3963377774 * x + 0.2158037573 * y) ** 3, (l - 0.1055613458 * x - 0.0638541728 * y) ** 3, (l - 0.0894841775 * x - 1.291485548 * y) ** 3];
    return [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
  };
  // A colour that no screen can show loses some of its strength, and keeps its lightness.
  let strength = c;
  let out = convert(strength);
  while (strength > 0.001 && out.some((v) => v < -0.0005 || v > 1.0005)) out = convert((strength *= 0.94));
  return `#${out.map((v) => Math.round(gamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

const light = (hex: string) => rgb(hex).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i]!, 0);
export function contrast(a: string, b: string): number {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Moves a colour towards black or white until it can be read on another. */
function readable(colour: Lch, on: string, least: number): string {
  const way = light(on) > 0.18 ? -0.01 : 0.01;
  let [l, c, h] = colour;
  let hex = toHex(colour);
  while (contrast(hex, on) < least && l > 0 && l < 1) hex = toHex([(l += way), c, h]);
  return hex;
}

type Vars = Record<string, string>;
const vars = (v: Vars) => Object.entries(v).map(([k, x]) => `--${k}:${x}`).join(";");

/** What means the same on every page, so the company doesn't choose it: how bad something is, and what to look out for. */
const LIGHT: Vars = { critical: "#8f1f55", "on-critical": "#f6e4ed", high: "#b43329", "on-high": "#ffebe9", medium: "#8b5602", "on-medium": "#fff3d7", low: "#2a5f97", "on-low": "#e3edf8", notice: "#4a3408", "on-notice": "#fff0cf", urgent: "#7c241c", "on-urgent": "#ffebe9" };
const DARK: Vars = { critical: "#f0a5da", "on-critical": "#46203b", high: "#f7a792", "on-high": "#4a2620", medium: "#f0c777", "on-medium": "#40321a", low: "#a2c8f3", "on-low": "#1d3550", notice: "#f6dfae", "on-notice": "#463611", urgent: "#fbc4b8", "on-urgent": "#4a2620" };

export function colours(look: Page["look"]): { light: Vars; dark: Vars } {
  const [l, c, h] = toLch(look.colour);
  const some = (l: number, strength: number, most: number): Lch => [l, Math.min(c * strength, most), h];
  const top = (brand: string, bg: string): Vars => {
    const on = contrast("#ffffff", brand) >= 4.5 ? "#ffffff" : readable(some(0.25, 0.4, 0.05), brand, 4.5);
    const way = on === "#ffffff" ? 1 : -1;
    const [bl, bc] = toLch(brand);
    return { brand, on, "on-soft": readable([bl + way * 0.5, Math.min(bc, 0.04), h], brand, 4.5), edge: readable([bl + way * 0.25, Math.min(bc, 0.07), h], brand, 2.2), "on-go": brand === bg ? "" : brand };
  };
  const set = (dark: boolean): Vars => {
    const bg = dark ? toHex(some(0.23, 0.7, 0.032)) : "#ffffff";
    const card = toHex(dark ? some(0.28, 0.75, 0.04) : some(0.976, 0.1, 0.01));
    const go = dark ? readable(some(0.84, 0.9, 0.1), card, 7) : readable([Math.min(l, 0.62), c, h], card, 4.5);
    // Behind the title: the company's colour as it is. On white, and in the dark, not brighter than the page.
    const behind = look.top === "colour" ? (dark && l > 0.45 ? toHex(some(0.32, 0.8, 0.09)) : look.colour) : bg;
    const t = top(behind, bg);
    const [sl, sc, sh] = toLch(look.second ?? go);
    return {
      bg,
      card,
      ink: readable(dark ? some(0.95, 0.15, 0.012) : some(0.27, 0.5, 0.045), card, 10),
      soft: readable(dark ? some(0.78, 0.3, 0.025) : some(0.47, 0.4, 0.035), card, 5),
      line: toHex(dark ? some(0.38, 0.45, 0.034) : some(0.9, 0.12, 0.014)),
      // Around what can be filled in. It has to be seen.
      edges: readable(dark ? some(0.55, 0.4, 0.03) : some(0.66, 0.25, 0.025), bg, 3),
      tint: toHex(dark ? some(0.35, 0.6, 0.05) : some(0.935, 0.35, 0.035)),
      go,
      "go-ink": contrast("#ffffff", go) >= 4.5 ? "#ffffff" : toHex(some(0.2, 0.4, 0.03)),
      second: toHex([dark ? Math.max(sl, 0.65) : sl, sc, sh]),
      brand: t.brand!,
      on: t.on!,
      "on-soft": t["on-soft"]!,
      edge: t.edge!,
      yes: dark ? "#6fd6a4" : "#0b7a55",
      no: dark ? "#f3937a" : "#a13b2d",
      ...(dark ? DARK : LIGHT),
    };
  };
  return { light: set(false), dark: set(true) };
}

const FAMILY: Record<string, string> = { Inter: "Inter Variable", Manrope: "Manrope Variable", "Hanken Grotesk": "Hanken Grotesk Variable", "IBM Plex Sans": "IBM Plex Sans Variable" };
const WEIGHT: Record<string, number> = { Inter: 750, Manrope: 800, "Hanken Grotesk": 850, "IBM Plex Sans": 650 };

/** The style sheet that follows from page.yaml. */
export function theme(look: Page["look"], files: { mark: string | null }): string {
  const { light: l, dark: d } = colours(look);
  const wax = look.seal ?? "#c8493c";
  const always = { radius: `${look.corners}px`, text: `"${FAMILY[look.text]}"`, head: `"${FAMILY[look.headings]}"`, "head-weight": String(WEIGHT[look.headings]), wax, pressed: contrast("#ffffff", wax) > 2.2 ? "#ffffffd9" : "#00000099", paper: toHex([0.965, Math.min(toLch(look.colour)[1], 0.02), toLch(look.colour)[2]]), flap: toHex([0.91, Math.min(toLch(look.colour)[1], 0.03), toLch(look.colour)[2]]) };
  return [
    `:root{color-scheme:${look.dark ? "light dark" : "light"};${vars(always)};${vars(l)}}`,
    ...(look.dark ? [`@media (prefers-color-scheme:dark){:root{${vars(d)}}}`] : []),
    ...(files.mark ? [`.seal-mark{-webkit-mask-image:url("/files/${files.mark}");mask-image:url("/files/${files.mark}")}`] : []),
    ...(look.top === "picture" && look.picture ? [`.top{background-image:linear-gradient(rgb(0 0 0/.55),rgb(0 0 0/.55)),url("/files/${look.picture}")}`, ":root{--on:#fff;--on-soft:#ffffffdb;--edge:#ffffff8c;--brand:#1b1b1b}"] : []),
    "",
  ].join("\n");
}
