// The page where somebody reads the answers. The key is in the address, after the #, and stays in
// the browser: the server gives out envelopes, and they are opened here.
import { readVector, scoreOf, severityOf } from "../shared/cvss.ts";
import { type Attached, type Copy, handOf, heading, type Message, readAnswer, readCopy, type Severity, type State } from "../shared/letters.ts";
import { type Keys, keysOf, readSecret } from "../shared/secret.ts";
import { dayText } from "../shared/words.ts";
import { $, el, facts, fill, icon, rich, save, sizeText, words } from "./dom.ts";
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
type Entry = { at: string } & ({ by: "me"; copy: Copy } | { by: "them"; letter: Message | State; files: Attached[] } | { by: "nobody" });

/** What has been opened already doesn't have to be opened again. */
const opened = new Map<string, Entry>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** What somebody is writing. It stays when something new comes in the meantime. */
let writing: HTMLElement | null = null;
let thanking: HTMLElement | null = null;

async function start(): Promise<void> {
  clearTimeout(timer);
  opened.clear();
  writing = thanking = null;
  const secret = readSecret(location.hash);
  if (!secret) return lost(location.hash.length > 1 ? words.lostHalf : "");
  root.replaceChildren(el("p", { class: "narrow soft" }, `${words.opening}…`));
  await refresh(keysOf(secret));
}

async function refresh(keys: Keys): Promise<void> {
  const ask = (path = "") => fetch(`/api/boxes/${keys.box}${path}`, { headers: { door: keys.door }, cache: "no-store" });
  const answer = await ask().catch(() => null);
  if (answer?.status === 404) return lost(words.lostGone);
  if (!answer?.ok) {
    if (!opened.size) root.replaceChildren(el("div", { class: "narrow" }, el("h1", {}, words.readTitle), el("p", { class: "lead" }, words.offlineRead), el("button", { class: "button", type: "button", onclick: () => void start() }, words.lostTry)));
    return;
  }
  const box = (await answer.json()) as Shown;
  const fresh = box.envelopes.filter((e) => !opened.has(e.id));
  // Which key the company had when somebody first wrote is in their own first copy.
  const hand = handOf(keys.hand);
  const load = async (id: string) => new Uint8Array(await (await ask(`/${id}`)).arrayBuffer());
  for (const e of fresh.filter((x) => x.mine)) {
    try {
      opened.set(e.id, { at: e.at, by: "me", copy: await readCopy(await load(e.id), keys.box, keys.identity, hand) });
    } catch {
      opened.set(e.id, { at: e.at, by: "nobody" });
    }
  }
  const owner = [...opened.values()].find((x) => x.by === "me")?.copy.owner ?? facts.owner;
  await Promise.all(
    fresh.filter((x) => !x.mine).map(async (e) => {
      try {
        const { letter, files } = await readAnswer(await load(e.id), keys.box, keys.identity, owner);
        opened.set(e.id, { at: e.at, by: "them", letter, files });
      } catch {
        opened.set(e.id, { at: e.at, by: "nobody" });
      }
    }),
  );
  if (fresh.length || !root.querySelector("h1")) draw(keys, box, owner);
  timer = setTimeout(() => void refresh(keys), 60_000);
}

function lost(why: string): void {
  const input = el("textarea", { rows: 3, "aria-label": words.lostPaste, spellcheck: "false", autocomplete: "off" });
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
  root.replaceChildren(el("div", { class: "narrow" }, el("h1", {}, words.lostTitle), note, el("label", { class: "label" }, words.lostPaste), input, el("button", { type: "button", class: "button", onclick: again }, words.lostTry), el("p", { class: "state" }, words.lostEnd)));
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
  const links = files.map((f) => el("li", {}, el("button", { type: "button", class: "plain-button name", "aria-label": fill(words.downloadFile, { name: f.name, size: sizeText(f.data.length) }), onclick: () => save(f.name, f.data, "application/octet-stream") }, f.name), el("small", {}, sizeText(f.data.length))));
  return [...pictures, ...(links.length ? [el("ul", { class: "files" }, ...links)] : [])];
}

