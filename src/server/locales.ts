import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Locale } from "../shared/words.ts";

/** Every language that has a file in locales. */
export async function readLocales(folder = fileURLToPath(new URL("../../locales/", import.meta.url))): Promise<Map<string, Locale>> {
  const files = (await readdir(folder)).filter((f) => f.endsWith(".json"));
  return new Map(await Promise.all(files.map(async (f) => [f.slice(0, -5), JSON.parse(await readFile(`${folder}/${f}`, "utf8")) as Locale] as const)));
}
