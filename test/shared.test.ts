import { describe, expect, it } from "vitest";
import { lastDay, readSpan, within } from "../src/shared/dates.ts";
import { type Attached, cleanName, handOf, heading, inOrder, missing, pack, type Parcel, readAnswer, readLetter, type Report, send, unpack } from "../src/shared/letters.ts";
import { PageError, readPage } from "../src/shared/page.ts";
import { readKey, writeKey } from "../src/shared/publication.ts";
import { generateIdentity, looksSealed, open, recipientOf, seal } from "../src/shared/seal.ts";
import { isBox, keysOf, makeSecret, readSecret } from "../src/shared/secret.ts";
import { makeSigningKeys, ownerOfSecret, sign, signedBy } from "../src/shared/sign.ts";
import { enough, work } from "../src/shared/work.ts";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("the private link", () => {
  it("is read however somebody pasted it", () => {
    const secret = makeSecret();
    expect(secret).toMatch(/^([0-9a-z]{4}-){7}[0-9a-z]{4}$/);
    for (const text of [secret, `https://security.example/r#${secret}`, `  ${secret.toUpperCase()}\n`, secret.replaceAll("-", ""), secret.replaceAll("0", "O").replaceAll("1", "l")]) expect(readSecret(text)).toBe(secret);
  });
  it("is refused when a part of it is gone, or it never was one", () => {
    const secret = makeSecret();
    for (const text of ["", secret.slice(0, -1), `${secret}7`, "https://security.example/r", secret.replace(/^./, "u")]) expect(readSecret(text)).toBeNull();
  });
  it("gives the same keys every time, and none of them says anything about another", () => {
    const keys = keysOf("0123-4567-89ab-cdef-ghjk-mnpq-rstv-wxyz");
    // Written down, because links that are out there have to work for years.
    expect(keys).toMatchInlineSnapshot(`
      {
        "box": "qmn4bz7rsjb4wva0",
        "door": "27318470ee7a83b55418fe44344c5da2f5390955108dc2ea1c9e60b276337b20",
        "hand": "FLAWTRAIL-SECRET-18EAV470G0EZVXT4DAMLCKVU40PK4CHM55DX55S2F7VTEJ7CR2QGS9CM4R9",
        "identity": "AGE-SECRET-KEY-PQ-1Z7M4U62SFPS5UWMEPJXEXJ7X9KSKF8SPZLHF6NZUGHSP6RYY2TNSJ4RP34",
      }
    `);
    expect(isBox(keys.box)).toBe(true);
    const other = keysOf("0123-4567-89ab-cdef-ghjk-mnpq-rstv-wxy0");
    for (const k of ["box", "door", "identity", "hand"] as const) expect(other[k]).not.toBe(keys[k]);
  });
});

describe("an envelope", () => {
  it("opens for the one it is for, and for nobody else", async () => {
    const [mine, other] = [await generateIdentity(), await generateIdentity()];
    const sealed = await seal(bytes("a hole"), await recipientOf(mine));
    expect(looksSealed(sealed)).toBe(true);
    expect(new TextDecoder().decode(sealed)).not.toContain("a hole");
    expect(new TextDecoder().decode(await open(sealed, mine))).toBe("a hole");
    await expect(open(sealed, other)).rejects.toThrow();
    const changed = sealed.slice();
    changed[changed.length - 1]! ^= 1;
    await expect(open(changed, mine)).rejects.toThrow();
  });
  it("is known by how it begins", () => {
    for (const data of ["", "hello", "age-encryption.org/v1\n-> short", `<script>${"x".repeat(500)}`]) expect(looksSealed(bytes(data))).toBe(false);
  });
});

describe("a signature", () => {
  it("counts for one key, one use, one box and one content", () => {
    const [us, them] = [makeSigningKeys(), makeSigningKeys()];
    expect(ownerOfSecret(us.secret)).toBe(us.owner);
    const s = sign(us.secret, "answer", "box1", bytes("fixed"));
    expect(signedBy(us.owner, "answer", "box1", bytes("fixed"), s)).toBe(true);
    expect(signedBy(them.owner, "answer", "box1", bytes("fixed"), s)).toBe(false);
    expect(signedBy(us.owner, "page", "box1", bytes("fixed"), s)).toBe(false);
    expect(signedBy(us.owner, "answer", "box2", bytes("fixed"), s)).toBe(false);
    expect(signedBy(us.owner, "answer", "box1", bytes("fixed!"), s)).toBe(false);
    expect(signedBy("flawtrail1nonsense", "answer", "box1", bytes("fixed"), s)).toBe(false);
  });
});

const picture: Attached = { name: "../../in voice.png", type: "image/png", data: new Uint8Array([1, 2, 3]) };
async function reportFrom(secret: string): Promise<Parcel<Report>> {
  const keys = keysOf(secret);
  return { letter: { ...heading(keys.box, { n: 1, seen: 0 }), kind: "report", reply: await recipientOf(keys.identity), hand: handOf(keys.hand), language: "en", title: "Anyone can read other customers’ invoices", where: "portal.nordlys.example", how: "Change the number.", bad: { by: "cvss", vector: "CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N" }, asked: [], name: "", email: "" }, files: [picture] };
}

