// Starts a page of its own for a test, with new keys and an empty letterbox in a folder that goes
// away afterwards.
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Company, Desk } from "../src/desk/client.ts";
import { makeApp } from "../src/server/app.ts";
import { readBuilt } from "../src/server/built.ts";
import { type Config, readConfig } from "../src/server/config.ts";
import { readLocales } from "../src/server/locales.ts";
import { Sites } from "../src/server/site.ts";
import { Store } from "../src/server/store.ts";
import type { Attached } from "../src/shared/letters.ts";
import { typeOf } from "../src/shared/publication.ts";
import { generateIdentity } from "../src/shared/seal.ts";
import { makeSigningKeys, ownerOfSecret } from "../src/shared/sign.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

export interface Running {
  address: string;
  company: Company;
  desk: Desk;
  store: Store;
  config: Config;
  data: string;
  lines: string[];
  /** Publishes one of the examples, with some of it changed. */
  publish: (example: string, change?: (yaml: string) => string) => Promise<void>;
  stop: () => Promise<void>;
}

export async function start(env: Record<string, string> = {}, now?: () => Date): Promise<Running> {
  const data = await mkdtemp(join(tmpdir(), "vdp-"));
  const secret = makeSigningKeys().secret;
  // The port is known first when it listens, and the address is a part of what is signed.
  const { createServer } = await import("node:net");
  const port = await new Promise<number>((found) => {
    const s = createServer().listen(0, () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => found(p));
    });
  });
  const config = readConfig({ ADDRESS: `http://localhost:${port}`, OWNER: ownerOfSecret(secret), DATA: data, PORT: String(port), LIMIT_WORK: "4", LIMIT_HOUR: "1000", ...env });
  const lines: string[] = [];
  const log = (line: string) => void lines.push(line);
  const store = await Store.open(data);
  const sites = new Sites(config, log);
  const server = makeApp({ config, store, sites, built: await readBuilt(), locales: await readLocales(), version: "test", log, ...(now ? { now } : {}) });
  await new Promise<void>((ready) => server.listen(port, ready));
  const company: Company = { address: config.address, name: "Nordlys Energi", identity: await generateIdentity(), secret, made: "2026-12-02" };
  const desk = new Desk(company);
  return {
    address: config.address,
    company,
    desk,
    store,
    config,
    data,
    lines,
    async publish(example, change = (y) => y) {
      const folder = join(root, "examples", example);
      const beside: Attached[] = [];
      for (const name of await readdir(folder)) if (typeOf(name)) beside.push({ name, type: typeOf(name)!, data: await readFile(join(folder, name)) });
      const yaml = (await readFile(join(folder, "page.yaml"), "utf8")).replace(/^address: .*$/m, `address: ${config.address}`);
      await desk.publish(change(yaml), beside);
    },
    async stop() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await rm(data, { recursive: true, force: true });
    },
  };
}
