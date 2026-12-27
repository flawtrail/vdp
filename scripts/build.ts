// Makes dist: the browser's code, the style sheet with its fonts, and the schema for editors.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { z } from "zod";
import { Page } from "../src/shared/page.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
export async function make(): Promise<void> {
  const out = `${root}dist/assets`;
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const names = { entryNames: "[name]-[hash]", assetNames: "[name]-[hash]", outdir: out, bundle: true, minify: true, logLevel: "warning" as const, absWorkingDir: root };
  await Promise.all([
    build({ ...names, entryPoints: { report: "src/browser/report.ts", private: "src/browser/private.ts" }, format: "esm", target: ["es2022", "safari16.4"], legalComments: "none" }),
    build({ ...names, entryPoints: { page: "src/browser/all.css" }, loader: { ".woff2": "file" }, publicPath: "/assets", target: ["safari16.4", "chrome111", "firefox121"] }),
  ]);
  const schema = z.toJSONSchema(Page, { io: "input", unrepresentable: "any" });
  await writeFile(`${root}page.schema.json`, `${JSON.stringify({ $comment: "Made by `pnpm build` from src/shared/page.ts.", title: "page.yaml", ...schema }, null, 2)}\n`);
}
if (import.meta.main) await make();
