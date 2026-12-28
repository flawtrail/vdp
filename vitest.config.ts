import { defineConfig } from "vitest/config";

// The design package is TypeScript, which Node only runs outside node_modules.
export default defineConfig({ test: { include: ["test/**/*.test.ts"], server: { deps: { inline: ["@flawtrail/design"] } } } });
