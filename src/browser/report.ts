// The form.
import { type Bad, type Copy, handOf, heading, type Severity } from "../shared/letters.ts";
import { recipientOf } from "../shared/seal.ts";
import { keysOf, makeSecret } from "../shared/secret.ts";
import { dayText } from "../shared/words.ts";
import { $, el, facts, fill, icon, pause, rich, save, words } from "./dom.ts";
import { Files } from "./files.ts";
import { Score } from "./score.ts";
import { type Failure, NotSent, post, type Sealed, sealLetter } from "./send.ts";

const form = $<HTMLFormElement>("form");
const button = form.querySelector<HTMLButtonElement>(".send")!;
const state = $("state");
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | RadioNodeList | null;
const value = (name: string) => (field(name)?.value ?? "").trim();

// ── What isn't finished stays in this window ──
const DRAFT = "draft";
const draft = (() => {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
})();
const wordBox = document.getElementById("word");
const scoreBox = document.getElementById("cvss");
const score = scoreBox && facts.ways.some((w) => w !== "level") ? new Score(scoreBox, draft.vector ?? null, keep) : null;

function keep(): void {
  const all = Object.fromEntries([...new FormData(form)].flatMap(([k, v]) => (typeof v === "string" && v && !/^[A-Z]{1,2}$|^version$/.test(k) ? [[k, v]] : [])));
  try {
    sessionStorage.setItem(DRAFT, JSON.stringify({ ...all, ...(score?.vector ? { vector: score.vector } : {}) }));
  } catch {
    // A browser that keeps nothing. Then nothing is kept.
  }
}
function showWay(): void {
  const way = value("bad");
  if (wordBox) wordBox.hidden = way !== "word";
  if (scoreBox) scoreBox.hidden = way !== "cvss";
}
for (const [name, text] of Object.entries(draft)) {
  const f = field(name);
  if (f && name !== "vector") f.value = text;
}
showWay();
form.addEventListener("input", (e) => {
  keep();
  const f = e.target as HTMLElement;
  if (f.getAttribute("aria-invalid")) mark(f.id, "");
});
form.addEventListener("change", showWay);

const files = new Files({ list: $<HTMLUListElement>("files"), drop: $("drop"), input: $<HTMLInputElement>("file"), error: $("files-error"), page: document.body });

function mark(id: string, wrong: string): boolean {
  const error = $(`${id}-error`);
  error.textContent = wrong;
  error.hidden = !wrong;
  if (wrong) $(id).setAttribute("aria-invalid", "true");
  else $(id).removeAttribute("aria-invalid");
  return !wrong;
}

function howBad(): Bad {
  const way = value("bad");
  if (way === "word" && value("severity")) return { by: "word", severity: value("severity") as Severity };
  if (way === "cvss" && score?.vector) return { by: "cvss", vector: score.vector };
  return { by: "unsure" };
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  void write();
});

async function write(): Promise<void> {
  const email = field("email") as HTMLInputElement | null;
  const right = [mark("title", value("title") ? "" : words.needTitle), mark("how", value("how") ? "" : words.needHow), !email || mark("email", email.value.trim() && !/^\S+@\S+\.\S+$/.test(email.value.trim()) ? words.badEmail : ""), files.check()];
  if (right.includes(false)) {
    form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return;
  }
  // Somebody who began with a score and didn't finish it probably wants to.
  if (value("bad") === "cvss" && score && !score.vector) {
    score.focus();
    return;
  }
  button.disabled = true;
  state.textContent = `${words.sealing}…`;
  await pause(30);
  const secret = makeSecret();
  const keys = keysOf(secret);
  const asked = [...form.querySelectorAll<HTMLElement>(".ask")].flatMap((box, i) => {
    const answer = value(`ask-${i}`);
    return answer ? [{ question: box.dataset.question!, answer }] : [];
  });
  const letter: Copy["letter"] = { ...heading(keys.box, { n: 1, seen: 0 }), kind: "report", reply: await recipientOf(keys.identity), hand: handOf(keys.hand), language: facts.language, title: value("title"), where: value("where"), how: value("how"), bad: howBad(), asked, name: value("name"), email: value("email") };
  try {
    const sealed = await sealLetter(keys, letter, await files.read());
    await deliver(secret, sealed, letter);
  } catch (e) {
    button.disabled = false;
    state.textContent = (e as Error).message;
  }
}

