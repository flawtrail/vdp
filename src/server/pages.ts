// The pages that anybody can open. Only the form and the private page need JavaScript.
import { readableOn } from "@flawtrail/design";
import { readSpan, today } from "../shared/dates.ts";
import { ICONS, iconAttributes, type IconName } from "../shared/icons.ts";
import { SEVERITIES, type Severity } from "../shared/letters.ts";
import { type Page, questionOf, say, type Words } from "../shared/page.ts";
import { dayText, fill, type Locale, spanText } from "../shared/words.ts";
import type { Built } from "./built.ts";
import { data, Html, html, rich } from "./html.ts";
import { answerBy, isClosed, notices, opensOn } from "./promises.ts";
import type { Site } from "./site.ts";
import { barClass } from "./theme.ts";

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

const icon = (name: IconName, size = 16): Html => html`<svg${Object.entries(iconAttributes(size)).map(([k, v]) => html` ${k}="${v}"`)}><path d="${ICONS[name]}"/></svg>`;
const NOTICES: Record<Page["messages"][number]["kind"], [IconName, string]> = { closed: ["pause", ""], away: ["calendar", ""], known: ["warning", ""], news: ["news", " sk-notice-info"] };

const to = (c: Ctx, path = "") => `/${c.language}${path}`;
const text = (c: Ctx, words: Words) => say(words, c.language, c.site.page.languages[0]!);
const initial = (page: Page) => [...page.name][0]!.toUpperCase();

const logo = (c: Ctx) => {
  const { page, logo } = c.site;
  const both = page.look["name beside logo"];
  return html`<a class="logo" href="${to(c)}">${logo ? html`<img src="/files/${logo}?${c.site.version}" alt="${both ? "" : page.name}" height="27">` : html`<span class="logo-letter" aria-hidden="true">${initial(page)}</span>`}${(both || !logo) && html`<span>${page.name}</span>`}</a>`;
};
function bar(c: Ctx, here: string): Html {
  const others = c.site.page.languages.filter((l) => l !== c.language);
  const links = html`<a href="${to(c, "/policy")}"${here === "/policy" && html` aria-current="page"`}>${c.words.nav.policy}</a>${c.site.page.scope.length > 0 && html`<a href="${to(c, "/policy")}#scope">${c.words.nav.scope}</a>`}${others.map((l) => html`<a href="/${l}${here}" hreflang="${l}" lang="${l}">${c.names[l] ?? l}</a>`)}`;
  return html`<header class="bar ${barClass(c.site.page.look)}"><div class="wrap">${logo(c)}<nav class="links">${links}</nav><details class="menu"><summary>${c.words.menu}</summary><nav>${links}</nav></details></div></header>`;
}

interface Shell {
  title: string;
  here: string;
  main: Html;
  script?: "report" | "private";
  hidden?: boolean;
}
function shell(c: Ctx, { title, here, main, script, hidden }: Shell): Html {
  const { page, files, version } = c.site;
  const team = page.team ? fill(c.words.footer.team, { name: page.name, team: text(c, page.team) }) : page.name;
  return html`<!doctype html>
<html lang="${c.language}" data-text-size="large"${page.look.dark && html` class="sk-system"`}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
${hidden && html`<meta name="robots" content="noindex">`}<link rel="icon" href="${c.site.logo ? `/files/${c.site.logo}` : "/icon.svg"}?${version}">
${!hidden && page.languages.map((l) => html`<link rel="alternate" hreflang="${l}" href="${page.address}/${l}${here}">`)}
<link rel="stylesheet" href="${c.built.css}"><link rel="stylesheet" href="/theme.css?${version}">${files.has("style.css") && html`<link rel="stylesheet" href="/files/style.css?${version}">`}
${script && html`<script type="module" src="${c.built[script]}"></script>`}</head>
<body class="page-${here === "/r" ? "private" : here.slice(1) || "front"}"><a class="skip" href="#main">${c.words.skip}</a>
${bar(c, here)}
<main id="main" class="wrap">${main}</main>
<footer class="footer"><div class="wrap"><span>${team}</span><a href="/.well-known/security.txt">security.txt</a><a href="https://flawtrail.com" rel="noreferrer">${c.words.footer.runs}</a></div></footer></body></html>`;
}

