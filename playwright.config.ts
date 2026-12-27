import { defineConfig, devices } from "@playwright/test";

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
