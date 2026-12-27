// What the page says about time: who is away, and by when somebody answers.
import { type Day, lastDay, plus, readSpan, today, within } from "../shared/dates.ts";
import type { Severity } from "../shared/letters.ts";
import { type Page, periodOf, say } from "../shared/page.ts";
import { dayText, fill, type Locale } from "../shared/words.ts";

type Message = Page["messages"][number];
export interface Notice {
  kind: Message["kind"];
  text: string;
  until: Day | null;
}

/** The last day that somebody has to answer by, or null when nothing is promised. */
export function answerBy(page: Page, from: Day, severity?: Severity): Day | null {
  const promised = page.promise["first answer"];
  const text = typeof promised === "string" ? promised : severity ? promised?.[severity] : Object.values(promised ?? {}).at(-1);
  const span = text ? readSpan(text) : null;
  if (!span) return null;
  const away = page.messages.filter((m) => m.kind === "away").map((m) => periodOf(m)!);
  const free = (day: Day) => page["days off"].some((d) => within({ from: d }, day) && (d.length === 5 || d === day)) || away.some((p) => within(p, day));
  return lastDay(from, span, free);
}

/** What stands at the top today, the most important first. */
export function notices(page: Page, words: Locale, language: string, now = new Date()): Notice[] {
  const day = today(page["time zone"], now);
  const order: Message["kind"][] = ["closed", "away", "known", "news"];
  return page.messages
    .flatMap((m) => {
      const p = periodOf(m);
      const during = p ? within(p, day) : { from: day, until: null };
      if (!during) return [];
      const end = during.until;
      // "Until 4 January" is the last day away. Somebody is back the day after.
      const answer = answerBy(page, day);
      const usual = m.kind === "closed" ? words.message.closed : answer ? words.message.awayAnswer : words.message.away;
      const text = m.text ? say(m.text, language, page.languages[0]!) : usual;
      return [{ kind: m.kind, until: end, text: fill(text, { ...(end ? { end: dayText(end, language, now) } : {}), ...(answer ? { "next answer": dayText(answer, language, now) } : {}) }) }];
    })
    .toSorted((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
/** Whether the page takes no new reports today. */
export function isClosed(page: Page, now: Date): boolean {
  const day = today(page["time zone"], now);
  return page.messages.some((m) => {
    const p = periodOf(m);
    return m.kind === "closed" && (!p || !!within(p, day));
  });
}
/** The first day that it is open again. */
export const opensOn = (n: Notice): Day | null => (n.until ? plus(n.until, 1) : null);