/** "3 working days" in the language of the page, or what else the company wrote. */
function howLong(c: Ctx, words: Words | undefined): string {
  if (!words) return "";
  const t = text(c, words);
  const span = readSpan(t);
  return span ? spanText(span, c.words, c.language) : t;
}
const severity = (c: Ctx, s: Severity) => html`<span class="sk-severity sk-severity-${s}">${c.words.severity[s]}</span>`;
const messages = (c: Ctx) => {
  const all = notices(c.site.page, c.words, c.language, c.now);
  return all.length > 0 && html`<div class="messages">${all.map((n) => html`<div class="sk-notice sk-notice-md${NOTICES[n.kind][1]}">${icon(NOTICES[n.kind][0], 18)}<p>${rich(n.text)}</p></div>`)}</div>`;
};

/** Who can read it, and the key for those who would rather encrypt it themselves. */
function encryption(c: Ctx): Html {
  const w = c.words.encryption;
  return html`<aside class="encryption"><h2>${w.title}</h2><p>${fill(w.text, { name: c.site.page.name })}</p><p>${rich(w.own)}</p><pre class="sk-code-sample">age -R key.txt -o report.age report.txt</pre><a class="sk-button" href="/key.txt" download="key.txt">${icon("download")} ${w.save}</a></aside>`;
}

function expect(c: Ctx): Html {
  const { response, policy, reward, commitments } = c.site.page;
  const { first } = response;
  const w = c.words.front;
  const rows: [string, string][] = [];
  if (first) {
    // The longest one is what everybody is promised.
    const all = typeof first === "string" ? [first] : SEVERITIES.flatMap((s) => first[s] ?? []);
    const updates = response.updates && fill(w.updates, { every: spanText(readSpan(response.updates)!, c.words, c.language, "every") });
    rows.push([fill(w.first, { span: howLong(c, all.at(-1)) }), [new Set(all).size > 1 ? w.firstSooner : w.firstText, updates].filter(Boolean).join(" ")]);
  }
  if (policy["safe harbour"]) rows.push([w.harbour, text(c, policy["safe harbour"])]);
  for (const m of commitments) rows.push([text(c, m.title), text(c, m.text)]);
  rows.push(reward ? [w.reward, text(c, reward)] : [w.noReward, w.noRewardText]);
  return html`<section class="expect"><h2>${w.expect}</h2><dl>${rows.map(([a, b]) => html`<div><dt>${a}</dt><dd>${rich(b)}</dd></div>`)}</dl></section>`;
}

const SHORT = 6;
/** What may be tested. The front page has the first few. */
function scope(c: Ctx, whole: boolean): Html | false {
  const { scope } = c.site.page;
  const w = c.words.scope;
  if (!scope.length) return false;
  const shown = whole || scope.length <= SHORT + 1 ? scope : scope.slice(0, SHORT);
  return html`<section class="scope" id="scope"><h2>${w.title}</h2><div class="panel"><table><thead class="unseen"><tr><th scope="col">${w.asset}</th><th scope="col">${w.note}</th><th scope="col">${w.status}</th></tr></thead><tbody>${shown.map((t) => html`<tr><th scope="row">${text(c, t.asset)}</th><td class="note">${t.note && rich(text(c, t.note))}</td><td><span class="sk-badge sk-badge-${t["in scope"] ? "success" : "danger"}">${t["in scope"] ? w.in : w.out}</span></td></tr>`)}</tbody></table>${shown.length < scope.length && html`<a class="more" href="${to(c, "/policy")}#scope">${fill(w.all, { n: scope.length })}</a>`}</div></section>`;
}

function times(c: Ctx): Html | false {
  const { first, fixed } = c.site.page.response;
  const w = c.words.times;
  const answer = (s: Severity) => (typeof first === "string" ? first : first?.[s]);
  const rows = SEVERITIES.filter((s) => fixed?.[s] || (typeof first === "object" && first[s]));
  if (!rows.length) return false;
  return html`<section class="times panel"><h2>${w.title}</h2><table><thead><tr><th scope="col">${w.severity}</th>${first && html`<th scope="col">${w.first}</th>`}${fixed && html`<th scope="col">${w.fixed}</th>`}</tr></thead><tbody>${rows.map((s) => html`<tr><th scope="row">${severity(c, s)}</th>${first && html`<td>${howLong(c, answer(s))}</td>`}${fixed && html`<td class="fixed">${howLong(c, fixed[s])}</td>`}</tr>`)}</tbody></table></section>`;
}