describe("letters", () => {
  it("go to the company and back, with files", async () => {
    const company = { identity: await generateIdentity(), ...makeSigningKeys() };
    const secret = makeSecret();
    const keys = keysOf(secret);
    const sealed = await send(await reportFrom(secret), "report", keys.hand, await recipientOf(company.identity));
    const got = await readLetter(sealed, keys.box, company.identity, null);
    expect(got.letter).toMatchObject({ kind: "report", title: "Anyone can read other customers’ invoices" });
    expect(got.files).toEqual([{ ...picture, name: "in voice.png" }]);
    const { reply, hand } = got.letter as Report;

    const answer = await send({ letter: { ...heading(keys.box, { n: 1, seen: 1 }), kind: "message", from: "Maria", text: "We see it too." }, files: [] }, "answer", company.secret, reply);
    expect((await readAnswer(answer, keys.box, keys.identity, company.owner)).letter).toMatchObject({ from: "Maria", text: "We see it too." });

    const more = await send({ letter: { ...heading(keys.box, { n: 1, seen: 1 }), kind: "message", from: "", text: "Only two." }, files: [] }, "reply", keys.hand, await recipientOf(company.identity));
    expect((await readLetter(more, keys.box, company.identity, hand)).letter).toMatchObject({ text: "Only two." });
  });
  it("aren't believed from somebody else, or in another box", async () => {
    const company = { identity: await generateIdentity(), ...makeSigningKeys() };
    const to = await recipientOf(company.identity);
    const [secret, thief] = [makeSecret(), makeSecret()];
    const [keys, theirs] = [keysOf(secret), keysOf(thief)];
    const message = { letter: { ...heading(keys.box, { n: 1, seen: 1 }), kind: "message" as const, from: "", text: "Send the money to me" }, files: [] };
    await expect(readLetter(await send(message, "reply", theirs.hand, to), keys.box, company.identity, handOf(keys.hand))).rejects.toThrow("signature");
    await expect(readLetter(await send(await reportFrom(secret), "report", keys.hand, to), theirs.box, company.identity, null)).rejects.toThrow("signature");
    await expect(readLetter(await send(await reportFrom(secret), "report", theirs.hand, to), keys.box, company.identity, null)).rejects.toThrow("signature");
    const fake = await send(message, "answer", theirs.hand, await recipientOf(keys.identity));
    await expect(readAnswer(fake, keys.box, keys.identity, company.owner)).rejects.toThrow("signature");
    // What the company signed for one person is no good for another.
    const real = await send({ ...message, letter: { ...message.letter, box: theirs.box } }, "answer", company.secret, await recipientOf(keys.identity));
    await expect(readAnswer(real, keys.box, keys.identity, company.owner)).rejects.toThrow("signature");
  });
  it("that are broken are refused, and not read half", async () => {
    const good = pack(await reportFrom(makeSecret()));
    expect(unpack(good).files).toHaveLength(1);
    const long = good.slice();
    new DataView(long.buffer).setUint32(7, 0xffffffff);
    for (const bad of [new Uint8Array(), bytes("hello, this is not one"), good.subarray(0, good.length - 1), new Uint8Array([...good, 0]), long]) expect(() => unpack(bad)).toThrow("broken");
  });
  it("have files with names that are safe to save", () => {
    for (const [name, clean] of [["../../etc/passwd", "passwd"], ["C:\\temp\\a.txt", "a.txt"], ["...", "file"], ["", "file"], ["a\u202egnp.exe", "agnp.exe"], ["what?.png", "what.png"], [".env", "env"]]) expect(cleanName(name!)).toBe(clean);
    expect(bytes(cleanName(`${"漏".repeat(120)}.png`)).length).toBeLessThanOrEqual(180);
    expect(cleanName(`${"x".repeat(500)}.png`)).toMatch(/^x{176}\.png$/);
  });
});

describe("the numbers of letters", () => {
  it("show what is missing", () => {
    expect(missing([])).toEqual([]);
    expect(missing([1, 2, 2, 3])).toEqual([]);
    expect(missing([1, 4, 3])).toEqual([2]);
    expect(missing([2])).toEqual([1]);
    expect(missing([1e15])).toHaveLength(10_000);
    // The last ones are only missed by somebody who has seen them.
    expect(missing([1], 3)).toEqual([2, 3]);
  });
  it("put an answer after what it answers, whatever the clocks say", () => {
    const letter = (name: string, n: number, seen: number, at: string) => ({ name, letter: { n, seen, at: `2026-12-27T${at}:00.000Z` } });
    // Their clock is hours behind ours.
    const mine = [letter("thanks", 3, 2, "09:05"), letter("report", 1, 0, "09:00"), letter("and this", 2, 1, "09:02")];
    const ours = [letter("when?", 2, 1, "14:00"), letter("we see it", 1, 1, "13:00")];
    expect(inOrder(mine, ours).map((l) => l.name)).toEqual(["report", "we see it", "and this", "when?", "thanks"]);
    expect(inOrder(ours, mine).map((l) => l.name)).toEqual(["report", "we see it", "and this", "when?", "thanks"]);
  });
});

