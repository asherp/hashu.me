import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Upstream Cashu.me (cashubtc/cashu.me), unmodified, against the same Hashu
// mine as the hashu-mine tests, with epochs on as on the live mine: does a
// stock Cashu wallet still hold, buy and pass on hashes? The workflow
// (.github/workflows/stock-cashu-me.yml) checks out and builds upstream at
// the commit in test/e2e/stock/cashu-me.ref; E2E_STOCK_DIST points at its
// build (dist/spa).
const appUrl = process.env.E2E_STOCK_APP_URL ?? "http://127.0.0.1:4174";

export default defineConfig({
  ...base,
  testDir: "test/e2e/stock",
  // One mine, one epoch clock: the tests run in order.
  fullyParallel: false,
  workers: 1,
  // Epoch rotation waits on the mine's one-minute chain-tip poll.
  timeout: 6 * 60_000,
  use: { ...base.use, baseURL: appUrl },
  webServer: {
    command: "node test/e2e/serve-built.mjs",
    env: {
      ...process.env,
      E2E_DIST_DIR: process.env.E2E_STOCK_DIST ?? "upstream-cashu-me/dist/spa",
      PORT: new URL(appUrl).port,
    },
    url: appUrl,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