export function front(c: Ctx): Html {
  const { page } = c.site;
  const w = c.words.front;
  const title = page.front.title ? text(c, page.front.title) : w.title;
  const lead = page.front.text ? text(c, page.front.text) : w.text;
  return shell(c, {
    title: `${title} ${page.name}`,
    here: "",
    main: html`${messages(c)}<div class="hero"><div><h1>${title}</h1><p class="lead">${rich(lead)}</p><div class="actions"><a class="sk-button sk-button-md sk-button-primary" href="${to(c, "/report")}">${icon("pencil")} ${w.write}</a><a class="sk-button sk-button-md" href="${to(c, "/policy")}">${w.readPolicy}</a></div></div>${times(c)}</div>${scope(c, false)}<div class="two">${expect(c)}${encryption(c)}</div>`,
  });
}

export function policy(c: Ctx): Html {
  const { policy: p } = c.site.page;
  const w = c.words.policy;
  const list = (items: Words[], sign?: "check" | "close") => html`<ul${sign ? html` class="signs signs-${sign}"` : ""}>${items.map((i) => html`<li>${sign && icon(sign)}<span>${rich(text(c, i))}</span></li>`)}</ul>`;
  const wait = p.disclosure ? text(c, p.disclosure) : "";
  const sections: [string, string, Html | false | "" | undefined][] = [
    ["allowed", w.allowed, p.allowed && list(p.allowed, "check")],
    ["not-allowed", w.notAllowed, p["not allowed"] && list(p["not allowed"], "close")],
    ["scope", c.words.scope.title, scope(c, true)],
    ["not-accepted", w.notAccepted, p["not accepted"] && html`<p>${w.notAcceptedText}</p>${list(p["not accepted"])}`],
    ["safe-harbour", w.harbour, p["safe harbour"] && html`<p>${rich(text(c, p["safe harbour"]))}</p>`],
    ["disclosure", w.disclosure, wait && html`<p>${rich(readSpan(wait) ? fill(w.disclosureText, { span: howLong(c, p.disclosure) }) : wait)}</p>`],
  ];
  const has = sections.filter(([, , body]) => body);
  const pair = has.filter(([id]) => id.endsWith("allowed"));
  const section = ([id, title, body]: (typeof sections)[number]) => (id === "scope" ? body : html`<section id="${id}"><h2>${title}</h2>${body}</section>`);
  return shell(c, {
    title: `${w.title} ${c.site.page.name}`,
    here: "/policy",
    main: html`${messages(c)}<div class="title"><h1>${w.title}</h1><p class="lead">${w.text}</p></div><div class="policy">${has.length > 2 && html`<nav class="contents" aria-label="${w.title}">${has.map(([id, title]) => html`<a href="#${id}">${title}</a>`)}</nav>`}<div>${has.length ? html`${pair.length > 1 ? html`<div class="pair">${pair.map(section)}</div>` : pair.map(section)}${has.filter((s) => !pair.includes(s)).map(section)}` : html`<p>${w.none}</p>`}${p.updated && html`<p class="updated">${fill(w.updated, { date: dayText(p.updated, c.language, c.now, true) })}</p>`}</div></div>`,
  });
}

/** What the browser's code is told. All of it is public. */
function facts(c: Ctx) {
  const { page, recipient } = c.site;
  const day = today(page["time zone"], c.now);
  const { form } = c.words;
  return {
    name: page.name,
    address: page.address,
    language: c.language,
    recipient,
    owner: c.owner,
    email: page.contact.email ?? null,
    most: page.form["max size"],
    ways: page.form.severity,
    answerBy: Object.fromEntries([["", answerBy(page, day)], ...SEVERITIES.map((s) => [s, answerBy(page, day, s)])]) as Record<string, string | null>,
    words: { ...c.words.browser, severity: c.words.severity, cvss: c.words.cvss, form: { remove: form.remove, optional: form.optional, where: form.where, how: form.how, files: form.files, name: form.name, send: form.send } },
  };
}
export type Facts = ReturnType<typeof facts>;

