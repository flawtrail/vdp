// The page where somebody reads the answers. The key is in the address, after the #, and stays in
// the browser: the server gives out envelopes, and they are opened here.
import { readVector, scoreOf, severityOf } from "../shared/cvss.ts";
import { type Attached, type Copy, handOf, heading, inOrder, type Message, missing, type Place, readAnswer, readCopy, type Severity, type State } from "../shared/letters.ts";
import { type Keys, keysOf, readSecret } from "../shared/secret.ts";
import { dayText } from "../shared/words.ts";
import { $, el, facts, fill, icon, notice, optional, rich, save, sizeText, words } from "./dom.ts";
import { Files } from "./files.ts";
import { severityTag } from "./score.ts";
import { NotSent, post, sealLetter } from "./send.ts";

const root = $("private");
const date = (at: string) => dayText(at, facts.language);
type Report = Extract<Copy["letter"], { kind: "report" }>;
interface Shown {
  number: string;
  created: string;
  waiting: boolean;
  dropped: string | null;
  envelopes: { id: string; mine: boolean; at: string; size: number }[];
}
type Read = { by: "me"; letter: Copy["letter"]; copy: Copy } | { by: "them"; letter: Message | State; files: Attached[] };
/** What nobody signed only says that there is something wrong. */
type Entry = Read | { by: "nobody" };

/** What has been opened already doesn't have to be opened again. */
const opened = new Map<string, Entry>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** What somebody is writing. It stays when something new comes in the meantime. */
let writing: HTMLElement | null = null;
let thanking: HTMLElement | null = null;
let shown = "";
/** Which letter the next one from here is. */
let place: Place = { n: 2, seen: 0 };

async function start(): Promise<void> {
  clearTimeout(timer);
  opened.clear();
  writing = thanking = null;
  const secret = readSecret(location.hash);
  if (!secret) return lost(location.hash.length > 1 ? words.lostHalf : "");
  root.replaceChildren(el("p", { class: "narrow" }, `${words.opening}…`));
  await refresh(keysOf(secret));
}

async function refresh(keys: Keys): Promise<void> {
  const ask = (path = "") => fetch(`/api/boxes/${keys.box}${path}`, { headers: { authorization: `Door ${keys.door}` }, cache: "no-store" });
  const answer = await ask().catch(() => null);
  if (answer?.status === 404) return lost(words.lostGone);
  if (!answer?.ok) {
    if (!opened.size) return offline();
    timer = setTimeout(() => void refresh(keys), 60_000);
    return;
  }
  const box = (await answer.json()) as Shown;
  const fresh = box.envelopes.filter((e) => !opened.has(e.id));
  // Which key the company had when somebody first wrote is in their own first copy.
  const hand = handOf(keys.hand);
  // One that didn't come through isn't a false one: it is asked for again the next time.
  const load = async (id: string) => {
    const res = await ask(`/${id}`).catch(() => null);
    return res?.ok ? res.arrayBuffer().then((b) => new Uint8Array(b), () => null) : null;
  };
  const read = async (e: Shown["envelopes"][number], how: (sealed: Uint8Array) => Promise<Entry>) => {
    const sealed = await load(e.id);
    if (sealed) opened.set(e.id, await how(sealed).catch((): Entry => ({ by: "nobody" })));
  };
  for (const e of fresh.filter((x) => x.mine))
    await read(e, async (sealed) => {
      const copy = await readCopy(sealed, keys.box, keys.identity, hand);
      return { by: "me", letter: copy.letter, copy };
    });
  const owner = [...opened.values()].find((x) => x.by === "me")?.copy.owner ?? facts.owner;
  const theirs = fresh.filter((x) => !x.mine);
  // A few at a time: the server doesn't give out more at once.
  while (theirs.length)
    await Promise.all(
      theirs.splice(0, 5).map((e) =>
        read(e, async (sealed) => {
          const { letter, files } = await readAnswer(sealed, keys.box, keys.identity, owner);
          return { by: "them", letter, files };
        }),
      ),
    );
  const [come, state] = [fresh.some((e) => opened.has(e.id)), JSON.stringify([box.waiting, box.dropped])];
  if (come || state !== shown || !root.querySelector("h1")) draw(keys, box, owner, fresh.every((e) => opened.has(e.id)));
  shown = state;
  timer = setTimeout(() => void refresh(keys), 60_000);
}

const offline = () => root.replaceChildren(el("div", { class: "narrow" }, el("h1", {}, words.readTitle), el("p", { class: "lead" }, words.offlineRead), el("div", { class: "actions" }, el("button", { class: "sk-button sk-button-md sk-button-primary", type: "button", onclick: () => void start() }, words.lostTry))));

