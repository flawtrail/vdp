// HTML where everything that is put in is text, unless it was made here.
import { pieces } from "../shared/words.ts";

export class Html {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}
type Value = Html | string | number | false | null | undefined | Value[];

export const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const render = (v: Value): string => (v instanceof Html ? v.text : Array.isArray(v) ? v.map(render).join("") : v === false || v == null ? "" : escape(String(v)));
export const html = (parts: TemplateStringsArray, ...values: Value[]): Html => new Html(parts.reduce((out, part, i) => out + part + (i < values.length ? render(values[i]) : ""), ""));

/** A text that may have **bold** and links. Lines stay lines. */
export const rich = (text: string): Html =>
  new Html(
    pieces(text)
      .map((p) => {
        const t = escape(p.text).replaceAll("\n", "<br>");
        return p.kind === "bold" ? `<strong>${t}</strong>` : p.kind === "link" ? `<a href="${escape(p.to)}"${p.to.startsWith("https:") ? ' rel="noreferrer"' : ""}>${t}</a>` : t;
      })
      .join(""),
  );
/** For what the browser's code needs to know. It is data: no browser runs it. */
export const data = (id: string, value: unknown): Html => new Html(`<script type="application/json" id="${escape(id)}">${JSON.stringify(value).replaceAll("<", "\\u003c")}</script>`);