export function report(c: Ctx): Html {
  const { page } = c.site;
  const w = c.words.form;
  if (isClosed(page, c.now)) return closed(c);
  const by = answerBy(page, today(page["time zone"], c.now));
  const optional = html` <small>${w.optional}</small>`;
  const help = (id: string, t: string) => html`<p class="sk-help" id="${id}-help">${rich(t)}</p>`;
  const wrong = (id: string) => html`<p class="sk-error" id="${id}-error" hidden></p>`;
  const choose = (name: string, options: [value: string, label: string][], chosen: string) => html`<div class="sk-segmented">${options.map(([v, l]) => html`<label class="sk-segmented-item"><input type="radio" name="${name}" value="${v}"${v === chosen && html` checked`}>${l}</label>`)}</div>`;
  const [before, rest] = w.drop.split("[[") as [string, string];
  const [chooseFiles, after] = rest.split("]]") as [string, string];
  const cvss = page.form.severity.some((s) => s !== "level");
  const ways: [string, string][] = [["unsure", w.unsure], ...(page.form.severity.includes("level") ? [["word", w.level] as [string, string]] : []), ...(cvss ? [["cvss", w.cvss] as [string, string]] : [])];
  const asks = page.form.questions.map(questionOf);
  return shell(c, {
    title: `${w.title} ${page.name}`,
    here: "/report",
    script: "report",
    main: html`<div class="two write" id="write"><div><h1>${w.title}</h1><p class="lead">${w.text}</p>
<noscript><div class="sk-notice sk-notice-md">${icon("warning", 18)}<p>${rich(page.contact.email ? fill(w.noScript, { email: page.contact.email }) : w.noScriptNoMail)}</p></div></noscript>
<form class="form" id="form" novalidate hidden>
<div class="field"><label class="sk-label" for="title">${w.oneLine}</label><input class="sk-input" id="title" name="title" maxlength="300" required autocomplete="off" aria-describedby="title-error">${wrong("title")}</div>
<div class="field"><label class="sk-label" for="where">${w.where}${optional}</label><input class="sk-input" id="where" name="where" maxlength="500" autocomplete="off" list="places" aria-describedby="where-help"><datalist id="places">${page.scope.filter((t) => t["in scope"]).map((t) => html`<option value="${text(c, t.asset)}"></option>`)}</datalist>${help("where", w.whereHelp)}</div>
<div class="field"><label class="sk-label" for="how">${w.how}</label><textarea class="sk-input" id="how" name="how" rows="7" maxlength="90000" required aria-describedby="how-help how-error"></textarea>${help("how", w.howHelp)}${wrong("how")}</div>
<div class="field"><div class="sk-label" id="files-label">${w.files}${optional}</div><ul class="files" id="files"></ul><label class="drop" id="drop"><input type="file" id="file" multiple class="unseen" aria-labelledby="files-label"><span>${before}<u>${chooseFiles}</u>${after}</span></label><p class="sk-error" id="files-error" role="alert" hidden></p></div>
${ways.length > 1 && html`<fieldset class="field"><legend class="sk-label">${w.severity}</legend>${choose("bad", ways, "unsure")}<div id="word" hidden>${choose("severity", SEVERITIES.map((s) => [s, c.words.severity[s]]), "")}</div><div id="cvss" hidden></div></fieldset>`}
${asks.map((a, i) => {
  const id = `ask-${i}`;
  const question = text(c, a.question);
  return a.options ? html`<fieldset class="field ask" data-question="${question}"><legend class="sk-label">${question}</legend>${choose(id, a.options.map((x) => [text(c, x), text(c, x)]), "")}${a.help && help(id, text(c, a.help))}</fieldset>` : html`<div class="field ask" data-question="${question}"><label class="sk-label" for="${id}">${question}</label><textarea class="sk-input" id="${id}" name="${id}" rows="2" maxlength="5000"></textarea>${a.help && help(id, text(c, a.help))}</div>`;
})}
<div class="field"><label class="sk-label" for="name">${w.name}${optional}</label><input class="sk-input" id="name" name="name" maxlength="120" autocomplete="off" aria-describedby="name-help">${help("name", w.nameHelp)}</div>
${page.form.email && html`<div class="field"><label class="sk-label" for="email">${w.email}${optional}</label><input class="sk-input" id="email" name="email" type="email" maxlength="200" autocomplete="off" aria-describedby="email-help email-error">${help("email", w.emailHelp)}${wrong("email")}</div>`}
<div class="end"><button class="sk-button sk-button-md sk-button-primary send" type="submit">${icon("send")} <span>${w.send}</span></button><p class="sk-help" id="state" role="status"></p></div></form></div>
<aside class="panel side"><section><h2>${c.words.encryption.title}</h2><p>${fill(w.sideText, { name: page.name })}</p></section><section><h2>${w.next}</h2><p>${by ? fill(w.nextDate, { date: dayText(by, c.language, c.now) }) : w.nextText}</p></section><section><h2>${w.draft}</h2><p>${w.draftText}</p></section></aside></div>
<div id="sent" class="narrow sent" tabindex="-1" hidden></div>${data("facts", facts(c))}`,
  });
}