function lost(why: string): void {
  const input = el("textarea", { id: "whole-link", class: "sk-input", rows: 3, spellcheck: "false", autocomplete: "off" });
  const again = () => {
    const secret = readSecret(input.value);
    if (!secret) {
      note.textContent = words.lostHalf;
      input.focus();
      return;
    }
    if (location.hash === `#${secret}`) return void start();
    location.hash = secret;
  };
  const note = el("p", { class: "lead", role: "status" }, why || words.lostPaste);
  root.replaceChildren(el("div", { class: "narrow" }, el("h1", {}, words.lostTitle), note, el("div", { class: "field" }, el("label", { class: "sk-label", for: "whole-link" }, words.lostPaste), input), el("div", { class: "actions" }, el("button", { type: "button", class: "sk-button sk-button-md sk-button-primary", onclick: again }, words.lostTry)), el("p", { class: "after soft" }, words.lostEnd)));
}

// ── What it looks like ──
interface Rating {
  severity: Severity | null;
  score: number | null;
}
function rating(bad: Report["bad"]): Rating | null {
  if (bad.by === "word") return { severity: bad.severity, score: null };
  const read = bad.by === "cvss" ? readVector(bad.vector) : null;
  if (!read) return null;
  const score = scoreOf(read.version, read.values);
  return { score, severity: severityOf(score) };
}
const number = (n: number) => new Intl.NumberFormat(facts.language, { minimumFractionDigits: 1 }).format(n);
const scoreText = (s: NonNullable<State["score"]>) => [s.score === undefined ? null : number(s.score), words.severity[s.severity]].filter(Boolean).join(" ");

function attached(files: Attached[]): Node[] {
  // Only pictures that can't have code in them are shown. The rest can be saved.
  const seen = files.filter((f) => /^image\/(png|jpeg|webp|gif|avif)$/.test(f.type));
  const pictures = seen.map((f) => el("img", { src: URL.createObjectURL(new Blob([f.data as BlobPart], { type: f.type })), alt: f.name }));
  const links = files.map((f) => el("li", {}, el("button", { type: "button", class: "text-button", "aria-label": fill(words.downloadFile, { name: f.name, size: sizeText(f.data.length) }), onclick: () => save(f.name, f.data, "application/octet-stream") }, f.name), el("small", {}, sizeText(f.data.length))));
  return [...pictures, ...(links.length ? [el("ul", { class: "files" }, ...links)] : [])];
}

