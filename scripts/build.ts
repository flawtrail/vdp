// Makes dist: the server as one file, the browser's code, the style sheet with its fonts, and the
// licences of what is in them. Also the schema for editors.
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { type BuildOptions, build, type Metafile } from "esbuild";
import { z } from "zod";
import { Page } from "../src/shared/page.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const common = { bundle: true, format: "esm", logLevel: "warning", absWorkingDir: root, metafile: true } satisfies BuildOptions;
const assets = { ...common, entryNames: "[name]-[hash]", assetNames: "[name]-[hash]", outdir: "dist/assets", minify: true } satisfies BuildOptions;
const script = { ...assets, entryPoints: { report: "src/browser/report.ts", private: "src/browser/private.ts" }, target: ["es2022", "safari16.4"], legalComments: "none" } satisfies BuildOptions;
const style = { ...assets, entryPoints: { page: "src/browser/all.css" }, loader: { ".woff2": "file" }, publicPath: "/assets", target: ["safari16.4", "chrome111", "firefox121"] } satisfies BuildOptions;
/** With all that it needs in it, so that no packages lie beside what runs. It stays readable. */
const server = { ...common, entryPoints: { main: "src/server/main.ts" }, outdir: "dist/server", platform: "neutral", mainFields: ["module", "main"], external: ["node:*"], target: "node24" } satisfies BuildOptions;

async function licences(made: Metafile[]): Promise<string> {
  const folders = new Set(made.flatMap((m) => Object.keys(m.inputs)).flatMap((f) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(f) ?? []));
  const texts = await Promise.all(
    [...folders].map(async (folder) => {
      const { name, version, license } = JSON.parse(await readFile(`${root}${folder}/package.json`, "utf8")) as Record<string, string>;
      const file = (await readdir(`${root}${folder}`)).find((f) => /^licen[sc]e/i.test(f));
      return `${name} ${version}, ${license}\n\n${file ? (await readFile(`${root}${folder}/${file}`, "utf8")).trim() : ""}`.trim();
    }),
  );
  return `${texts.toSorted().join(`\n\n${"─".repeat(80)}\n\n`)}\n`;
}

export async function make(): Promise<void> {
  await mkdir(`${root}dist`, { recursive: true });
  // Emptied and not deleted, because `pnpm dev` watches it.
  for (const name of await readdir(`${root}dist`)) await rm(`${root}dist/${name}`, { recursive: true });
  const made = await Promise.all([build(script), build(style), build(server)]);
  await writeFile(`${root}dist/LICENSES.txt`, await licences(made.map((m) => m.metafile)));
  const schema = z.toJSONSchema(Page, { io: "input", unrepresentable: "any" });
  await writeFile(`${root}page.schema.json`, `${JSON.stringify({ $comment: "Made by `pnpm build` from src/shared/page.ts.", title: "page.yaml", ...schema }, null, 2)}\n`);
}
if (import.meta.main) await make();
