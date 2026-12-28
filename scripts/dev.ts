// Tries the page out: `pnpm dev nordlys` builds it, makes keys, and starts it with one of the
// examples. What is sent there can be read and answered with the desk.
import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type Company, Desk } from "../src/desk/client.ts";
import { generateIdentity } from "../src/shared/seal.ts";
import { makeSigningKeys, ownerOfSecret } from "../src/shared/sign.ts";
import { make } from "./build.ts";

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { port: { type: "string", default: "8470" }, "no-build": { type: "boolean" } } });
const example = positionals[0] ?? "nordlys";
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const address = `http://localhost:${o.port}`;
const root = join("data", `dev-${example}-${o.port}`);
const page = join(root, "page");

if (!o["no-build"]) await make();
await mkdir(join(root, "desk", "reports"), { recursive: true });
await cp(join("examples", example), page, { recursive: true });
const yaml = (await readFile(join(page, "page.yaml"), "utf8")).replace(/^address: .*$/m, `address: ${address}`);
await writeFile(join(page, "page.yaml"), yaml);
const keys = join(root, "desk", "keys.json");
if (!(await stat(keys).catch(() => null))) {
  const made: Company = { address, name: /^name: (.*)$/m.exec(yaml)![1]!, identity: await generateIdentity(), secret: makeSigningKeys().secret, made: new Date().toISOString().slice(0, 10) };
  await writeFile(keys, JSON.stringify(made, null, 2), { mode: 0o600 });
}
const company = JSON.parse(await readFile(keys, "utf8")) as Company;
await writeFile(join(page, "key.txt"), await new Desk(company).key());

console.log(`\n  ${company.name}: ${address}\n  Read the reports: pnpm desk fetch --desk ${join(root, "desk").replaceAll("\\", "/")}\n`);
if (!o["no-build"]) {
  let soon: NodeJS.Timeout | undefined;
  watch("src", { recursive: true }, () => {
    clearTimeout(soon);
    soon = setTimeout(() => make().catch((e) => console.error(String(e))), 150);
  });
}
const server = spawn(process.execPath, ["--watch-path=locales", "--watch-path=dist", "--watch-preserve-output", "dist/server/main.js"], { stdio: "inherit", env: { ...process.env, ADDRESS: address, OWNER: ownerOfSecret(company.secret), PORT: o.port, DATA: join(root, "box"), PAGE: page, LIMIT_HOUR: "1000" } });
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => server.kill());
server.on("exit", (code) => process.exit(code ?? 0));
