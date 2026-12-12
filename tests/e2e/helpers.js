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
    const hook = /** @type {any} */ (window).__PIANO_TRAINER_TEST__;
    if (!hook || !hook.loadDemoSong) {
      throw new Error("Test hook __PIANO_TRAINER_TEST__.loadDemoSong is not available");
    }
    hook.loadDemoSong();
  });
  await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
}

/**
 * Pick a practice mode the way a user does: the segment above the keys.
 * The hidden #modeSelect keeps the value, so tests can still read it.
 *
 * @param {import("@playwright/test").Page} page
 * @param {"demo"|"practice"|"wait"} mode
 */
export async function setMode(page, mode) {
  await page.locator(`#modeSegment [data-mode="${mode}"]`).click();
  await expect(page.locator("#modeSelect")).toHaveValue(mode);
}

/**
 * Choose which hands to play with the two chips (Левая / Правая).  They live
 * in the practice bar, or in its settings sheet on a narrow screen.
 *
 * @param {import("@playwright/test").Page} page
 * @param {"both"|"left"|"right"} hands
 */
export async function setHands(page, hands) {
  await openPracticeSettings(page);
  const want = { left: hands !== "right", right: hands !== "left" };
  for (const side of /** @type {const} */ (["left", "right"])) {
    const chip = page.locator(side === "left" ? "#handLeftChip" : "#handRightChip");
    const pressed = (await chip.getAttribute("aria-pressed")) === "true";
    if (pressed !== want[side]) {
      await chip.click();
    }
  }
  await expect(page.locator("#handModeSelect")).toHaveValue(hands);
}

/**
 * On a narrow screen count-in, metronome, hands and zoom sit behind the
 * "Настройки" button; open that sheet when it is there.
 *
 * @param {import("@playwright/test").Page} page
 */
export async function openPracticeSettings(page) {
  const button = page.locator("#practiceSettingsButton");
  if ((await button.isVisible()) && (await button.getAttribute("aria-expanded")) !== "true") {
    await button.click();
  }
}

/**
 * Open the side panel on one of its tabs: "practice", "song" or "files".
 *
 * @param {import("@playwright/test").Page} page
 * @param {"practice"|"song"|"files"} tab
 */
export async function openPanelTab(page, tab) {
  await openSidebar(page);
  const id = { practice: "#tabPractice", song: "#tabSong", files: "#tabFiles" }[tab];
  await page.locator(id).click();
  await expect(page.locator(id)).toHaveAttribute("aria-selected", "true");
}

/** The legacy toolbar and canvas snapshots belong to the classic workspace. */
export async function classicWorkspace({ page }) {
  await page.addInitScript(() => {
    localStorage.setItem("piano-trainer:motion", JSON.stringify({ enabled: false }));
  });
}
