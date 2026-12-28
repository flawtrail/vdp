// Small helpers. Everything on the page is made of elements and text: the browser is told to
// refuse HTML that comes from a string, so what somebody wrote can never become code.
import type { Facts } from "../server/pages.ts";
import { ICONS, iconAttributes, type IconName } from "../shared/icons.ts";
import { fill, pieces } from "../shared/words.ts";

export const facts = JSON.parse(document.getElementById("facts")!.textContent) as Facts;
export const words = facts.words;
export { fill };

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

type Child = Node | string | false | null | undefined;
type Props = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;
/** An element: what begins with "on" is listened to, and the rest are attributes. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === "function") e.addEventListener(k.slice(2), v);
    else if (v !== false && v !== undefined) e.setAttribute(k, v === true ? "" : String(v));
  }
  e.append(...children.filter((c): c is Node | string => !!c || c === ""));
  return e;
}

/** A text of ours with **bold** and links in it. */
export const rich = (text: string): Node[] => pieces(text).map((p) => (p.kind === "bold" ? el("strong", {}, p.text) : p.kind === "link" ? el("a", { href: p.to, rel: "noreferrer" }, p.text) : document.createTextNode(p.text)));

export function icon(name: IconName, size = 16): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [k, v] of Object.entries(iconAttributes(size))) svg.setAttribute(k, String(v));
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}
export const notice = (text: string, danger = false) => el("div", { class: `sk-notice${danger ? " sk-notice-danger" : ""}` }, icon("warning"), el("p", {}, text));
export const optional = () => el("small", {}, ` ${words.form.optional}`);

export function sizeText(bytes: number): string {
  const number = (n: number, most: number) => new Intl.NumberFormat(facts.language, { maximumFractionDigits: most }).format(n);
  return bytes < 1_000_000 ? fill(words.bytes.kb, { n: number(Math.max(1, bytes / 1000), 0) }) : fill(words.bytes.mb, { n: number(bytes / 1_000_000, 1) });
}

/** Gives somebody a file, without a server that could see it. */
export function save(name: string, data: Uint8Array | string, type: string): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = el("a", { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A row of choices where one is chosen. */
export function choice(name: string, options: [value: string, label: string][], chosen: string | undefined, label: string, on: (value: string) => void, size = "full"): HTMLDivElement {
  return el("div", { class: `sk-segmented sk-segmented-${size}`, role: "radiogroup", "aria-label": label }, ...options.map(([value, text]) => el("label", { class: "sk-segmented-item" }, el("input", { type: "radio", name, value, checked: value === chosen, onchange: () => on(value) }), text)));
}
export const pause = (ms = 0) => new Promise<void>((done) => setTimeout(done, ms));
