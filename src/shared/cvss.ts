// CVSS 3.1 and 4.0, base values only: what somebody outside the company can know. Written after
// FIRST's specifications (https://www.first.org/cvss), and compared in the tests with a full
// library on every vector there is.
import type { Severity } from "./letters.ts";

export type Version = "3.1" | "4.0";
/** The values of each metric, in the order that a vector has them. */
export const METRICS = {
  "3.1": { AV: "NALP", AC: "LH", PR: "NLH", UI: "NR", S: "UC", C: "HLN", I: "HLN", A: "HLN" },
  "4.0": { AV: "NALP", AC: "LH", AT: "NP", PR: "NLH", UI: "NPA", VC: "HLN", VI: "HLN", VA: "HLN", SC: "HLN", SI: "HLN", SA: "HLN" },
} as const satisfies Record<Version, Record<string, string>>;
export const LABELS: Record<string, string> = { AV: "Attack Vector", AC: "Attack Complexity", AT: "Attack Requirements", PR: "Privileges Required", UI: "User Interaction", S: "Scope", C: "Confidentiality", I: "Integrity", A: "Availability", VC: "Confidentiality", VI: "Integrity", VA: "Availability", SC: "Confidentiality", SI: "Integrity", SA: "Availability" };
export type Values = Record<string, string>;

export const left = (version: Version, values: Values): number => Object.keys(METRICS[version]).filter((k) => !values[k]).length;
export const toVector = (version: Version, values: Values): string => [`CVSS:${version}`, ...Object.keys(METRICS[version]).map((k) => `${k}:${values[k]}`)].join("/");

/** The values in a vector. Null unless it has all of the base ones, and nothing else. */
export function readVector(text: string): { version: Version; values: Values } | null {
  const [head, ...rest] = text.trim().toUpperCase().split("/");
  const version = head === "CVSS:4.0" ? "4.0" : head === "CVSS:3.1" ? "3.1" : null;
  if (!version) return null;
  const metrics: Record<string, string> = METRICS[version];
  const values: Values = {};
  for (const part of rest) {
    const [k = "", v = "", more] = part.split(":");
    if (more !== undefined || !Object.hasOwn(metrics, k) || values[k] || v.length !== 1 || !metrics[k]!.includes(v)) return null;
    values[k] = v;
  }
  return left(version, values) ? null : { version, values };
}

export function severityOf(score: number): Severity | null {
  return score >= 9 ? "critical" : score >= 7 ? "high" : score >= 4 ? "medium" : score > 0 ? "low" : null;
}
export const scoreOf = (version: Version, v: Values): number => (version === "4.0" ? score4(v) : score31(v));