function draw(keys: Keys, box: Shown, owner: string): void {
  // The server says when something came. A letter that it shows twice is still one letter.
  const seen = new Set<string>();
  const entries = [...opened.values()].toSorted((a, b) => a.at.localeCompare(b.at)).filter((e) => {
    if (e.by === "nobody") return true;
    const { id } = e.by === "me" ? e.copy.letter : e.letter;
    return !seen.has(id) && seen.add(id);
  });
  const first = entries.find((e) => e.by === "me" && e.copy.letter.kind === "report");
  if (first?.by !== "me") return lost(words.lostGone);
  const report = first.copy.letter as Report;
  const states = entries.flatMap((e) => (e.by === "them" && e.letter.kind === "state" ? [e.letter] : [])).toSorted((a, b) => a.at.localeCompare(b.at));
  const now = states.reduce<Partial<State>>((all, s) => ({ ...all, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) }), {});
  const credit = entries.flatMap((e) => (e.by === "me" && e.copy.letter.kind === "credit" ? [e.copy.letter] : [])).at(-1);

  const path = now.step === "closed" ? (["received", "read", "closed"] as const) : (["received", "read", "confirmed", "fixed"] as const);
  const at = now.step ? path.indexOf(now.step as never) : 0;
  const steps = el("ol", { class: "steps" }, ...path.map((s, i) => el("li", { class: i <= at && "done", "aria-current": i === at && "step" }, words.steps[s])));

  const talk = entries.flatMap((e): Node[] => {
    if (e.by === "nobody") return [el("li", { class: "notice urgent" }, fill(words.forged, { name: facts.name }))];
    if (e.by === "them" && e.letter.kind === "state") {
      const { step, score, reason } = e.letter;
      const facts = [step && words.nowStep[step], score && fill(words.nowScore, { score: scoreText(score) })].filter(Boolean).join(". ");
      return [...(facts ? [el("li", { class: "fact" }, facts)] : []), ...(reason ? [el("li", {}, el("div", { class: "said" }, reason))] : [])];
    }
    if (e.by === "them" && e.letter.kind === "message") return [el("li", {}, el("small", {}, [e.letter.from, facts.name, date(e.at)].filter(Boolean).join(", ")), el("div", { class: "said" }, e.letter.text), ...attached(e.files))];
    if (e.by !== "me") return [];
    const { letter, files } = e.copy;
    const names = files.length > 0 && el("ul", { class: "files" }, ...files.map((f) => el("li", {}, el("b", {}, f.name), el("small", {}, sizeText(f.size)))));
    if (letter.kind === "credit") return [el("li", { class: "fact" }, letter.name ? fill(words.creditDone, { name: letter.name }) : words.creditDoneNo)];
    return letter.kind === "message" ? [el("li", { class: "me" }, el("small", {}, `${words.you}, ${date(e.at)}`), el("div", { class: "said" }, letter.text), names)] : [];
  });

  const theirs = now.score ? { severity: now.score.severity, score: now.score.score ?? null } : null;
  const mine = rating(report.bad);
  const rated = (r: Rating, title: string, why: string) => el("li", {}, el("b", {}, r.score === null ? "" : number(r.score)), el("span", {}, title, !!why && el("small", {}, why)), r.severity ? severityTag(r.severity) : "");
  const side: (Node | false)[][] = [];
  if (now.next && now.step !== "fixed" && now.step !== "closed") side.push([el("h2", {}, words.nextWord), el("p", {}, ...rich(fill(words.nextBy, { date: date(now.next) })))]);
  if (mine || theirs) side.push([el("h2", {}, words.howBad), el("ul", { class: "both" }, mine ? rated(mine, words.youSaid, "") : "", theirs ? rated(theirs, words.weSay, now.score!.why) : "")]);
  if (now.publish) side.push([el("h2", {}, words.publish), el("p", {}, ...rich(now.step === "fixed" ? words.publishNow : fill(words.publishText, { date: date(now.publish) })))]);
  side.push([el("h2", {}, words.yourReport), whole(report, first.copy.files), el("button", { type: "button", class: "plain-button", onclick: () => save(`${box.number}.txt`, asText(box, entries), "text/plain") }, words.saveAll)]);

  const focused = document.activeElement as HTMLElement | null;
  root.replaceChildren(
    el(
      "div",
      { class: "columns" },
      el(
        "div",
        {},
        el("p", { class: "soft" }, fill(words.sentOn, { number: box.number, date: date(box.created) })),
        el("h1", {}, report.title),
        steps,
        !!box.dropped && el("p", { class: "notice known" }, fill(words.dropped, { name: facts.name, date: date(box.dropped) })),
        talk.length ? el("ul", { class: "talk" }, ...talk) : !box.dropped && el("p", { class: "soft" }, words.unread),
        now.step === "fixed" && !credit && (thanking ??= thanks(keys, report, owner)),
        (writing ??= answer(keys, owner)),
      ),
      el("aside", {}, ...side.flatMap((s, i) => [...(i ? [el("hr")] : []), ...s.filter((x): x is Node => !!x)])),
    ),
  );
  if (focused && writing.contains(focused)) focused.focus({ preventScroll: true });
}

