import lib from "ae-cvss-calculator";
import { describe, expect, it } from "vitest";
import { METRICS, readVector, scoreOf, severityOf, toVector, type Values, type Version } from "../src/shared/cvss.ts";

function* every(version: Version): Generator<Values> {
  const metrics = Object.entries(METRICS[version]);
  const go = function* (i: number, v: Values): Generator<Values> {
    if (i === metrics.length) return yield { ...v };
    for (const x of metrics[i]![1]) yield* go(i + 1, { ...v, [metrics[i]![0]]: x });
  };
  yield* go(0, {});
}

describe("the score", () => {
  it.each([["3.1", 2592], ["4.0", 104_976]] as const)("is what FIRST's calculator says for every vector of %s", (version, many) => {
    const wrong: string[] = [];
    let n = 0;
    for (const values of every(version)) {
      const vector = toVector(version, values);
      const right = Number((version === "3.1" ? new lib.Cvss3P1(vector) : new lib.Cvss4P0(vector)).calculateScores().base);
      const ours = scoreOf(version, values);
      n++;
      if (ours !== right) wrong.push(`${vector} is ${right}, not ${ours}`);
    }
    expect(n).toBe(many);
    expect(wrong.slice(0, 5), `${wrong.length} are wrong`).toEqual([]);
  }, 60_000);
  it("has a word", () => {
    expect([0, 0.1, 3.9, 4, 6.9, 7, 8.9, 9, 10].map(severityOf)).toEqual([null, "low", "low", "medium", "medium", "high", "high", "critical", "critical"]);
  });
  it("is only read from a whole vector", () => {
    const whole = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H";
    expect(readVector(` ${whole.toLowerCase()} `)).toMatchObject({ version: "3.1", values: { AV: "N", A: "H" } });
    for (const bad of ["", "CVSS:2.0/AV:N", whole.slice(0, -4), `${whole}/E:P`, `${whole}/AV:N`, whole.replace("AV:N", "AV:X"), whole.replace("AV:N", "AV:"), `${whole}/constructor:N`]) expect(readVector(bad)).toBeNull();
  });
});
