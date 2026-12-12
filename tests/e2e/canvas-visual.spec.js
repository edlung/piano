/**
 * Canvas Visual Snapshot Spec — P18
 *
 * Minimal Playwright visual snapshot tests for the piano roll <canvas>.
 * Catches major rendering regressions: missing notes, grid, labels, playhead.
 *
 * Run:
 *   npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js
 *
 * Update snapshots:
 *   npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js --update-snapshots
 *
 * Snapshots are stored in tests/e2e/__snapshots__/canvas-visual.spec.js-snapshots/
 */
import { test, expect } from "@playwright/test";
import { classicWorkspace, loadDemoSong, setMode } from "./helpers.js";

test.beforeEach(classicWorkspace);

const PLAY_BUTTON = "#playButton";
const CANVAS = "#rollCanvas";
const MODE_SELECT = "#modeSelect";

// ---------------------------------------------------------------------------
// Shared helper — thin wrapper around the imported loadDemoSong
// ---------------------------------------------------------------------------

async function loadDemo(page) {
  await loadDemoSong(page);
}

// NOTE: All tests are tagged @visual so they can be skipped on Linux CI
// where platform-specific snapshots (darwin vs linux) don't match.
// Run locally on macOS with:
//   npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js
// Update snapshots:
//   npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js --update-snapshots

// ---------------------------------------------------------------------------
// 1. Empty piano roll
// ---------------------------------------------------------------------------
test.describe("@visual", () => {
test("empty piano roll canvas", async ({ page }) => {
  await page.goto("/");
  // Wait for canvas element to be present and have non-zero dimensions
  const canvas = page.locator(CANVAS);
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  expect(box.width).toBeGreaterThan(100);
  expect(box.height).toBeGreaterThan(100);

  // Capture only the canvas — empty state with placeholder text
  await expect(canvas).toHaveScreenshot("empty-canvas.png", {
    animations: "disabled",
  });
});

// ---------------------------------------------------------------------------
// 2. Demo loaded piano roll
// ---------------------------------------------------------------------------
test("demo loaded piano roll canvas", async ({ page }) => {
  await page.goto("/");
  await loadDemo(page);

  // Canvas should now show notes, grid, beat markers, and playhead
  const canvas = page.locator(CANVAS);
  await expect(canvas).toHaveScreenshot("demo-canvas.png", {
    animations: "disabled",
  });
});

// ---------------------------------------------------------------------------
// 3. Practice mode piano roll
// ---------------------------------------------------------------------------
test("practice mode piano roll canvas", async ({ page }) => {
  await page.goto("/");
  await loadDemo(page);

  // Switch to Practice mode — canvas should still render the arrangement
  await setMode(page, "practice");

  const canvas = page.locator(CANVAS);
  await expect(canvas).toHaveScreenshot("practice-canvas.png", {
    animations: "disabled",
  });
});

// ---------------------------------------------------------------------------
// 4. Responsive small canvas
// ---------------------------------------------------------------------------
test("responsive small canvas at 480x800", async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 800 });
  await page.goto("/");
  await loadDemo(page);

  // At 480px width, the canvas adapts: fewer visible beats, smaller note labels.
  // This catches adaptive-visible-beats / label readability regressions.
  const canvas = page.locator(CANVAS);
  await expect(canvas).toHaveScreenshot("demo-canvas-480x800.png", {
    animations: "disabled",
  });
});
}); // @visual describe
