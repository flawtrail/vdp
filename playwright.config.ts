import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// The design package is TypeScript, which Node only runs outside node_modules.
registerHooks({
  load: (url, context, next) => (/node_modules\/@flawtrail\/.*\.ts$/.test(url) ? { format: "module", shortCircuit: true, source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8")) } : next(url, context)),
});

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 45_000,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  expect: { timeout: 5000 },
  use: { actionTimeout: 5000, ...devices["Desktop Chrome"], channel: "chrome", locale: "en-GB", timezoneId: "Europe/Oslo", trace: "retain-on-failure" },
});
