// The pages that anybody can open. Only the form and the private page need JavaScript.
import { readSpan, today } from "../shared/dates.ts";
import { SEVERITIES, type Severity } from "../shared/letters.ts";
import { type Page, questionOf, say, type Words } from "../shared/page.ts";
import { dayText, fill, type Locale, spanText } from "../shared/words.ts";
import type { Built } from "./built.ts";
import { contrast } from "./colours.ts";
import { data, Html, html, rich } from "./html.ts";
import { answerBy, isClosed, notices, opensOn } from "./promises.ts";
import type { Site } from "./site.ts";

/** What every page is made from. */
export interface Ctx {
  site: Site;
  words: Locale;
  language: string;
  built: Built;
  names: Record<string, string>;
  /** The owner's public key, that answers are checked against. */
  owner: string;
  now: Date;
}

const icon = (d: string, size = 20): Html => new Html(`<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
export const icons = {
  letter: icon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 7 9-7"/><circle cx="12" cy="13.6" r="2.3" fill="currentColor"/>'),
  away: icon('<rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 2.5v4M16 2.5v4"/>'),
  known: icon('<path d="M12 4 2.8 20h18.4zM12 10v4.5M12 17.4v.1"/>'),
  closed: icon('<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>'),
  news: icon('<path d="M4 9v6h3l7 4V5L7 9zM18 9.5a4 4 0 0 1 0 5"/>'),
  check: icon('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  save: icon('<path d="M12 3v12M7 11l5 5 5-5M4 20h16"/>', 18),
};

/** Wax, a little uneven, with the company's mark or first letter pressed into it. */
const edge = Array.from({ length: 40 }, (_, i) => {
  const a = (i / 40) * Math.PI * 2;
  const r = 46 + 2.6 * Math.sin(i * 1.7) + 1.8 * Math.sin(i * 3.1 + 1);
  return `${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`;
}).join("L");
const envelope = ({ site }: Ctx): Html =>
  html`<div class="envelope" aria-hidden="true"><svg viewBox="0 0 420 284"><rect y="14" width="420" height="266" rx="10" opacity=".16"/><rect width="420" height="266" rx="10" fill="var(--paper)"/><path d="M4 262 168 132M416 262 252 132" stroke="#000" stroke-opacity=".1" stroke-width="2"/><path d="M4 10Q8 5 14 5h392q6 0 10 5L228 157q-18 13-36 0Z" opacity=".12"/><path d="M2 6Q6 0 12 0h396q6 0 10 6L228 150q-18 13-36 0Z" fill="var(--flap)"/></svg><div class="seal"><svg viewBox="0 0 100 100"><path d="${new Html(`M${edge}Z`)}" fill="var(--wax)"/><circle cx="50" cy="50" r="35" opacity=".13"/><circle cx="50" cy="51.5" r="35" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="2"/></svg>${site.mark ? html`<i class="seal-mark"></i>` : html`<b>${[...site.page.name][0]}</b>`}</div></div>`;

const to = (c: Ctx, path = "") => `/${c.language}${path}`;
const text = (c: Ctx, words: Words) => say(words, c.language, c.site.page.languages[0]!);

const logo = (c: Ctx) => {
  const { page, logo } = c.site;
  const both = page.look["name beside logo"];
  return html`<a class="logo" href="${to(c)}">${logo && html`<img src="/files/${logo}?${c.site.version}" alt="${both ? "" : page.name}" height="30">`}${(both || !logo) && html`<span>${page.name}</span>`}</a>`;
};
function navigation(c: Ctx, here: string): Html {
  const others = c.site.page.languages.filter((l) => l !== c.language);
  const links = html`<a href="${to(c, "/rules")}"${here === "/rules" && html` aria-current="page"`}>${c.words.nav.rules}</a><a href="${to(c, "/rules")}#test">${c.words.nav.test}</a>${others.map((l) => html`<a href="/${l}${here}" hreflang="${l}" lang="${l}" class="language">${c.names[l] ?? l}</a>`)}`;
  return html`<nav>${logo(c)}<div class="links">${links}</div><details class="menu"><summary>${c.words.menu}</summary><div>${links}</div></details></nav>`;
}

interface Shell {
  title: string;
  here: string;
  /** What stands in the coloured part, below the menu. */
  top?: Html;
  main: Html;
  script?: "report" | "private";
  hidden?: boolean;
}
function shell(c: Ctx, { title, here, top, main, script, hidden }: Shell): Html {
  const { page, files, version } = c.site;
  const team = page.team ? fill(c.words.footer.team, { name: page.name, team: text(c, page.team) }) : page.name;
  return html`<!doctype html>
<html lang="${c.language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
${hidden && html`<meta name="robots" content="noindex">`}<link rel="icon" href="${c.site.logo ? `/files/${c.site.logo}` : "/icon.svg"}?${version}">
${!hidden && page.languages.map((l) => html`<link rel="alternate" hreflang="${l}" href="${page.address}/${l}${here}">`)}
<link rel="stylesheet" href="${c.built.css}"><link rel="stylesheet" href="/theme.css?${version}">${files.has("style.css") && html`<link rel="stylesheet" href="/files/style.css?${version}">`}
${script && html`<script type="module" src="${c.built[script]}"></script>`}</head>
<body class="page-${here.slice(1) || "front"}"><a class="skip" href="#main">${c.words.skip}</a>
<header class="top top-${page.look.top}">${navigation(c, here)}${top}</header>
<main id="main">${main}</main>
<footer class="footer"><span>${team}</span><a href="/.well-known/security.txt">security.txt</a><a href="https://flawtrail.com" rel="noreferrer">${c.words.footer.runs}</a></footer></body></html>`;
}

/** "3 working days" in the language of the page, or what else the company wrote. */
function howLong(c: Ctx, words: Words | undefined): string {
  if (!words) return "";
  const t = text(c, words);
  const span = readSpan(t);
  return span ? spanText(span, c.words, c.language) : t;
}
const tag = (c: Ctx, s: Severity) => html`<span class="severity ${s}">${c.words.severity[s]}</span>`;
const notice = (c: Ctx) => {
  const all = notices(c.site.page, c.words, c.language, c.now);
  return all.length > 0 && html`<div class="notices">${all.map((n) => html`<div class="notice ${n.kind}">${icons[n.kind]}<p>${rich(n.text)}</p></div>`)}</div>`;
};

/** Who can open it, and the key for those who would rather seal it themselves. */
function sealed(c: Ctx): Html {
  const { sealed } = c.words;
  return html`<h2>${sealed.title}</h2><p>${sealed.text}</p><hr><h2>${sealed.own}</h2><p>${rich(sealed.ownText)}</p><code>age -R key.txt -o report.age report.txt</code><a class="button second small" href="/key.txt" download="key.txt">${icons.save} ${sealed.save}</a>`;
}

function promises(c: Ctx): Html | false {
  const { promise, rules } = c.site.page;
  const w = c.words.front;
  const first = promise["first answer"];
  const rows: [string, string][] = [];
  if (first) {
    // The longest one is what everybody is promised.
    const all = typeof first === "string" ? [first] : SEVERITIES.flatMap((s) => first[s] ?? []);
    const news = promise.news && fill(w.answerNews, { every: spanText(readSpan(promise.news)!, c.words, c.language, "every") });
    rows.push([fill(w.answer, { span: howLong(c, all.at(-1)) }), [new Set(all).size > 1 ? w.answerSooner : w.answerText, news].filter(Boolean).join(" ")]);
  }
  if (rules["safe harbour"]) rows.push([w.harbour, text(c, rules["safe harbour"])]);
  for (const m of promise.more) rows.push([text(c, m.title), text(c, m.text)]);
  rows.push(promise.reward ? [w.reward, text(c, promise.reward)] : [w.noReward, w.noRewardText]);
  return html`<section class="promise"><h2>${w.promise}</h2><dl>${rows.map(([a, b]) => html`<div><dt>${a}</dt><dd>${rich(b)}</dd></div>`)}</dl></section>`;
}

function scope(c: Ctx, whole: boolean): Html | false {
  const { test } = c.site.page;
  const w = c.words;
  if (!test.length) return false;
  const answer = (yes: boolean) => html`<td class="${yes ? "yes" : "no"}">${yes ? w.front.yes : w.front.no}</td>`;
  if (!whole) return html`<section class="test"><h2>${w.front.test}</h2><table><tbody>${test.slice(0, 8).map((t) => html`<tr><th scope="row">${text(c, t.what)}</th>${answer(t.allowed)}</tr>`)}</tbody></table></section>`;
  return html`<section class="test" id="test"><h2>${w.rules.test}</h2><table class="wide"><thead><tr><th scope="col">${w.rules.what}</th><th scope="col">${w.rules.note}</th><th scope="col">${w.rules.allowed}</th></tr></thead><tbody>${test.map((t) => html`<tr><th scope="row">${text(c, t.what)}</th><td class="note">${t.note && rich(text(c, t.note))}</td>${answer(t.allowed)}</tr>`)}</tbody></table></section>`;
}

function times(c: Ctx): Html | false {
  const { promise } = c.site.page;
  const w = c.words.front;
  const first = promise["first answer"];
  const answer = (s: Severity) => (typeof first === "string" ? first : first?.[s]);
  const rows = SEVERITIES.filter((s) => promise.fixed?.[s] || (typeof first === "object" && first[s]));
  if (!rows.length) return false;
  return html`<section class="times"><h2>${w.times}</h2><table><thead><tr><th scope="col">${w.how}</th>${first && html`<th scope="col">${w.firstAnswer}</th>`}${promise.fixed && html`<th scope="col">${w.fixedWithin}</th>`}</tr></thead><tbody>${rows.map((s) => html`<tr><th scope="row">${tag(c, s)}</th>${first && html`<td>${howLong(c, answer(s))}</td>`}${promise.fixed && html`<td>${howLong(c, promise.fixed[s])}</td>`}</tr>`)}</tbody></table></section>`;
}

export function front(c: Ctx): Html {
  const { page } = c.site;
  const w = c.words.front;
  const title = page.front.title ? text(c, page.front.title) : w.title;
  const lead = page.front.text ? text(c, page.front.text) : w.text;
  return shell(c, {
    title: `${title} ${page.name}`,
    here: "",
    top: html`<div class="hero"><div><h1>${title}</h1><p class="lead">${rich(lead)}</p><div class="actions"><a class="button" href="${to(c, "/report")}">${icons.letter} ${w.write}</a><a class="button second" href="${to(c, "/rules")}">${w.readRules}</a></div></div>${envelope(c)}</div>`,
    main: html`${notice(c)}<div class="columns"><div>${promises(c)}${scope(c, false)}${times(c)}</div><aside class="sealed">${sealed(c)}</aside></div>`,
  });
}

export function rules(c: Ctx): Html {
  const { rules: r } = c.site.page;
  const w = c.words.rules;
  const list = (items: Words[], kind: string) => html`<ul class="${kind}">${items.map((i) => html`<li>${kind === "may" ? icons.check : kind === "may-not" ? html`<i aria-hidden="true"></i>` : ""}<span>${rich(text(c, i))}</span></li>`)}</ul>`;
  const others = r["telling others"];
  const wait = others ? text(c, others) : "";
  const sections: [string, string, Html | false | "" | undefined][] = [
    ["may", w.may, r.may && list(r.may, "may")],
    ["may-not", w.mayNot, r["may not"] && list(r["may not"], "may-not")],
    ["test", w.test, scope(c, true)],
    ["not-counted", w.notCounted, r["not counted"] && html`<p>${w.notCountedText}</p>${list(r["not counted"], "plain")}`],
    ["harbour", w.harbour, r["safe harbour"] && html`<p>${rich(text(c, r["safe harbour"]))}</p>`],
    ["others", w.others, others && html`<p>${rich(readSpan(wait) ? fill(w.othersText, { span: howLong(c, others) }) : wait)}</p>`],
  ];
  const has = sections.filter(([, , body]) => body);
  const pair = has.filter(([id]) => id.startsWith("may"));
  const section = ([id, title, body]: (typeof sections)[number]) => (id === "test" ? body : html`<section id="${id}"><h2>${title}</h2>${body}</section>`);
  return shell(c, {
    title: `${w.title} ${c.site.page.name}`,
    here: "/rules",
    top: html`<div class="title"><h1>${w.title}</h1><p class="lead">${w.text}</p></div>`,
    main: html`${notice(c)}<div class="with-contents">${has.length > 2 && html`<ul class="contents">${has.map(([id, title]) => html`<li><a href="#${id}">${title}</a></li>`)}</ul>`}<div class="rules">${has.length ? html`${pair.length > 1 ? html`<div class="pair">${pair.map(section)}</div>` : pair.map(section)}${has.filter((s) => !pair.includes(s)).map(section)}` : html`<p>${w.none}</p>`}${r.changed && html`<p class="changed">${fill(w.changed, { date: dayText(r.changed, c.language, c.now, true) })}</p>`}</div></div>`,
  });
}

/** What the browser's code is told. All of it is public. */
function facts(c: Ctx) {
  const { page, recipient } = c.site;
  const day = today(page["time zone"], c.now);
  return {
    name: page.name,
    address: page.address,
    language: c.language,
    recipient,
    owner: c.owner,
    email: page.contact.email ?? null,
    most: page.form["largest report"],
    ways: page.form.severity,
    answerBy: Object.fromEntries([["", answerBy(page, day)], ...SEVERITIES.map((s) => [s, answerBy(page, day, s)])]) as Record<string, string | null>,
    words: { ...c.words.browser, severity: c.words.severity, cvss: c.words.cvss, form: { remove: c.words.form.remove, optional: c.words.form.optional, where: c.words.form.where, how: c.words.form.how, files: c.words.form.files, name: c.words.form.name, send: c.words.form.send } },
  };
}
export type Facts = ReturnType<typeof facts>;

export function report(c: Ctx): Html {
  const { page } = c.site;
  const w = c.words.form;
  const title = `${w.title} ${page.name}`;
  if (isClosed(page, c.now)) return paused(c);
  const by = answerBy(page, today(page["time zone"], c.now));
  const hint = (id: string, t: string) => html`<p class="hint" id="${id}-hint">${rich(t)}</p>`;
  const choose = (name: string, options: [value: string, label: string][], chosen: string) => html`<div class="choice">${options.map(([v, l]) => html`<label><input type="radio" name="${name}" value="${v}"${v === chosen && html` checked`}><span>${l}</span></label>`)}</div>`;
  const [before, rest] = w.drop.split("[[") as [string, string];
  const [chooseFiles, after] = rest.split("]]") as [string, string];
  const cvss = page.form.severity.some((s) => s !== "words");
  const ways: [string, string][] = [["unsure", w.unsure], ...(page.form.severity.includes("words") ? [["word", w.word] as [string, string]] : []), ...(cvss ? [["cvss", w.cvss] as [string, string]] : [])];
  const asks = page.form.ask.map(questionOf);
  return shell(c, {
    title,
    here: "/report",
    script: "report",
    main: html`<div class="columns" id="write"><div><h1>${w.title}</h1><p class="lead">${w.text}</p>
<noscript><p class="notice known">${icons.known}<span>${rich(page.contact.email ? fill(w.noScript, { email: page.contact.email }) : w.noScriptNoMail)}</span></p></noscript>
<form class="form" id="form" novalidate hidden>
<label class="label" for="title">${w.oneLine}</label><input id="title" name="title" maxlength="300" required autocomplete="off" aria-describedby="title-error"><p class="error" id="title-error" hidden></p>
<label class="label" for="where">${w.where}</label><input id="where" name="where" maxlength="500" autocomplete="off" list="places"><datalist id="places">${page.test.filter((t) => t.allowed).map((t) => html`<option value="${text(c, t.what)}"></option>`)}</datalist>
<label class="label" for="how">${w.how}</label><textarea id="how" name="how" rows="7" maxlength="90000" required aria-describedby="how-error"></textarea><p class="error" id="how-error" hidden></p>
<div class="label" id="files-label">${w.files}</div><ul class="files" id="files"></ul><label class="drop" id="drop"><input type="file" id="file" multiple class="unseen" aria-labelledby="files-label"><span>${before}<u>${chooseFiles}</u>${after}</span></label><p class="error" id="files-error" role="alert" hidden></p>
${ways.length > 1 && html`<fieldset><legend class="label">${w.bad}</legend>${choose("bad", ways, "unsure")}<div id="word" class="under" hidden>${choose("severity", SEVERITIES.map((s) => [s, c.words.severity[s]]), "")}</div><div id="cvss" class="under" hidden></div></fieldset>`}
${asks.map((a, i) => (a.answers ? html`<fieldset class="ask" data-question="${text(c, a.question)}"><legend class="label">${text(c, a.question)}</legend>${a.why && hint(`ask-${i}`, text(c, a.why))}${choose(`ask-${i}`, a.answers.map((x) => [text(c, x), text(c, x)]), "")}</fieldset>` : html`<div class="ask" data-question="${text(c, a.question)}"><label class="label" for="ask-${i}">${text(c, a.question)}</label>${a.why && hint(`ask-${i}`, text(c, a.why))}<textarea id="ask-${i}" name="ask-${i}" rows="2" maxlength="5000"></textarea></div>`))}
<label class="label" for="name">${w.name} <small>${w.optional}</small></label>${hint("name", w.nameHint)}<input id="name" name="name" maxlength="120" autocomplete="off" aria-describedby="name-hint">
${page.form.email && html`<label class="label" for="email">${w.email} <small>${w.optional}</small></label>${hint("email", w.emailHint)}<input id="email" name="email" type="email" maxlength="200" autocomplete="off" aria-describedby="email-hint email-error"><p class="error" id="email-error" hidden></p>`}
<button class="button send" type="submit">${icons.letter} <span>${w.send}</span></button><p class="state" id="state" role="status"></p></form></div>
<aside class="sealed"><h2>${c.words.sealed.title}</h2><p>${fill(w.sideText, { name: page.name })}</p><hr><h2>${w.next}</h2><p>${by ? fill(w.nextDate, { date: dayText(by, c.language, c.now) }) : w.nextText}</p><hr><h2>${w.draft}</h2><p>${w.draftText}</p></aside></div>
<div id="sent" class="sent" hidden>${envelope(c)}<div id="sent-text" tabindex="-1"></div></div>${data("facts", facts(c))}`,
  });
}

function paused(c: Ctx): Html {
  const { page } = c.site;
  const w = c.words.closed;
  const n = notices(page, c.words, c.language, c.now).find((x) => x.kind === "closed")!;
  const opens = opensOn(n);
  const own = page.messages.some((m) => m.kind === "closed" && m.text);
  const { phone, email } = page.contact;
  return shell(c, {
    title: `${w.title} ${page.name}`,
    here: "/report",
    main: html`<div class="narrow"><h1>${w.title}</h1><p class="lead">${rich(own ? n.text : opens ? fill(w.until, { end: dayText(opens, c.language, c.now) }) : w.text)}</p>${(phone || email) && html`<div class="notice urgent">${icons.known}<p><strong>${w.urgent}</strong><br>${rich(phone ? fill(w.call, { phone: `[${phone}](tel:${phone.replace(/[^\d+]/g, "")})` }) : fill(w.mail, { email: `[${email}](mailto:${email})` }))}</p></div>`}</div>`,
  });
}

/** Where somebody reads the answers. What is on it is put there in their browser. */
export const privatePage = (c: Ctx): Html =>
  shell(c, { title: c.site.page.name, here: "/r", hidden: true, script: "private", main: html`<div id="private" class="private" aria-live="polite"><noscript><p class="narrow">${c.words.form.noScriptNoMail}</p></noscript></div>${data("facts", facts(c))}` });

export const missing = (c: Ctx): Html => shell(c, { title: c.words.missing.title, here: "", hidden: true, main: html`<div class="narrow"><h1>${c.words.missing.title}</h1><p class="lead">${c.words.missing.text}</p><a class="button" href="${to(c)}">${c.words.missing.home}</a></div>` });
export const empty = (words: Locale): Html => html`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${words.empty.title}</title><h1>${words.empty.title}</h1><p>${words.empty.text}</p></html>`;

/** For the tab, when the company has no logo. */
export const tabIcon = (page: Page): Html => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${page.look.colour}"/><path d="M6 10h20v13H6zM6 10l10 8 10-8" fill="none" stroke="${contrast(page.look.colour, "#ffffff") > 2.5 ? "#ffffff" : "#111111"}" stroke-width="2.4" stroke-linejoin="round"/></svg>`;

/** RFC 9116. It has to say when it runs out, and it is made again long before. */
export function securityTxt(page: Page, now: Date): string {
  const expires = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 4, 1));
  return [`Contact: ${page.address}/report`, ...(page.contact.email ? [`Contact: mailto:${page.contact.email}`] : []), ...(page.contact.phone ? [`Contact: tel:${page.contact.phone.replace(/[^\d+]/g, "")}`] : []), `Expires: ${expires.toISOString().replace(".000", "")}`, `Encryption: ${page.address}/key.txt`, `Policy: ${page.address}/rules`, `Preferred-Languages: ${page.languages.join(", ")}`, `Canonical: ${page.address}/.well-known/security.txt`, ""].join("\n");
}