async function deliver(secret: string, sealed: Sealed, letter: Extract<Copy["letter"], { kind: "report" }>): Promise<void> {
  state.textContent = `${words.working}…`;
  try {
    const { number } = await post(sealed, (percent) => (state.textContent = fill(words.sending, { percent })));
    sessionStorage.removeItem(DRAFT);
    sent(secret, number, letter);
  } catch (e) {
    button.disabled = false;
    state.textContent = "";
    if (!(e instanceof NotSent)) throw e;
    // Nobody but us can have that box. Another one, and it goes by itself.
    if (e.reason === "taken") return write();
    notSent(e.reason, () => deliver(secret, sealed, letter), sealed);
  }
}

function show(...content: (Node | string | false)[]): void {
  $("write").hidden = true;
  const place = $("sent");
  place.hidden = false;
  place.replaceChildren(...content.filter((c): c is Node | string => !!c));
  place.focus();
  window.scrollTo({ top: 0 });
}

function sent(secret: string, number: string, letter: { bad: Bad }): void {
  const link = `${facts.address}/${facts.language}/r#${secret}`;
  const by = facts.answerBy[letter.bad.by === "word" ? letter.bad.severity : ""] ?? facts.answerBy[""];
  const date = by ? dayText(by, facts.language) : null;
  const copy = el("button", { type: "button", class: "sk-button sk-button-md sk-button-primary", onclick: async () => {
    await navigator.clipboard.writeText(link);
    copy.lastChild!.textContent = ` ${words.copied}`;
    setTimeout(() => (copy.lastChild!.textContent = ` ${words.copyLink}`), 2500);
  } }, icon("copy"), document.createTextNode(` ${words.copyLink}`) as unknown as string);
  const text = fill(words.savedLink, { number, name: facts.name, date: dayText(new Date().toISOString(), facts.language), link });
  show(
    el("h1", {}, words.sentTitle),
    el("p", { class: "lead" }, ...rich(date ? fill(words.sentDate, { number, date }) : fill(words.sentText, { number }))),
    el(
      "div",
      { class: "panel" },
      el("h2", {}, words.keepTitle),
      el("p", {}, words.keepText),
      el("code", { class: "sk-code-sample link", id: "link" }, link),
      el("div", { class: "actions" }, copy, el("button", { type: "button", class: "sk-button sk-button-md", onclick: () => save(`${number}.txt`, text, "text/plain") }, icon("download"), words.saveLink)),
    ),
    el("p", { class: "after" }, el("a", { href: link }, words.openPage)),
  );
}

function notSent(reason: Failure, again: () => Promise<void>, sealed: Sealed): void {
  const why = typeof reason === "object" ? fill(words.refused, reason) : reason === "limit" ? words.limit : reason === "full" ? words.full : words.offline;
  const status = el("p", { class: "sk-help", role: "status" });
  const retry = el("button", { type: "button", class: "sk-button sk-button-md sk-button-primary", onclick: async () => {
    retry.disabled = true;
    // The same words as before, but here where they can be seen.
    const watch = new MutationObserver(() => (status.textContent = state.textContent));
    watch.observe(state, { childList: true, characterData: true, subtree: true });
    await again();
    watch.disconnect();
  } }, words.sendAgain);
  show(
    el("h1", {}, words.notSent),
    el("p", { class: "lead" }, why),
    el("div", { class: "actions" }, retry, !!facts.email && el("button", { type: "button", class: "sk-button sk-button-md", onclick: () => save("report.age", sealed.company, "application/octet-stream") }, icon("download"), words.saveSealed)),
    !!facts.email && el("p", { class: "after soft" }, fill(words.saveSealedText, { name: facts.name, email: facts.email })),
    status,
  );
}

form.hidden = false;