function score31(v: Values): number {
  const changed = v.S === "C";
  const cia = (k: string) => ({ H: 0.56, L: 0.22, N: 0 })[v[k]!]!;
  const base = 1 - (1 - cia("C")) * (1 - cia("I")) * (1 - cia("A"));
  const impact = changed ? 7.52 * (base - 0.029) - 3.25 * (base - 0.02) ** 15 : 6.42 * base;
  if (impact <= 0) return 0;
  const pr = { N: 0.85, L: changed ? 0.68 : 0.62, H: changed ? 0.5 : 0.27 }[v.PR!]!;
  const reach = 8.22 * { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[v.AV!]! * { L: 0.77, H: 0.44 }[v.AC!]! * pr * { N: 0.85, R: 0.62 }[v.UI!]!;
  // Rounds up to one decimal, in the way of the specification, which knows how computers count.
  const n = Math.round(Math.min((changed ? 1.08 : 1) * (impact + reach), 10) * 100_000);
  return n % 10_000 === 0 ? n / 100_000 : (Math.floor(n / 10_000) + 1) / 10;
}

// In 4.0 each vector belongs to a group with a score of its own. Then it is placed between that
// group and the ones just below, by how far it is from the worst that is in its group.
//
// A group is five digits here: how it is done (EQ1), what is in the way (EQ2), what happens in this
// system (EQ3 with EQ6), and what happens in others (EQ4). The threat (EQ5) isn't known to somebody
// outside, so it counts as the worst, 0, and 1 is only needed as what is below.
const COLUMNS = ["0010", "0011", "0020", "0021", "1010", "1011", "1020", "1021", "2110", "2111", "2120", "2121", "0110", "0120", "1110", "1120"];
const GROUPS: Record<string, number[]> = {
  "00": [10, 9.3, 9.3, 8.9, 9.3, 8.9, 8.8, 7.8, 7.9, 6.9, 6.9, 5.5, 9.6, 9, 9.2, 8],
  "01": [9.5, 9, 9.2, 8.2, 9.2, 8, 8.4, 7.1, 7.1, 5.2, 6.3, 2.9, 9.1, 8.1, 8.2, 7],
  "10": [9.4, 8.6, 8.7, 7.4, 8.6, 7.4, 7.2, 5.7, 6.5, 5.8, 5.3, 2.1, 8.9, 7.5, 7.6, 5.7],
  "11": [9, 7.5, 7.7, 6.8, 7.4, 5.7, 6.1, 5.7, 5.8, 2.6, 2.3, 1.3, 7.7, 6.6, 5.9, 5.2],
  "20": [8.6, 7.4, 7, 5.2, 7.2, 5.5, 5.3, 3.4, 4.7, 2.1, 2.4, 0.9, 7.4, 5.4, 5.7, 3.6],
  "21": [7.3, 5.9, 5.4, 4.5, 6.1, 4.8, 4.6, 1.7, 2.4, 1.2, 1, 0.3, 5.5, 4.3, 5.1, 1.8],
};
const group = (eq1: number, eq2: number, eq36: string, eq4: number, eq5 = 0): number | undefined => GROUPS[`${eq1}${eq2}`]?.[COLUMNS.indexOf(`${eq36}${eq4}${eq5}`)];

/** How many steps there are from the worst value of each metric. */
const steps = (v: Values, worst: Values): number[] => Object.entries(worst).map(([k, w]) => METRICS["4.0"][k as "AV"].indexOf(v[k]!) - METRICS["4.0"][k as "AV"].indexOf(w));
const all = (keys: string[], ...values: string[]): Values[] => values.map((v) => Object.fromEntries(keys.map((k, i) => [k, v[i]!])));
/** The worst vectors of each group, and how many steps a group has. */
const WORST: { keys: string[]; of: Record<string, { from: Values[]; size: number }> }[] = [
  { keys: ["AV", "PR", "UI"], of: { 0: { from: all(["AV", "PR", "UI"], "NNN"), size: 1 }, 1: { from: all(["AV", "PR", "UI"], "ANN", "NLN", "NNP"), size: 4 }, 2: { from: all(["AV", "PR", "UI"], "PNN", "ALP"), size: 5 } } },
  { keys: ["AC", "AT"], of: { 0: { from: all(["AC", "AT"], "LN"), size: 1 }, 1: { from: all(["AC", "AT"], "HN", "LP"), size: 2 } } },
  { keys: ["VC", "VI", "VA"], of: { "00": { from: all(["VC", "VI", "VA"], "HHH"), size: 7 }, 10: { from: all(["VC", "VI", "VA"], "LHH", "HLH"), size: 8 }, 21: { from: all(["VC", "VI", "VA"], "LLL"), size: 10 } } },
  { keys: ["SC", "SI", "SA"], of: { 1: { from: all(["SC", "SI", "SA"], "HHH"), size: 5 }, 2: { from: all(["SC", "SI", "SA"], "LLL"), size: 4 } } },
];

function score4(v: Values): number {
  if (["VC", "VI", "VA", "SC", "SI", "SA"].every((k) => v[k] === "N")) return 0;
  const how = [v.AV, v.PR, v.UI].filter((x) => x === "N").length;
  const eq1 = how === 3 ? 0 : how && v.AV !== "P" ? 1 : 2;
  const eq2 = v.AC === "L" && v.AT === "N" ? 0 : 1;
  const eq36 = v.VC === "H" && v.VI === "H" ? "00" : [v.VC, v.VI, v.VA].includes("H") ? "10" : "21";
  const eq4 = [v.SC, v.SI, v.SA].includes("H") ? 1 : 2;
  const top = group(eq1, eq2, eq36, eq4)!;
  const below = [group(eq1 + 1, eq2, eq36, eq4), group(eq1, eq2 + 1, eq36, eq4), eq36 === "00" ? Math.max(group(eq1, eq2, "01", eq4)!, group(eq1, eq2, "10", eq4)!) : eq36 === "10" ? group(eq1, eq2, "11", eq4) : undefined, group(eq1, eq2, eq36, eq4 + 1)];
  // The distance to the first of the worst vectors that is at least as bad in everything.
  const away = [eq1, eq2, eq36, eq4].map((q, i) => {
    const { from, size } = WORST[i]!.of[q]!;
    return from.map((w) => steps(v, w)).find((d) => d.every((n) => n >= 0))!.reduce((a, b) => a + b, 0) / size;
  });
  const moves = below.flatMap((b, i) => (b === undefined ? [] : [(top - b) * away[i]!]));
  // The threat has a group below it too, and is itself as bad as can be: no move, but it counts.
  moves.push(0);
  const score = top - moves.reduce((a, b) => a + b, 0) / moves.length;
  return Math.round(Math.min(10, Math.max(0, score)) * 10 + 1e-9) / 10;
}
