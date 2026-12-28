// Choosing files: dropped, pasted, or picked.
import type { Attached } from "../shared/letters.ts";
import { cleanName } from "../shared/letters.ts";
import { el, facts, fill, icon, sizeText, words } from "./dom.ts";

const MOST_FILES = 20;

export class Files {
  #list: HTMLUListElement;
  #error: HTMLElement;
  #files: File[] = [];
  constructor(parts: { list: HTMLUListElement; drop: HTMLElement; input: HTMLInputElement; error: HTMLElement; page: HTMLElement }) {
    this.#list = parts.list;
    this.#error = parts.error;
    parts.input.addEventListener("change", () => {
      this.add([...(parts.input.files ?? [])]);
      parts.input.value = "";
    });
    const over = (on: boolean) => parts.drop.classList.toggle("over", on);
    parts.page.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      over(true);
    });
    parts.page.addEventListener("dragleave", (e) => !parts.page.contains(e.relatedTarget as Node | null) && over(false));
    parts.page.addEventListener("drop", (e) => {
      over(false);
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      this.add([...e.dataTransfer.files]);
    });
    parts.page.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      this.add(files);
    });
  }
  get size(): number {
    return this.#files.reduce((n, f) => n + f.size, 0);
  }
  add(files: File[]): void {
    const taken = new Set(this.#files.map((f) => f.name));
    for (const file of files) {
      let name = cleanName(file.name);
      // Two pasted pictures are both called image.png.
      for (let n = 2; taken.has(name); n++) name = cleanName(file.name).replace(/(\.[^.]*)?$/, (end) => `-${n}${end}`);
      taken.add(name);
      this.#files.push(new File([file], name, { type: file.type }));
    }
    this.#show();
  }
  clear(): void {
    this.#files = [];
    this.#show();
  }
  /** Whether they can be sent. Says so if not. */
  check(): boolean {
    const most = facts.most * 1_000_000;
    const wrong = this.#files.length > MOST_FILES ? fill(words.tooMany, { n: MOST_FILES }) : this.size > most ? fill(words.tooBig, { size: sizeText(this.size), most: sizeText(most) }) : "";
    this.#error.textContent = wrong;
    this.#error.hidden = !wrong;
    return !wrong;
  }
  read = (): Promise<Attached[]> => Promise.all(this.#files.map(async (f) => ({ name: f.name, type: f.type, data: new Uint8Array(await f.arrayBuffer()) })));
  #show(): void {
    this.#list.replaceChildren(
      ...this.#files.map((f) =>
        el("li", {}, icon(f.type.startsWith("image/") ? "image" : "file"), el("b", { title: f.name }, f.name), el("small", {}, sizeText(f.size)), el("button", { type: "button", class: "sk-button sk-button-ghost sk-button-square", "aria-label": fill(words.form.remove, { name: f.name }), onclick: () => {
          this.#files = this.#files.filter((x) => x !== f);
          this.#show();
        } }, icon("close"))),
      ),
    );
    this.check();
  }
}