function closed(c: Ctx): Html {
  const { page } = c.site;
  const w = c.words.closed;
  const n = notices(page, c.words, c.language, c.now).find((x) => x.kind === "closed")!;
  const opens = opensOn(n);
  const own = page.messages.some((m) => m.kind === "closed" && m.text);
  const { phone, email } = page.contact;
  return shell(c, {
    title: `${w.title} ${page.name}`,
    here: "/report",
    main: html`<div class="narrow"><h1>${w.title}</h1><p class="lead">${rich(own ? n.text : opens ? fill(w.until, { end: dayText(opens, c.language, c.now) }) : w.text)}</p>${(phone || email) && html`<div class="sk-notice sk-notice-md sk-notice-danger">${icon("warning", 18)}<p><strong>${w.urgent}</strong> ${rich(phone ? fill(w.call, { phone: `[${phone}](tel:${phone.replace(/[^\d+]/g, "")})` }) : fill(w.mail, { email: `[${email}](mailto:${email})` }))}</p></div>`}</div>`,
  });
}

/** Where somebody reads the answers. What is on it is put there in their browser. */
export const privatePage = (c: Ctx): Html =>
  shell(c, { title: c.site.page.name, here: "/r", hidden: true, script: "private", main: html`<div id="private" class="private" aria-live="polite"><noscript><p class="narrow">${c.words.form.noScriptNoMail}</p></noscript></div>${data("facts", facts(c))}` });

export const missing = (c: Ctx): Html => shell(c, { title: c.words.missing.title, here: "", hidden: true, main: html`<div class="narrow"><h1>${c.words.missing.title}</h1><p class="lead">${c.words.missing.text}</p><div class="actions"><a class="sk-button sk-button-md sk-button-primary" href="${to(c)}">${c.words.missing.home}</a></div></div>` });
export const empty = (words: Locale): Html => html`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${words.empty.title}</title><h1>${words.empty.title}</h1><p>${words.empty.text}</p></html>`;

/** For the tab, when the company has no logo: its first letter on its colour. */
export const tabIcon = (page: Page): Html => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${page.look.colour}"/><text x="16" y="22.5" text-anchor="middle" font-family="system-ui,sans-serif" font-size="19" font-weight="700" fill="${readableOn("#ffffff", page.look.colour)}">${initial(page)}</text></svg>`;

/** RFC 9116. It has to say when it runs out, and it is made again long before. */
export function securityTxt(page: Page, now: Date): string {
  const expires = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 4, 1));
  return [`Contact: ${page.address}/report`, ...(page.contact.email ? [`Contact: mailto:${page.contact.email}`] : []), ...(page.contact.phone ? [`Contact: tel:${page.contact.phone.replace(/[^\d+]/g, "")}`] : []), `Expires: ${expires.toISOString().replace(".000", "")}`, `Encryption: ${page.address}/key.txt`, `Policy: ${page.address}/policy`, `Preferred-Languages: ${page.languages.join(", ")}`, `Canonical: ${page.address}/.well-known/security.txt`, ""].join("\n");
}
