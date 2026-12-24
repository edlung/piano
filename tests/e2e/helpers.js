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

/**
 * Press keys in time with the music, by its own clock.  The sound may start a
 * second after the button, and a click sent from outside comes late on a busy
 * machine: neither may turn into a mistake of the player.
 *
 * @param {import("@playwright/test").Page} page
 * @param {any[][]} steps pairs: beats since the first one, and the keys
 * @param {import("@playwright/test").Locator} [trigger] the button that starts the music
 * @returns {Promise<boolean>} whether a count-in was heard before the first key
 */
export async function playInTime(page, steps, trigger) {
  return (trigger ?? page.locator("body")).evaluate(async (element, { steps, click }) => {
    const { beat } = /** @type {any} */ (window).__PIANO_TRAINER_TEST__;
    if (click) /** @type {HTMLElement} */ (element).click();
    let countIn = false;
    for (const [at, keys] of steps) {
      const limit = performance.now() + 20000;
      for (let now = beat(); now < at; now = beat()) {
        if (now < -0.05 && now > -Infinity) countIn = true;
        if (performance.now() > limit) throw Error("The music did not reach beat " + at);
        await new Promise((next) => setTimeout(next, 4));
      }
      for (const pitch of keys) {
        const key = document.querySelector('.key[data-pitch="' + pitch + '"]');
        for (const type of ["pointerdown", "pointerup"]) {
          key?.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: pitch }));
        }
      }
    }
    return countIn;
  }, { steps, click: Boolean(trigger) });
}

/**
 * A MIDI file of quarter notes, one after another, for tests that need a piece
 * short enough to be played to its end.
 *
 * @param {string} name
 * @param {number[]} [notes]
 * @param {number} [perMinute]
 */
export function shortPiece(name, notes = [60, 62, 64, 65], perMinute = 120) {
  return chords(name, notes.map((pitch) => [pitch]), perMinute);
}

/** The same with several keys at once. @param {string} name @param {number[][]} steps */
export function chords(name, steps, perMinute = 60) {
  const quarter = Math.round(60e6 / perMinute);
  const track = steps.flatMap((keys) => [
    ...keys.flatMap((pitch) => [0, 0x90, pitch, 80]),
    ...keys.flatMap((pitch, i) => [...(i ? [0] : [0x83, 0x60]), 0x80, pitch, 0]),
  ]);
  const body = [0, 0xff, 0x51, 3, quarter >> 16, (quarter >> 8) & 255, quarter & 255, ...track, 0, 0xff, 0x2f, 0];
  const bytes = [
    ...Buffer.from("MThd"), 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0,
    ...Buffer.from("MTrk"), 0, 0, body.length >> 8, body.length & 255, ...body,
  ];
  return { name, mimeType: "audio/midi", buffer: Buffer.from(bytes) };
}