/** `all`: everything that is there has come through. */
function draw(keys: Keys, box: Shown, owner: string, all: boolean): void {
  // A letter that the server shows twice is still one letter.
  const once = [...new Map([...opened.values()].flatMap((e) => (e.by === "nobody" ? [] : [[e.letter.id, e] as const]))).values()];
  const from = (who: Read["by"]) => once.filter((e) => e.by === who);
  const forged = [...opened.values()].some((e) => e.by === "nobody");
  const entries = inOrder(from("me"), from("them"));
  const first = entries.find((e) => e.letter.kind === "report");
  if (first?.by !== "me") return all ? lost(words.lostGone) : offline();
  const report = first.letter as Report;
  const states = entries.flatMap((e) => (e.letter.kind === "state" ? [e.letter] : []));
  const now = states.reduce<Partial<State>>((all, s) => ({ ...all, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) }), {});
  const credit = entries.some((e) => e.letter.kind === "credit");

  const path = now.step === "closed" ? (["received", "read", "closed"] as const) : (["received", "read", "confirmed", "fixed"] as const);
  const at = now.step ? path.indexOf(now.step as never) : 0;
  const steps = el("ol", { class: "steps" }, ...path.map((s, i) => el("li", { class: i <= at && "done", "aria-current": i === at && "step" }, words.steps[s])));

  const talk = entries.flatMap((e): Node[] => {
    if (e.by === "them" && e.letter.kind === "state") {
      const { step, score, reason } = e.letter;
      const facts = [step && words.nowStep[step], score && fill(words.nowScore, { score: scoreText(score) })].filter(Boolean).join(". ");
      return [...(facts ? [el("li", { class: "fact" }, facts)] : []), ...(reason ? [el("li", {}, el("div", { class: "said" }, reason))] : [])];
    }
    if (e.by === "them" && e.letter.kind === "message") return [el("li", {}, el("small", {}, [e.letter.from, facts.name, date(e.letter.at)].filter(Boolean).join(", ")), el("div", { class: "said" }, e.letter.text), ...attached(e.files))];
    if (e.by !== "me") return [];
    const { letter, files } = e.copy;
    const names = files.length > 0 && el("ul", { class: "files" }, ...files.map((f) => el("li", {}, el("b", {}, f.name), el("small", {}, sizeText(f.size)))));
    if (letter.kind === "credit") return [el("li", { class: "fact" }, letter.name ? fill(words.creditDone, { name: letter.name }) : words.creditDoneNo)];
    return letter.kind === "message" ? [el("li", { class: "me" }, el("small", {}, `${words.you}, ${date(e.letter.at)}`), el("div", { class: "said" }, letter.text), names)] : [];
  });

  const theirNumbers = from("them").map((e) => e.letter.n);
  // What they had read when they wrote the last time was there once.
  const gone = all && !forged && missing(theirNumbers, Math.max(...from("me").map((e) => e.letter.seen))).length > 0;
  place = { n: Math.max(...from("me").map((e) => e.letter.n)) + 1, seen: Math.max(0, ...theirNumbers) };
  const theirs = now.score ? { severity: now.score.severity, score: now.score.score ?? null } : null;
  const mine = rating(report.bad);
  const rated = (r: Rating, title: string, why: string) => el("li", {}, el("b", {}, r.score === null ? "" : number(r.score)), el("span", {}, title, !!why && el("small", {}, why)), r.severity ? severityTag(r.severity) : "");
  const side: (Node | false)[][] = [];
  if (now.next && now.step !== "fixed" && now.step !== "closed") side.push([el("h2", {}, words.nextWord), el("p", {}, ...rich(fill(words.nextBy, { date: date(now.next) })))]);
  if (mine || theirs) side.push([el("h2", {}, words.howBad), el("ul", { class: "both" }, mine ? rated(mine, words.youSaid, "") : "", theirs ? rated(theirs, words.weSay, now.score!.why) : "")]);
  if (now.publish) side.push([el("h2", {}, words.publish), el("p", {}, ...rich(now.step === "fixed" ? words.publishNow : fill(words.publishText, { date: date(now.publish) })))]);
  side.push([el("h2", {}, words.yourReport), whole(report, first.copy.files), el("button", { type: "button", class: "text-button", onclick: () => save(`${box.number}.txt`, asText(box, entries), "text/plain") }, words.saveAll)]);

  const focused = document.activeElement as HTMLElement | null;
  root.replaceChildren(
    el(
      "div",
      { class: "two" },
      el(
        "div",
        {},
        el("p", { class: "soft" }, fill(words.sentOn, { number: box.number, date: date(box.created) })),
        el("h1", {}, report.title),
        steps,
        !!box.dropped && notice(fill(words.dropped, { name: facts.name, date: date(box.dropped) })),
        (forged || gone) && notice(fill(forged ? words.forged : words.missing, { name: facts.name }), true),
        talk.length ? el("ul", { class: "talk" }, ...talk) : !box.dropped && el("p", { class: "talk soft" }, box.waiting ? words.unread : fill(words.fetched, { name: facts.name })),
        now.step === "fixed" && !credit && (thanking ??= thanks(keys, report, owner)),
        (writing ??= answer(keys, owner)),
      ),
      el("aside", { class: "panel side" }, ...side.map((s) => el("section", {}, ...s))),
    ),
  );
  if (focused && writing.contains(focused)) focused.focus({ preventScroll: true });
}

function whole(r: Report, files: Copy["files"]): HTMLElement {
  const rows: [string, string][] = [[words.form.where, r.where], [words.form.how, r.how], ...r.asked.map((a): [string, string] => [a.question, a.answer]), [words.form.files, files.map((f) => f.name).join("\n")], [words.form.name, r.name], ["CVSS", r.bad.by === "cvss" ? r.bad.vector : ""]];
  return el("details", { class: "mine" }, el("summary", {}, words.readReport), el("dl", {}, ...rows.filter(([, v]) => v).map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))));
}

/** The whole conversation, for somebody's own folder. */
function asText(box: Shown, entries: Read[]): string {
  const line = "\n\n";
  return entries
    .map((e) => {
      const l = e.letter;
      const head = `${l.at.slice(0, 16).replace("T", " ")} UTC, ${e.by === "me" ? words.you : facts.name}`;
      if (l.kind === "report") return [`${box.number}: ${l.title}`, head, l.where, l.how, ...l.asked.map((a) => `${a.question}\n${a.answer}`), l.bad.by === "cvss" ? l.bad.vector : l.bad.by === "word" ? words.severity[l.bad.severity] : ""].filter(Boolean).join(line);
      if (l.kind === "message") return [head, l.text].join("\n");
      if (l.kind === "state") return [head, [l.step && words.nowStep[l.step], l.score && fill(words.nowScore, { score: scoreText(l.score) }), l.score?.vector, l.reason].filter(Boolean).join("\n")].join("\n");
      return [head, l.name ? fill(words.creditDone, { name: l.name }) : words.creditDoneNo].join("\n");
    })
    .join(`${line}--${line}`);
}

