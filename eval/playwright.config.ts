import { defineConfig } from "@playwright/test";

// The assistant eval (eval/assistant/eval.spec.ts): by hand only, `npm run eval:assistant`.
// It calls the assistant code directly, so it needs no web server.
export default defineConfig({
  testDir: "./assistant",
  testMatch: "eval.spec.ts",
  outputDir: "../test-results/eval",
  workers: 1,
  reporter: "list",
  timeout: 30 * 60_000,
});
