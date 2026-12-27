import { readFileSync } from "node:fs";
import { makeApp } from "./app.ts";
import { readBuilt } from "./built.ts";
import { readConfig } from "./config.ts";
import { readLocales } from "./locales.ts";
import { Sites } from "./site.ts";
import { Store } from "./store.ts";

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };

try {
  const config = readConfig(process.env);
  const [store, built, locales] = await Promise.all([Store.open(config.data), readBuilt(), readLocales()]);
  for (const name of store.broken) log(`The box ${name} can't be read. It is left as it is.`);
  const sites = new Sites(config, log);
  await sites.refresh();
  if (!sites.now && !config.folder) log("No page has been published yet. The page is made from Flawtrail, or with `pnpm desk publish`.");
  const server = makeApp({ config, store, sites, built, locales, version, log });
  await new Promise<void>((ready, failed) => server.once("error", failed).listen(config.port, ready));
  log(`Listening on port ${config.port} for ${config.address}.`);

  const tidy = async () => {
    const { dropped, removed } = await store.tidy(config.limits.unread, config.limits.quiet);
    if (dropped.length) log(`Deleted, because nobody fetched it in ${config.limits.unread} days: ${dropped.join(", ")}.`);
    if (removed.length) log(`Deleted, because nothing has happened in ${config.limits.quiet} days: ${removed.join(", ")}.`);
  };
  await tidy();
  const fail = (e: unknown) => log(`Something went wrong: ${(e as Error).message}`);
  const timers = [setInterval(() => void tidy().catch(fail), 3_600_000), setInterval(() => void sites.refresh().catch(fail), 10_000)];
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      timers.forEach(clearInterval);
      // What is being written gets time to finish.
      server.close(() => process.exit(0));
      server.closeIdleConnections();
      setTimeout(() => process.exit(0), 10_000).unref();
    });
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
