/**
 * Shared E2E helpers for Piano Trainer test suite.
 *
 * These helpers use the test-only `window.__PIANO_TRAINER_TEST__` hook
 * to avoid coupling tests to user-visible UI buttons that have been removed.
 */

import { expect } from "@playwright/test";

const PLAY_BUTTON = "#playButton";

/**
 * Load the demo song via the test-only hook (no UI button click).
 * Waits until the demo arrangement is built and Play is enabled.
 *
 * @param {import("@playwright/test").Page} page
 */
export async function loadDemoSong(page) {
  await page.evaluate(() => {
    if (!window.__PIANO_TRAINER_TEST__ || !window.__PIANO_TRAINER_TEST__.loadDemoSong) {
      throw new Error("Test hook __PIANO_TRAINER_TEST__.loadDemoSong is not available");
    }
    window.__PIANO_TRAINER_TEST__.loadDemoSong();
  });
  await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
}