function whole(r: Report, files: Copy["files"]): HTMLElement {
  const rows: [string, string][] = [[words.form.where, r.where], [words.form.how, r.how], ...r.asked.map((a): [string, string] => [a.question, a.answer]), [words.form.files, files.map((f) => f.name).join("\n")], [words.form.name, r.name], ["CVSS", r.bad.by === "cvss" ? r.bad.vector : ""]];
  return el("details", { class: "mine" }, el("summary", {}, words.readReport), el("dl", {}, ...rows.filter(([, v]) => v).map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))));
}

/** The whole conversation, for somebody's own folder. */
function asText(box: Shown, entries: Entry[]): string {
  const line = "\n\n";
  return entries
    .map((e) => {
      if (e.by === "nobody") return "";
      const head = `${e.at.slice(0, 16).replace("T", " ")} UTC, ${e.by === "me" ? words.you : facts.name}`;
      const l = e.by === "me" ? e.copy.letter : e.letter;
      if (l.kind === "report") return [`${box.number}: ${l.title}`, head, l.where, l.how, ...l.asked.map((a) => `${a.question}\n${a.answer}`), l.bad.by === "cvss" ? l.bad.vector : l.bad.by === "word" ? words.severity[l.bad.severity] : ""].filter(Boolean).join(line);
      if (l.kind === "message") return [head, l.text].join("\n");
      if (l.kind === "state") return [head, [l.step && words.nowStep[l.step], l.score && fill(words.nowScore, { score: scoreText(l.score) }), l.score?.vector, l.reason].filter(Boolean).join("\n")].join("\n");
      return [head, l.name ? fill(words.creditDone, { name: l.name }) : words.creditDoneNo].join("\n");
    })
    .filter(Boolean)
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
  const input = el("textarea", { id: "answer", rows: 3, maxlength: 90_000 });
  const status = el("p", { class: "state", role: "status" });
  const list = el("ul", { class: "files" });
  const wrong = el("p", { class: "error", role: "alert", hidden: true });
  const picker = el("input", { type: "file", multiple: true, class: "unseen", id: "add" });
  const drop = el("label", { class: "drop", for: "add" }, picker, el("u", {}, words.add));
  const button = el("button", { type: "submit", class: "button" }, icon("letter"), words.form.send);
  const box = el("form", { class: "write" }, el("label", { class: "label", for: "answer" }, words.write), input, el("p", { class: "label" }), list, drop, wrong, el("div", { class: "under-write" }, button, el("span", {}, fill(words.writeHint, { name: facts.name }))), status);
  const files = new Files({ list, drop, input: picker, error: wrong, page: box });
  box.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!input.value.trim()) {
      status.textContent = words.needText;
      input.focus();
      return;
    }
    if (files.check()) await reply(keys, { ...heading(keys.box), kind: "message", from: "", text: input.value.trim() }, await files.read(), owner, button, status);
  });
  return box;
}

/** When it is fixed: whether to thank them, and as whom. */
function thanks(keys: Keys, report: Report, owner: string): HTMLElement {
  const name = el("input", { id: "credit-name", maxlength: 120, autocomplete: "off" });
  name.value = report.name;
  const link = el("input", { id: "credit-link", type: "url", maxlength: 300, placeholder: "https://", autocomplete: "off" });
  const status = el("p", { class: "state", role: "status" });
  const say = (who: string | null, button: HTMLButtonElement) => {
    const to = link.value.trim();
    if (who !== null && (!who || (to && !/^https:\/\/\S+\.\S+$/.test(to)))) return (who ? link : name).focus();
    void reply(keys, { ...heading(keys.box), kind: "credit", name: who, link: who ? to : "" }, [], owner, button, status);
  };
  const yes = el("button", { type: "button", class: "button small", onclick: () => say(name.value.trim(), yes) }, words.creditSave);
  const no = el("button", { type: "button", class: "button second small", onclick: () => say(null, no) }, words.creditNo);
  return el("div", { class: "box" }, el("h2", {}, words.creditTitle), el("p", {}, words.creditText), el("label", { class: "label", for: "credit-name" }, words.creditName), name, el("label", { class: "label", for: "credit-link" }, words.creditLink, el("small", {}, words.form.optional)), link, el("div", { class: "actions" }, yes, no), status);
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
