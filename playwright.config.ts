import { defineConfig, devices } from "@playwright/test";

// Override with E2E_PORT when 3000 is busy (for example your own `npm run dev`).
const PORT = Number(process.env.E2E_PORT ?? 3000);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // CI tests the production build; locally the dev server is reused.
    command: process.env.CI ? `npm run start -- -p ${PORT}` : `npm run dev -- -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // The assistant answers with a scripted fake model in tests: no API key, no cost.
    // Every test request comes from one IP, so the demo's per-IP limit is raised.
    // (A dev server you started yourself and that Playwright reuses does not get these.)
    env: { ...(process.env as Record<string, string>), ASSISTANT_FAKE_MODEL: "1", ASSISTANT_LIMIT_IP_PER_HOUR: "100000" },
  },
});
