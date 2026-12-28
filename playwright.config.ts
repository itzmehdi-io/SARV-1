import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";

/**
 * Browser tests run against a production build on a dedicated port and a
 * throwaway SQLite file in `e2e/.tmp` — never the real `data/` database.
 *
 * Locally Playwright drives the installed Google Chrome because the bundled
 * Chromium download can be blocked on some networks; CI installs the bundled
 * Chromium (`npx playwright install chromium --with-deps`). Override with
 * PLAYWRIGHT_CHANNEL=chrome|msedge or PLAYWRIGHT_BUNDLED=1.
 */
const PORT = Number(process.env.E2E_PORT ?? 4173);
const DB_PATH = resolve(process.cwd(), "e2e/.tmp/e2e.db");
const channel =
  process.env.PLAYWRIGHT_CHANNEL ??
  (process.env.CI || process.env.PLAYWRIGHT_BUNDLED ? undefined : "chrome");

export default defineConfig({
  testDir: "./e2e",
  outputDir: "e2e/.tmp/results",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI
    ? [
        ["list"],
        ["html", { open: "never", outputFolder: "e2e/.tmp/report" }],
      ]
    : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    locale: "fa-IR",
    ...(channel ? { channel } : {}),
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 900 } },
    },
  ],
  webServer: {
    command: "node scripts/seed-e2e.ts && node server.mjs",
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      PORT: String(PORT),
      HOST: "127.0.0.1",
      NODE_ENV: "production",
      DATABASE_PATH: DB_PATH,
      PUBLIC_ORIGIN: `http://127.0.0.1:${PORT}`,
      PASSWORD_ENCRYPTION_KEY:
        "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
      // The suite logs in many times from one loopback IP; production keeps
      // the default 30/10min limit.
      LOGIN_IP_LIMIT: "500",
    },
  },
});
