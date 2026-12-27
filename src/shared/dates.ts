// Days, as "2026-12-27". A promise in working days has to be right, also when it was made on the
// Friday before Christmas.

export type Day = string;
const MS = 86_400_000;
const at = (day: Day) => Date.parse(`${day}T00:00:00Z`);
export const plus = (day: Day, days: number): Day => new Date(at(day) + days * MS).toISOString().slice(0, 10);

/** The day it is somewhere. */
export const today = (zone: string, now = new Date()): Day => new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short" }).format(now);

const UNITS = { hour: "hours", day: "days", "working day": "workingDays", week: "weeks", month: "months" } as const;
export interface Span {
  n: number;
  unit: (typeof UNITS)[keyof typeof UNITS];
}
/** "3 working days", or null when somebody wrote something else, like "the next version". */
export function readSpan(text: string): Span | null {
  const m = /^(\d{1,3}) (hour|day|working day|week|month)s?$/.exec(text.trim().toLowerCase());
  return m && Number(m[1]) > 0 ? { n: Number(m[1]), unit: UNITS[m[2] as keyof typeof UNITS] } : null;
}

/** The last day of a promise. `off` says whether nobody works on a day, apart from weekends. */
export function lastDay(from: Day, span: Span, off: (day: Day) => boolean): Day {
  switch (span.unit) {
    case "hours":
      return plus(from, Math.ceil(span.n / 24));
    case "days":
      return plus(from, span.n);
    case "weeks":
      return plus(from, span.n * 7);
    case "months": {
      const d = new Date(at(from));
      const then = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + span.n + 1, 0));
      return new Date(Date.UTC(then.getUTCFullYear(), then.getUTCMonth(), Math.min(d.getUTCDate(), then.getUTCDate()))).toISOString().slice(0, 10);
    }
    case "workingDays": {
      let day = from;
      // Never without an end, also when somebody is away all year.
      for (let left = span.n, tried = 0; left > 0 && tried < 1000; tried++) {
        day = plus(day, 1);
        const weekday = new Date(at(day)).getUTCDay();
        if (weekday && weekday < 6 && !off(day)) left--;
      }
      return day;
    }
  }
}

/** From one day to another: once with a year, or every year without ("12-22" to "01-04"). */
export interface Period {
  from: string;
  until?: string | undefined;
}
/** The period that a day is in, as real dates. Null when it is outside. */
export function within({ from, until }: Period, day: Day): { from: Day; until: Day | null } | null {
  if (from.length > 5) return day >= from && (!until || day <= until) ? { from, until: until ?? null } : null;
  const year = Number(day.slice(0, 4));
  const end = until ?? from;
  for (const y of [year, year - 1]) {
    const p = { from: `${y}-${from}`, until: `${end < from ? y + 1 : y}-${end}` };
    if (day >= p.from && day <= p.until) return p;
  }
  return null;
}
