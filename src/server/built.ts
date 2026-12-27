// What scripts/build.ts made: the browser's code, the style sheet and the fonts, each under a name
// that changes with what is in it.
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export interface Built {
  css: string;
  report: string;
  private: string;
  files: Map<string, { type: string; data: Buffer }>;
}
const TYPES: Record<string, string> = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", woff2: "font/woff2" };

export async function readBuilt(folder = fileURLToPath(new URL("../../dist/assets/", import.meta.url))): Promise<Built> {
  const names = await readdir(folder).catch(() => {
    throw new Error("The page's own files aren't built yet. Run `pnpm build` first.");
  });
  const files = new Map(await Promise.all(names.map(async (n) => [n, { type: TYPES[n.split(".").at(-1)!] ?? "application/octet-stream", data: await readFile(`${folder}/${n}`) }] as const)));
  const find = (start: string, end: string) => {
    const name = names.find((n) => n.startsWith(`${start}-`) && n.endsWith(end));
    if (!name) throw new Error(`dist has no ${start}${end}. Run \`pnpm build\` again.`);
    return `/assets/${name}`;
  };
  return { css: find("page", ".css"), report: find("report", ".js"), private: find("private", ".js"), files };
}