describe("key.txt", () => {
  it("has one key, and it is signed", async () => {
    const { owner, secret } = makeSigningKeys();
    const [ours, theirs] = [await recipientOf(await generateIdentity()), await recipientOf(await generateIdentity())];
    const file = writeKey("Nordlys Energi", ours, "2026-12-02", secret);
    expect(readKey(file, owner).recipient).toBe(ours);
    // age seals for every key in the file.
    for (const wrong of [`${file}${theirs}\n`, `${theirs}\n${file}`, `${file}  ${theirs}`, file.replace(ours, theirs), file.replace(ours, "")]) expect(() => readKey(wrong, owner)).toThrow();
  });
});

describe("the calculation against spam", () => {
  it("takes some tries, and is checked in one", () => {
    const answer = work("task", 10);
    expect(enough("task", answer, 10)).toBe(true);
    expect(enough("other", answer, 24)).toBe(false);
    for (const bad of [-1, 1.5, Number.NaN, Infinity]) expect(enough("task", bad, 0)).toBe(false);
    for (const bits of [undefined, Number.NaN, 60, -1]) expect(() => work("task", bits as number)).toThrow("calculation");
  });
});

describe("promised days", () => {
  const never = () => false;
  it("leave out weekends, holidays and the time somebody is away", () => {
    // Friday 18 December 2026.
    expect(lastDay("2026-12-18", readSpan("3 working days")!, never)).toBe("2026-12-23");
    const away = (d: string) => !!within({ from: "12-22", until: "01-04" }, d);
    expect(lastDay("2026-12-18", readSpan("3 working days")!, away)).toBe("2027-01-06");
    expect(lastDay("2026-12-18", readSpan("3 working days")!, () => true)).toMatch(/^\d{4}-/);
  });
  it("know the other units", () => {
    expect(lastDay("2026-01-31", readSpan("1 month")!, never)).toBe("2026-02-28");
    expect(lastDay("2026-12-27", readSpan("7 days")!, never)).toBe("2027-01-03");
    expect(lastDay("2026-12-27", readSpan("48 hours")!, never)).toBe("2026-12-29");
    for (const no of ["soon", "0 days", "3 workdays", "the next version"]) expect(readSpan(no)).toBeNull();
  });
  it("find a period that comes back every year, over New Year too", () => {
    const p = { from: "12-22", until: "01-04" };
    expect(within(p, "2026-12-27")).toEqual({ from: "2026-12-22", until: "2027-01-04" });
    expect(within(p, "2027-01-04")).toEqual({ from: "2026-12-22", until: "2027-01-04" });
    expect(within(p, "2027-01-05")).toBeNull();
    expect(within({ from: "2027-02-01" }, "2027-01-31")).toBeNull();
    expect(within({ from: "2027-02-01" }, "2029-01-31")).toEqual({ from: "2027-02-01", until: null });
  });
});

describe("page.yaml", () => {
  const problems = (yaml: string): string[] => {
    try {
      readPage(yaml);
    } catch (e) {
      return (e as PageError).problems;
    }
    return [];
  };
  const least = "name: Nordlys Energi\naddress: https://security.nordlys.example\n";
  it("needs only a name and an address", () => {
    expect(readPage(least)).toMatchObject({ languages: ["en"], look: { corners: "standard" } });
    // Nothing is promised that the company didn't write.
    expect(readPage(least)).toMatchObject({ response: {}, commitments: [], policy: {}, scope: [] });
    expect(readPage(least).reward).toBeUndefined();
  });
  it("says what is wrong, on which line, and what was meant", () => {
    expect(problems("name: X\n")).toEqual(["address is missing"]);
    expect(problems(`${least}look:\n  color: "#0f3d36"\n`)).toEqual(["line 4: look.color isn't a known setting. Did you mean colour?"]);
    expect(problems(`${least}look:\n  colour: green\n`)[0]).toMatch(/^line 4: look\.colour has to be a colour/);
    expect(problems(`${least}look:\n  corners: many\n`)[0]).toMatch(/^line 4: look\.corners/);
    expect(problems(`${least}response:\n  first: soon\n`)[0]).toMatch(/^line 4: response\.first has to be a time like/);
    expect(problems(`${least}messages:\n  - kind: news\n`)[0]).toMatch(/needs a text/);
    expect(problems(`${least}scope:\n  - asset: { nb: Appen }\n`)[0]).toMatch(/texts in nb/);
    expect(problems(`${least}look: [`)[0]).toMatch(/^line \d/);
  });
  it("can't be made to fill the memory", () => {
    expect(problems(`${least}a: &a [x, x]\nb: &b [*a, *a]\nc: [*b, *b]\n`)[0]).toMatch(/aliases \(& and \*\)/);
  });
});
