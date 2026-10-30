/**
 * Shared E2E helpers for Piano Trainer test suite.
 *
 * These helpers use the test-only `window.__PIANO_TRAINER_TEST__` hook
 * to avoid coupling tests to user-visible UI buttons that have been removed.
 */

import { expect } from "@playwright/test";

const PLAY_BUTTON = "#playButton";
const SIDEBAR = "#sidePanel";
const SIDEBAR_TOGGLE = "#toggleSidebarButton";

/**
 * Open the settings/progress panel if it is closed.
 *
 * The panel is collapsed by default (P26): the stage keeps the roll and the
 * keys, and everything else is behind the toggle.  A test that reads a number
 * from the panel has to open it, the way a user does — asserting on a hidden
 * element is what made these specs drift from the product.
 *
 * @param {import("@playwright/test").Page} page
 */
export async function openSidebar(page) {
  const panel = page.locator(SIDEBAR);
  if (await panel.isVisible()) {
    return;
  }
  await page.locator(SIDEBAR_TOGGLE).click();
  await expect(panel).toBeVisible({ timeout: 5000 });
}

/**
 * Close the panel again, for tests that then look at the stage.
 *
 * @param {import("@playwright/test").Page} page
 */
export async function closeSidebar(page) {
  const panel = page.locator(SIDEBAR);
  if (!(await panel.isVisible())) {
    return;
  }
  await page.locator(SIDEBAR_TOGGLE).click();
  await expect(panel).toBeHidden({ timeout: 5000 });
}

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
