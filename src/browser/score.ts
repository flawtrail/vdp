// The CVSS score, asked in the words of somebody who sees it for the first time. The official
// name stands beside each question, for those who know them.
import { LABELS, left, METRICS, readVector, scoreOf, severityOf, toVector, type Values, type Version } from "../shared/cvss.ts";
import type { Severity } from "../shared/letters.ts";
import { choice, el, facts, fill, words } from "./dom.ts";

const VERSIONS = facts.ways.flatMap((w) => (w === "cvss 4.0" ? ["4.0" as const] : w === "cvss 3.1" ? ["3.1" as const] : []));
const GROUPS: Record<Version, [title: keyof typeof words.cvss, keys: string[]][]> = {
  "4.0": [["how", ["AV", "AC", "AT", "PR", "UI"]], ["here", ["VC", "VI", "VA"]], ["there", ["SC", "SI", "SA"]]],
  "3.1": [["how", ["AV", "AC", "PR", "UI", "S"]], ["what", ["C", "I", "A"]]],
};
type Asked = { ask: string } & Record<string, string>;
const asked = (version: Version, key: string): Asked => words.cvss[(key === "AC" && version === "3.1" ? "AC31" : key.length === 2 && /^[VS][CIA]$/.test(key) ? key[1]! : key) as "AV"] as Asked;

export const severityTag = (s: Severity) => el("span", { class: `sk-severity sk-severity-${s}` }, words.severity[s]);

export class Score {
  #root: HTMLElement;
  #now = el("div", { "aria-live": "polite" });
  #number = el("b");
  #values: Record<Version, Values> = { "4.0": {}, "3.1": {} };
  #version: Version;
  #changed: () => void;
  constructor(root: HTMLElement, vector: string | null, changed: () => void) {
    this.#root = root;
    this.#changed = changed;
    const kept = vector ? readVector(vector) : null;
    this.#version = kept && VERSIONS.includes(kept.version) ? kept.version : VERSIONS[0]!;
    if (kept) this.#values[kept.version] = kept.values;
    this.#draw();
  }
  /** Null until everything is answered. */
  get vector(): string | null {
    return left(this.#version, this.#values[this.#version]) ? null : toVector(this.#version, this.#values[this.#version]);
  }
  focus(): void {
    const next = Object.keys(METRICS[this.#version]).find((k) => !this.#values[this.#version][k]);
    this.#root.querySelector<HTMLElement>(next ? `[name="${next}"]` : "input")?.focus();
  }
  #draw(): void {
    const version = this.#version;
    const values = this.#values[version];
    const metric = (key: string) => {
      const w = asked(version, key);
      const options = [...(METRICS[version] as Record<string, string>)[key]!].map((v): [string, string] => [v, w[v]!]);
      return el("div", { class: "metric" }, el("div", {}, el("b", {}, w.ask), el("small", {}, LABELS[key]!)), choice(key, options, values[key], `${w.ask} (${LABELS[key]!})`, (v) => {
        values[key] = v;
        this.#show();
        this.#changed();
      }));
    };
    const wrong = el("p", { class: "sk-error", role: "alert", hidden: true }, fill(words.pasteBad, { version: VERSIONS.join(", ") }));
    const paste = el("input", { type: "text", class: "sk-input", "aria-label": words.paste, placeholder: `CVSS:${version}/AV:N/…`, autocomplete: "off", spellcheck: "false", oninput: () => {
      const read = readVector(paste.value);
      const good = !!read && VERSIONS.includes(read.version);
      wrong.hidden = good || !paste.value.trim();
      if (!good) return;
      this.#version = read.version;
      this.#values[read.version] = read.values;
      this.#draw();
      this.#changed();
    } });
    this.#root.replaceChildren(
      el(
        "div",
        { class: "score panel" },
        el("div", { class: "score-now" }, this.#number, this.#now, VERSIONS.length > 1 && choice("version", VERSIONS.map((v) => [v, v]), version, words.version, (v) => {
          this.#version = v as Version;
          this.#draw();
          this.#changed();
          this.#root.querySelector<HTMLElement>('[name="version"]:checked')?.focus();
        }, "xs")),
        el("div", { class: "score-body" }, ...GROUPS[version].flatMap(([title, keys]) => [el("h3", {}, words.cvss[title] as string), ...keys.map(metric)]), el("details", {}, el("summary", {}, words.paste), paste, wrong)),
      ),
    );
    this.#show();
  }
  #show(): void {
    const values = this.#values[this.#version];
    const missing = left(this.#version, values);
    if (missing) {
      this.#number.textContent = "–";
      this.#now.replaceChildren(el("p", {}, words.choose, " ", fill(words.left, { n: missing })));
      return;
    }
    const score = scoreOf(this.#version, values);
    const severity = severityOf(score);
    this.#number.textContent = new Intl.NumberFormat(facts.language, { minimumFractionDigits: 1 }).format(score);
    this.#now.replaceChildren(...(severity ? [severityTag(severity)] : []), el("code", {}, toVector(this.#version, values)));
  }
}
