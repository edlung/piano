import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

/**
 * Production end-to-end configuration (D8).
 *
 * The suite runs against what ships: the Vite build served by FastAPI, with a
 * temporary database and a controlled stand-in for heavy transcription.  The
 * previous configuration served the raw source tree with `python -m
 * http.server` on port 4173 — the port the dev server already uses, with no
 * API, no service worker scope and no production asset paths, so a passing run
 * said very little about the product.
 *
 * Run `npx vite build` first: the server mounts storage/static when it exists.
 */

const PORT = Number(process.env.E2E_PORT || 4188);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PYTHON = process.env.E2E_PYTHON
  || (existsSync(".venv/bin/python3") ? ".venv/bin/python3" : "python3");
const DB_PATH = join(mkdtempSync(join(tmpdir(), "piano-e2e-")), "e2e.db");

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  // On GitHub Firefox and WebKit run without a graphics card and may stall for
  // half a second in the middle of a bar.  A test that needed a second try is
  // listed as flaky; the real check of WebKit runs on the Mac mini.
  retries: process.env.CI && (process.env.E2E_FIREFOX || process.env.E2E_WEBKIT) ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: BASE_URL,
    headless: true,
    screenshot: "off",
    video: "off",
    trace: "off",
  },
  projects: process.env.E2E_FIREFOX ? [{
    name: "firefox",
    use: { ...devices["Desktop Firefox"] },
  }] : process.env.E2E_WEBKIT ? [{
    name: "webkit",
    // At the density of 2 a machine without a graphics card draws two frames a
    // second, too few to play in time.  The other engines run at 1 as well.
    use: { ...devices["Desktop Safari"], deviceScaleFactor: 1, launchOptions: process.env.E2E_WEBKIT_PATH ? { executablePath: process.env.E2E_WEBKIT_PATH } : {} },
  }] : [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `${PYTHON} -m uvicorn workers.api.main:app --host 127.0.0.1 --port ${PORT} --log-level warning`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 90000,
    // The API logs JSON lines to stdout; in CI they are the only record of
    // why a server-side job failed, so show them there.
    stdout: process.env.CI ? "pipe" : "ignore",
    env: {
      APP_ENV: "test",
      SECRET_KEY: "e2e-secret-not-for-production",
      // A throwaway database per run: the suite must never touch a real one.
      DATABASE_URL: `sqlite:///${DB_PATH}`,
      // No broker in the suite: the bounded local executor runs jobs.
      CELERY_ENABLED: "0",
      JOB_EXECUTOR: "local",
      // Heavy transcription is replaced by a deterministic stand-in.
      AUDIO_TRANSCRIPTION_BACKEND: "fake_heavy",
      RATE_LIMIT_ENABLED: "0",
      JOB_RECOVERY_INTERVAL_SECONDS: "5",
    },
  },
});
