import { defineConfig, devices } from "@playwright/test";

const appUrl = process.env.E2E_APP_URL ?? "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "test/e2e/specs",
  outputDir: "test-results",
  // Tests in one file run in order; with E2E_WORKERS > 1 several files run at
  // once. Each test has its own wallet, so only tests tagged @serial (which
  // change shared mint state) must run alone; test/e2e/run.mjs runs them in
  // a second, single-worker pass.
  fullyParallel: false,
  workers: Number(process.env.E2E_WORKERS ?? 1),
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: {
    timeout: 20_000,
  },
  reporter: process.env.CI
    ? [["line"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: appUrl,
    actionTimeout: 15_000,
    locale: "en-US",
    permissions: ["clipboard-read", "clipboard-write"],
    reducedMotion: "reduce",
    serviceWorkers: "block",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: process.env.E2E_VIDEO === "on" ? "on" : "retain-on-failure",
  },
  webServer: {
    // E2E_BUILT=1 serves the production build (dist/spa, from
    // `npm run build`) instead of the dev server: no per-page compile on
    // first load, and closer to what users get. CI uses it.
    command: process.env.E2E_BUILT
      ? "node test/e2e/serve-built.mjs"
      : "npm run dev -- --port 4173",
    env: {
      ...process.env,
      E2E: "true",
    },
    url: appUrl,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