/** Sends something, and shows it where it belongs. */
async function reply(keys: Keys, letter: Copy["letter"], files: Attached[], owner: string, button: HTMLButtonElement, status: HTMLElement): Promise<boolean> {
  button.disabled = true;
  status.textContent = `${words.sealing}…`;
  try {
    await post(await sealLetter(keys, letter, files, owner), (percent) => (status.textContent = fill(words.sending, { percent })));
    clearTimeout(timer);
    if (letter.kind === "message") writing = null;
    await refresh(keys);
    return true;
  } catch (e) {
    const reason = e instanceof NotSent ? e.reason : { why: (e as Error).message };
    status.textContent = typeof reason === "object" ? fill(words.refused, reason) : reason === "limit" ? words.limit : reason === "full" ? words.full : words.offline;
    return false;
  } finally {
    button.disabled = false;
  }
}

function answer(keys: Keys, owner: string): HTMLElement {
  const input = el("textarea", { id: "answer", class: "sk-input", rows: 3, maxlength: 90_000 });
  const status = el("p", { class: "sk-help", role: "status" });
  const list = el("ul", { class: "files" });
  const wrong = el("p", { class: "sk-error", role: "alert", hidden: true });
  const picker = el("input", { type: "file", multiple: true, class: "unseen", id: "add" });
  const drop = el("label", { class: "drop", for: "add" }, picker, el("u", {}, words.add));
  const button = el("button", { type: "submit", class: "sk-button sk-button-md sk-button-primary" }, icon("send"), words.form.send);
  const box = el("form", { class: "reply" }, el("div", { class: "field" }, el("label", { class: "sk-label", for: "answer" }, words.write), input), list, drop, wrong, el("div", { class: "end" }, button, el("span", { class: "sk-help" }, fill(words.writeHint, { name: facts.name }))), status);
  const files = new Files({ list, drop, input: picker, error: wrong, page: box });
  box.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!input.value.trim()) {
      status.textContent = words.needText;
      input.focus();
      return;
    }
    if (files.check()) await reply(keys, { ...heading(keys.box, place), kind: "message", from: "", text: input.value.trim() }, await files.read(), owner, button, status);
  });
  return box;
}

/** When it is fixed: whether to thank them, and as whom. */
function thanks(keys: Keys, report: Report, owner: string): HTMLElement {
  const name = el("input", { id: "credit-name", class: "sk-input", maxlength: 120, autocomplete: "off" });
  name.value = report.name;
  const link = el("input", { id: "credit-link", class: "sk-input", type: "url", maxlength: 300, placeholder: "https://", autocomplete: "off" });
  const status = el("p", { class: "sk-help", role: "status" });
  const say = (who: string | null, button: HTMLButtonElement) => {
    const to = link.value.trim();
    if (who !== null && (!who || (to && !/^https:\/\/\S+\.\S+$/.test(to)))) return (who ? link : name).focus();
    void reply(keys, { ...heading(keys.box, place), kind: "credit", name: who, link: who ? to : "" }, [], owner, button, status);
  };
  const yes = el("button", { type: "button", class: "sk-button sk-button-primary", onclick: () => say(name.value.trim(), yes) }, words.creditSave);
  const no = el("button", { type: "button", class: "sk-button", onclick: () => say(null, no) }, words.creditNo);
  return el("div", { class: "panel credit" }, el("h2", {}, words.creditTitle), el("p", {}, words.creditText), el("div", { class: "fields" }, el("div", { class: "field" }, el("label", { class: "sk-label", for: "credit-name" }, words.creditName), name), el("div", { class: "field" }, el("label", { class: "sk-label", for: "credit-link" }, words.creditLink, optional()), link)), el("div", { class: "actions" }, yes, no), status);
}

window.addEventListener("hashchange", () => void start());
// Somebody who comes back to the window wants to see what is new, and not in a minute.
window.addEventListener("focus", () => {
  const secret = readSecret(location.hash);
  if (secret && opened.size) {
    clearTimeout(timer);
    void refresh(keysOf(secret));
  }
});
void start();
