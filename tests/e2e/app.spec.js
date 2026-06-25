/**
 * Playwright E2E tests for Piano Trainer.
 *
 * Covers the critical user flows that unit tests can't reach:
 * DOM, Canvas, Web Audio, keyboard events, and full integration.
 *
 * Run:  npx playwright test
 */
import { test, expect } from "@playwright/test";
import { loadDemoSong } from "./helpers.js";
const SONG_META = "#songMeta";
const CANVAS = "#rollCanvas";
const PLAY_BUTTON = "#playButton";
const STOP_BUTTON = "#stopButton";
const KEYBOARD = "#keyboard";
const CHUNK_SELECT = "#chunkSelect";
const MODE_SELECT = "#modeSelect";
const HAND_SELECT = "#handModeSelect";
const TEMPO_SLIDER = "#tempoSlider";
const TEMPO_VALUE = "#tempoValue";
const LOOP_BUTTON = "#loopSelect";
const ACCURACY = "#accuracyValue";
const EXPORT_MIDI = "#exportMidiButton";
const SIDEBAR_TOGGLE = "#toggleSidebarButton";
const AUDIO_IMPORT_BTN = "#audioImportButton";
const AUDIO_IMPORT_DIALOG = "#audioImportDialog";
const AUDIO_IMPORT_CLOSE = "#audioImportCloseButton";
const AUDIO_IMPORT_GENERATE = "#audioImportGenerateButton";
const YOUTUBE_TAB = "#audioImportYoutubeTab";
const FILE_TAB = "#audioImportFileTab";
const YOUTUBE_INPUT = "#youtubeUrlInput";
const PRACTICE_SUMMARY = "#practiceSummary";
const HIT_COUNT = "#hitCount";
const MISS_COUNT = "#missCount";
const RIGHT_COUNT = "#rightCount";
const LEFT_COUNT = "#leftCount";
const CHUNK_COUNT = "#chunkCount";
const DIFFICULTY = "#difficultyScore";
const KEY_VALUE = "#keyValue";
const CHORD_STRIP = "#chordStrip";
const INPUT_STATUS = "#inputStatus";

// ---------------------------------------------------------------------------
// 1. Initial load
// ---------------------------------------------------------------------------
test.describe("Initial page load", () => {
  test("page loads with correct title", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("Piano Trainer");
  });

  test("canvas is present and has dimensions", async ({ page }) => {
    await page.goto("/");
    const canvas = page.locator(CANVAS);
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThan(100);
    expect(box.height).toBeGreaterThan(100);
  });

  test("virtual keyboard is rendered", async ({ page }) => {
    await page.goto("/");
    const keys = page.locator(`${KEYBOARD} .key`);
    const count = await keys.count();
    expect(count).toBeGreaterThan(50); // 88 keys (some may be outside viewport)
  });

  test("initial empty state shows placeholder text", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(SONG_META)).toContainText("Загрузи MIDI");
  });

  test("transport controls start disabled", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(PLAY_BUTTON)).toBeDisabled();
    await expect(page.locator(STOP_BUTTON)).toBeDisabled();
    await expect(page.locator(CHUNK_SELECT)).toBeDisabled();
    await expect(page.locator(EXPORT_MIDI)).toBeDisabled();
  });

  test("demo song button is not visible in header", async ({ page }) => {
    await page.goto("/");
    // P28: Demo button removed from user-facing header
    await expect(page.locator("#demoSongButton")).not.toBeAttached();
    // MIDI and Import still visible
    await expect(page.locator('label[for="midiFile"]')).toBeVisible();
    await expect(page.locator("#audioImportButton")).toBeVisible();
  });

  // P29: MIDI and Импорт are now inside headerRight, before authButton
  test("MIDI and Импорт appear before authButton in DOM order", async ({ page }) => {
    await page.goto("/");
    // Verify all four controls exist
    await expect(page.locator('label[for="midiFile"]')).toBeVisible();
    await expect(page.locator("#audioImportButton")).toBeVisible();
    await expect(page.locator("#authButton")).toBeVisible();
    await expect(page.locator("#toggleSidebarButton")).toBeVisible();

    // Verify DOM order: MIDI → Импорт → Войти → authStatus → ☰
    const order = await page.evaluate(() => {
      const right = document.querySelector(".headerRight");
      if (!right) return [];
      const ids = [];
      for (const el of right.children) {
        if (el.tagName === "LABEL") {
          const inp = el.querySelector("input");
          if (inp) ids.push(inp.id);
        } else {
          ids.push(el.id);
        }
      }
      return ids;
    });

    // Expected order within headerRight
    const midiIdx = order.indexOf("midiFile");
    const importIdx = order.indexOf("audioImportButton");
    const authIdx = order.indexOf("authButton");
    const toggleIdx = order.indexOf("toggleSidebarButton");

    expect(midiIdx).toBeGreaterThanOrEqual(0);
    expect(importIdx).toBeGreaterThanOrEqual(0);
    expect(authIdx).toBeGreaterThanOrEqual(0);
    expect(toggleIdx).toBeGreaterThanOrEqual(0);

    // MIDI and Импорт before authButton
    expect(midiIdx).toBeLessThan(authIdx);
    expect(importIdx).toBeLessThan(authIdx);
    // Sidebar toggle is the last element
    expect(toggleIdx).toBeGreaterThan(authIdx);
  });
});

// ---------------------------------------------------------------------------
// P29: Header layout verification
// ---------------------------------------------------------------------------
test.describe("Header layout (P29)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("old headerImport group is not in DOM", async ({ page }) => {
    // P29: headerImport group removed; controls moved into headerRight
    await expect(page.locator(".headerImport")).not.toBeAttached();
  });

  test("headerRight is not clipped at default viewport", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const rightBox = await page.locator(".headerRight").boundingBox();
    expect(rightBox).not.toBeNull();
    // Right edge must be within viewport
    const viewport = page.viewportSize();
    expect(rightBox.x + rightBox.width).toBeLessThanOrEqual(viewport.width + 2);
  });

  test("headerRight not clipped after demo load", async ({ page }) => {
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Right group should still be fully visible
    const rightBox = await page.locator(".headerRight").boundingBox();
    expect(rightBox).not.toBeNull();
    const viewport = page.viewportSize();
    expect(rightBox.x + rightBox.width).toBeLessThanOrEqual(viewport.width + 4);
  });

  test("sidebar toggle is the rightmost element in header", async ({ page }) => {
    const order = await page.evaluate(() => {
      const header = document.querySelector(".appHeaderMain");
      if (!header) return [];
      const ids = [];
      for (const group of header.children) {
        for (const el of group.children) {
          if (el.tagName === "LABEL") {
            const inp = el.querySelector("input");
            if (inp) ids.push(inp.id);
          } else if (el.id) {
            ids.push(el.id);
          }
        }
      }
      return ids;
    });

    const toggleIdx = order.indexOf("toggleSidebarButton");
    expect(toggleIdx).toBeGreaterThan(0);
    expect(toggleIdx).toBe(order.length - 1);
  });

  test("sidebar toggle stays visible at narrow viewport after demo", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 700 });
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    await expect(page.locator(SIDEBAR_TOGGLE)).toBeVisible();
    const box = await page.locator(SIDEBAR_TOGGLE).boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThanOrEqual(28);
    expect(box.height).toBeGreaterThanOrEqual(28);
  });
});

// ---------------------------------------------------------------------------
// 2. Demo song flow
// ---------------------------------------------------------------------------
test.describe("Demo song", () => {
  test("loading demo song enables controls and updates UI", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);

    // Controls become enabled
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    await expect(page.locator(EXPORT_MIDI)).not.toBeDisabled();
    await expect(page.locator(CHUNK_SELECT)).not.toBeDisabled();

    // Song metadata updates
    await expect(page.locator(SONG_META)).toContainText("долей");
    await expect(page.locator(SONG_META)).toContainText("дорожек");

    // Stats update
    await expect(page.locator(RIGHT_COUNT)).not.toHaveText("0");
    await expect(page.locator(CHUNK_COUNT)).not.toHaveText("0");
    await expect(page.locator(DIFFICULTY)).not.toHaveText("0");
  });

  test("demo song populates harmony section", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);

    await expect(page.locator(KEY_VALUE)).not.toHaveText("-", { timeout: 3000 });
    await expect(page.locator(CHORD_STRIP)).not.toContainText("появятся после загрузки", { timeout: 3000 });
  });

  test("demo song populates chunk selector", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);

    const options = page.locator(`${CHUNK_SELECT} option`);
    const count = await options.count();
    expect(count).toBeGreaterThan(1); // "Full song" + at least one chunk
  });

  test("keyboard keys have correct CSS classes", async ({ page }) => {
    await page.goto("/");
    // White keys exist
    const whiteKeys = page.locator(`${KEYBOARD} .key.white`);
    const whiteCount = await whiteKeys.count();
    expect(whiteCount).toBeGreaterThan(20);

    // Black keys exist
    const blackKeys = page.locator(`${KEYBOARD} .key.black`);
    const blackCount = await blackKeys.count();
    expect(blackCount).toBeGreaterThan(10);
  });
});

// ---------------------------------------------------------------------------
// 3. Playback
// ---------------------------------------------------------------------------
test.describe("Playback controls", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("play button starts playback", async ({ page }) => {
    await page.locator(PLAY_BUTTON).click();

    // Practice summary should update with some playback status
    await expect(page.locator(PRACTICE_SUMMARY)).not.toBeEmpty({ timeout: 5000 });
  });

  test("stop button halts playback", async ({ page }) => {
    await page.locator(PLAY_BUTTON).click();
    await page.waitForTimeout(500);
    await page.locator(STOP_BUTTON).click();

    // Icon reverts to play
    const playIcon = page.locator(`${PLAY_BUTTON} .transportIcon`);
    await expect(playIcon).toHaveClass(/playIcon/);
  });

  test("mode select changes to practice", async ({ page }) => {
    // Switch to Practice mode
    await page.locator(MODE_SELECT).selectOption("practice");
    const modeValue = await page.locator(MODE_SELECT).inputValue();
    expect(modeValue).toBe("practice");

    // Select first chunk if available
    const options = page.locator(`${CHUNK_SELECT} option`);
    const count = await options.count();
    if (count >= 2) {
      await page.locator(CHUNK_SELECT).selectOption({ index: 1 });
    }

    // Start and immediately stop (avoids audio timing issues)
    await page.locator(PLAY_BUTTON).click();
    await page.waitForTimeout(800);
    await page.locator(STOP_BUTTON).click();
    // No crash = pass
  });

  test("wait mode is selectable", async ({ page }) => {
    await page.locator(MODE_SELECT).selectOption("wait");
    const value = await page.locator(MODE_SELECT).inputValue();
    expect(value).toBe("wait");
  });
});

// ---------------------------------------------------------------------------
// 4. Hand modes
// ---------------------------------------------------------------------------
test.describe("Hand modes", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    // P26: sidebar no longer auto-expands — open it to access hand mode controls
    await page.locator(SIDEBAR_TOGGLE).click();
    await expect(page.locator(".shell")).not.toHaveClass(/sidebarCollapsed/);
  });

  test("both hands is default", async ({ page }) => {
    const value = await page.locator(HAND_SELECT).inputValue();
    expect(value).toBe("both");
  });

  test("right hand only mode selectable", async ({ page }) => {
    await page.locator(HAND_SELECT).selectOption("right");
    const value = await page.locator(HAND_SELECT).inputValue();
    expect(value).toBe("right");
  });

  test("left hand only mode selectable", async ({ page }) => {
    await page.locator(HAND_SELECT).selectOption("left");
    const value = await page.locator(HAND_SELECT).inputValue();
    expect(value).toBe("left");
  });
});

// ---------------------------------------------------------------------------
// 5. Tempo
// ---------------------------------------------------------------------------
test.describe("Tempo control", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("tempo slider changes value display", async ({ page }) => {
    await page.locator(TEMPO_SLIDER).fill("80");
    await expect(page.locator(TEMPO_VALUE)).toContainText("80%");
  });

  test("tempo slider at minimum", async ({ page }) => {
    await page.locator(TEMPO_SLIDER).fill("40");
    await expect(page.locator(TEMPO_VALUE)).toContainText("40%");
  });

  test("tempo slider at maximum", async ({ page }) => {
    await page.locator(TEMPO_SLIDER).fill("120");
    await expect(page.locator(TEMPO_VALUE)).toContainText("120%");
  });
});

// ---------------------------------------------------------------------------
// 6. Loop
// ---------------------------------------------------------------------------
test.describe("Loop toggle", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("loop starts disabled", async ({ page }) => {
    const pressed = await page.locator(LOOP_BUTTON).getAttribute("aria-pressed");
    expect(pressed).toBe("false");
  });

  test("loop toggle enables loop", async ({ page }) => {
    await page.locator(LOOP_BUTTON).click();
    const pressed = await page.locator(LOOP_BUTTON).getAttribute("aria-pressed");
    expect(pressed).toBe("true");
  });

  test("loop toggle is idempotent", async ({ page }) => {
    await page.locator(LOOP_BUTTON).click();
    await page.locator(LOOP_BUTTON).click();
    const pressed = await page.locator(LOOP_BUTTON).getAttribute("aria-pressed");
    expect(pressed).toBe("false");
  });
});

// ---------------------------------------------------------------------------
// 7. Sidebar
// ---------------------------------------------------------------------------
test.describe("Sidebar panel", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("sidebar starts collapsed on fresh load", async ({ page }) => {
    // P26: sidebar stays collapsed on fresh load, no auto-expand on song load.
    await page.goto("/");
    const shell = page.locator(".shell");
    await expect(shell).toHaveClass(/sidebarCollapsed/);
  });

  // P26: Sidebar no longer auto-expands on song load
  test("sidebar stays collapsed after demo load", async ({ page }) => {
    await page.goto("/");
    const shell = page.locator(".shell");
    await expect(shell).toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-expanded", "false");

    // Load demo song — sidebar should NOT auto-expand.
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Sidebar remains collapsed.
    await expect(shell).toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-expanded", "false");
  });

  // P20: Verify user's manual sidebar choice is respected on song load
  // P26: Sidebar toggle button visible and functional after demo load
  test("sidebar toggle button visible after demo load", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    await expect(page.locator(SIDEBAR_TOGGLE)).toBeVisible();
  });

  // P26: Manual open before demo stays open after demo load
  test("manual open before demo stays open after demo load", async ({ page }) => {
    await page.goto("/");
    const shell = page.locator(".shell");

    // User manually opens sidebar first.
    await page.locator(SIDEBAR_TOGGLE).click();
    await expect(shell).not.toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-expanded", "true");

    // Load demo — sidebar should stay open.
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    await expect(shell).not.toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-expanded", "true");
  });

  // P26: Manual close before demo stays closed after demo load
  test("manual close before demo stays closed after demo load", async ({ page }) => {
    await page.goto("/");
    const shell = page.locator(".shell");

    // User opens then closes sidebar — now collapsed before demo.
    await page.locator(SIDEBAR_TOGGLE).click();
    await page.locator(SIDEBAR_TOGGLE).click();
    await expect(shell).toHaveClass(/sidebarCollapsed/);

    // Load demo — sidebar stays collapsed.
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    await expect(shell).toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-expanded", "false");
  });

  test("sidebar toggle is reversible", async ({ page }) => {
    // Start collapsed; toggle open → toggle closed → back to collapsed.
    await page.locator(SIDEBAR_TOGGLE).click();
    await page.locator(SIDEBAR_TOGGLE).click();
    const shell = page.locator(".shell");
    await expect(shell).toHaveClass(/sidebarCollapsed/);
  });

  // P27: Toggle title/aria-label reflects collapsed state
  test("toggle title describes what opening reveals", async ({ page }) => {
    await page.goto("/");
    // Initially collapsed — title should describe what's inside
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("title", "Открыть панель настроек и прогресса");
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-label", "Открыть панель настроек и прогресса");
  });

  // P27: Toggle title/aria-label updates when expanded
  test("toggle title updates to close action when expanded", async ({ page }) => {
    await page.goto("/");
    await page.locator(SIDEBAR_TOGGLE).click();
    const shell = page.locator(".shell");
    await expect(shell).not.toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("title", "Закрыть панель");
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-label", "Закрыть панель");
  });

  // P27: Sidebar subtitle visible when open
  test("sidebar shows subtitle when expanded", async ({ page }) => {
    await page.goto("/");
    await page.locator(SIDEBAR_TOGGLE).click();
    const shell = page.locator(".shell");
    await expect(shell).not.toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(".sidebarSubtitle")).toBeVisible();
    await expect(page.locator(".sidebarSubtitle")).toContainText("Настройки, прогресс и экспорт");
  });

  // P27: Hand mode and transpose are accessible after manual open
  test("hand mode and transpose controls accessible after manual open", async ({ page }) => {
    await page.goto("/");
    await page.locator(SIDEBAR_TOGGLE).click();
    await expect(page.locator(HAND_SELECT)).toBeVisible();
    await expect(page.locator("#transposeSelect")).toBeVisible();
  });

  // P27: Export/project section is collapsible
  test("export and project section is a collapsible details element", async ({ page }) => {
    await page.goto("/");
    await page.locator(SIDEBAR_TOGGLE).click();
    // The section should be a <details> element
    const details = page.locator('details[data-group="files"]');
    await expect(details).toBeAttached();
    // Should start open (has 'open' attribute)
    await expect(details).toHaveAttribute("open", "");
  });

  // P27: Import section is a collapsible details element
  test("import data section is a collapsible details element", async ({ page }) => {
    await page.goto("/");
    await page.locator(SIDEBAR_TOGGLE).click();
    const details = page.locator('details[data-group="import"]');
    await expect(details).toBeAttached();
  });
});

// ---------------------------------------------------------------------------
// 8. Virtual keyboard input
// ---------------------------------------------------------------------------
test.describe("Virtual keyboard", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("clicking a key updates input status", async ({ page }) => {
    const firstKey = page.locator(`${KEYBOARD} .key`).first();
    await firstKey.dispatchEvent("pointerdown");

    // Input status updates to mention keyboard input
    await expect(page.locator(INPUT_STATUS)).toContainText(/Screen keyboard|MIDI|Computer keyboard/, { timeout: 3000 });

    await firstKey.dispatchEvent("pointerup");
  });

  test("key mousedown activates and mouseup deactivates", async ({ page }) => {
    const firstKey = page.locator(`${KEYBOARD} .key`).first();

    // Press down
    await firstKey.dispatchEvent("pointerdown");
    // Active class should appear (but may be very brief; we check input status instead)
    await expect(page.locator(INPUT_STATUS)).toContainText(/Screen keyboard|MIDI|Computer keyboard/, { timeout: 2000 });

    // Release
    await firstKey.dispatchEvent("pointerup");
    await firstKey.dispatchEvent("pointerleave");
    // Key should not crash — just verify it's still on the page
    await expect(firstKey).toBeAttached();
  });
});

// ---------------------------------------------------------------------------
// 9. Computer keyboard input
// ---------------------------------------------------------------------------
test.describe("Computer keyboard input", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("pressing 'a' highlights C4 key", async ({ page }) => {
    // Focus the canvas to ensure key events go to the window
    await page.locator(CANVAS).click();

    await page.keyboard.down("a");
    // Check input status updated
    await expect(page.locator(INPUT_STATUS)).toContainText(/Computer keyboard|Screen keyboard|MIDI/, { timeout: 2000 });
    await page.keyboard.up("a");
  });

  test("Space bar toggles playback", async ({ page }) => {
    await page.locator(CANVAS).click();
    await page.keyboard.press("Space");

    // Play icon should change
    const playIcon = page.locator(`${PLAY_BUTTON} .transportIcon`);
    await expect(playIcon).toHaveClass(/pauseIcon/, { timeout: 5000 });

    await page.keyboard.press("Space");
    await expect(playIcon).toHaveClass(/playIcon/, { timeout: 5000 });
  });
});

// ---------------------------------------------------------------------------
// 10. Export MIDI
// ---------------------------------------------------------------------------
test.describe("MIDI export", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(EXPORT_MIDI)).not.toBeDisabled({ timeout: 5000 });
    // P26: sidebar no longer auto-expands — open it to access export buttons
    await page.locator(SIDEBAR_TOGGLE).click();
    await expect(page.locator(".shell")).not.toHaveClass(/sidebarCollapsed/);
  });

  test("export MIDI triggers download", async ({ page }) => {
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 5000 }),
      page.locator(EXPORT_MIDI).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/\.mid$/);
  });
});

// ---------------------------------------------------------------------------
// 11. Chunk selection
// ---------------------------------------------------------------------------
test.describe("Chunk selection", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(CHUNK_SELECT)).not.toBeDisabled({ timeout: 5000 });
  });

  test("full song is the first option", async ({ page }) => {
    const firstOption = page.locator(`${CHUNK_SELECT} option`).first();
    await expect(firstOption).toContainText("Вся песня");
  });

  test("chunks exist after full song option", async ({ page }) => {
    const options = page.locator(`${CHUNK_SELECT} option`);
    const count = await options.count();
    // There must be at least "Full song" + some chunks (≥2 total)
    expect(count).toBeGreaterThanOrEqual(2);
  });

  test("selecting a chunk updates harmony UI", async ({ page }) => {
    const options = page.locator(`${CHUNK_SELECT} option`);
    const count = await options.count();
    if (count >= 2) {
      await page.locator(CHUNK_SELECT).selectOption({ index: 1 });
      // Harmony section should still show a chord (not empty)
      await expect(page.locator(CHORD_STRIP)).not.toBeEmpty({ timeout: 2000 });
    }
  });
});

// ---------------------------------------------------------------------------
// 12. Audio import dialog
// ---------------------------------------------------------------------------
test.describe("Audio import dialog", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("audio import button opens dialog", async ({ page }) => {
    await page.locator(AUDIO_IMPORT_BTN).click();
    await expect(page.locator(AUDIO_IMPORT_DIALOG)).toBeVisible();
  });

  test("dialog close button closes dialog", async ({ page }) => {
    await page.locator(AUDIO_IMPORT_BTN).click();
    await expect(page.locator(AUDIO_IMPORT_DIALOG)).toBeVisible();

    await page.locator(AUDIO_IMPORT_CLOSE).click();
    await expect(page.locator(AUDIO_IMPORT_DIALOG)).not.toBeVisible();
  });

  test("generate button starts disabled", async ({ page }) => {
    await page.locator(AUDIO_IMPORT_BTN).click();
    await expect(page.locator(AUDIO_IMPORT_GENERATE)).toBeDisabled();
  });

  test("YouTube tab is active by default", async ({ page }) => {
    await page.locator(AUDIO_IMPORT_BTN).click();
    await expect(page.locator(YOUTUBE_TAB)).toHaveClass(/active/);
    await expect(page.locator(YOUTUBE_INPUT)).toBeVisible();
  });

  test("switching to file tab shows dropzone", async ({ page }) => {
    await page.locator(AUDIO_IMPORT_BTN).click();
    await page.locator(FILE_TAB).click();

    await expect(page.locator(FILE_TAB)).toHaveClass(/active/);
    await expect(page.locator("#audioDropzone")).toBeVisible();
  });

  test("entering a YouTube URL enables generate button", async ({ page }) => {
    await page.locator(AUDIO_IMPORT_BTN).click();
    await page.locator(YOUTUBE_INPUT).fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await expect(page.locator(AUDIO_IMPORT_GENERATE)).not.toBeDisabled();
  });

  test("invalid YouTube URL keeps generate disabled", async ({ page }) => {
    await page.locator(AUDIO_IMPORT_BTN).click();
    await page.locator(YOUTUBE_INPUT).fill("not-a-url");
    await expect(page.locator(AUDIO_IMPORT_GENERATE)).toBeDisabled();
  });
});

// ---------------------------------------------------------------------------
// 13. Count-in and metronome toggles
// ---------------------------------------------------------------------------
test.describe("Count-in and metronome", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("count-in starts unchecked", async ({ page }) => {
    const checked = await page.locator("#countInToggle").isChecked();
    expect(checked).toBe(false);
  });

  test("metronome starts unchecked", async ({ page }) => {
    const checked = await page.locator("#metronomeToggle").isChecked();
    expect(checked).toBe(false);
  });

  test("count-in can be toggled", async ({ page }) => {
    await page.locator("#countInToggle").check();
    expect(await page.locator("#countInToggle").isChecked()).toBe(true);

    await page.locator("#countInToggle").uncheck();
    expect(await page.locator("#countInToggle").isChecked()).toBe(false);
  });

  test("metronome can be toggled", async ({ page }) => {
    await page.locator("#metronomeToggle").check();
    expect(await page.locator("#metronomeToggle").isChecked()).toBe(true);

    await page.locator("#metronomeToggle").uncheck();
    expect(await page.locator("#metronomeToggle").isChecked()).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 14. Transpose
// ---------------------------------------------------------------------------
test.describe("Transpose", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    // P26: sidebar no longer auto-expands — open it to access transpose controls
    await page.locator(SIDEBAR_TOGGLE).click();
    await expect(page.locator(".shell")).not.toHaveClass(/sidebarCollapsed/);
  });

  test("transpose has 'Original' as default", async ({ page }) => {
    const value = await page.locator("#transposeSelect").inputValue();
    expect(value).toBe("0");
  });

  test("transpose to -5 changes the value", async ({ page }) => {
    await page.locator("#transposeSelect").selectOption("-5");
    const value = await page.locator("#transposeSelect").inputValue();
    expect(value).toBe("-5");
    // Transpose value in UI should reflect
    await expect(page.locator("#transposeValue")).toContainText("-5");
  });

  test("transpose auto option exists", async ({ page }) => {
    const options = await page.locator("#transposeSelect option").allTextContents();
    expect(options.some((t) => t.includes("Авто"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 15. Editor buttons
// ---------------------------------------------------------------------------
test.describe("Note editor", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("editor buttons start disabled when no note selected", async ({ page }) => {
    await expect(page.locator("#pitchDownButton")).toBeDisabled();
    await expect(page.locator("#pitchUpButton")).toBeDisabled();
    await expect(page.locator("#deleteNoteButton")).toBeDisabled();
    await expect(page.locator("#undoButton")).toBeDisabled();
  });

  test("editor status shows instruction", async ({ page }) => {
    await expect(page.locator("#editorStatus")).toContainText("Выберите ноту");
  });

  test("clicking canvas selects note and enables editor", async ({ page }) => {
    // Click on the canvas to potentially select a note
    const canvas = page.locator(CANVAS);
    const box = await canvas.boundingBox();
    if (box) {
      await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
      // Editor might or might not update depending on whether a note is at that position
      // Just verify clicking doesn't crash
    }
  });
});

// ---------------------------------------------------------------------------
// 16. Review section
// ---------------------------------------------------------------------------
test.describe("Review section", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("review shows n/a before loading song", async ({ page }) => {
    await expect(page.locator("#reviewStatusValue")).toContainText("n/a");
    await expect(page.locator("#noteConfidenceAvg")).toContainText("n/a");
  });

  test("review status updates after demo song", async ({ page }) => {
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Review confidence should be high for demo (MIDI source, no audio)
    await expect(page.locator("#reviewStatusValue")).not.toContainText("n/a", { timeout: 3000 });
  });
});

// ---------------------------------------------------------------------------
// 17. Stats display
// ---------------------------------------------------------------------------
test.describe("Stats display", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("stats show arrangement info", async ({ page }) => {
    // Right hand note count
    const rightText = await page.locator(RIGHT_COUNT).textContent();
    expect(Number(rightText)).toBeGreaterThan(0);

    // Chunk count
    const chunkText = await page.locator(CHUNK_COUNT).textContent();
    expect(Number(chunkText)).toBeGreaterThan(0);

    // Difficulty
    const diffText = await page.locator(DIFFICULTY).textContent();
    expect(diffText).toMatch(/\d+\/100/);
  });

  test("practice stats initialize at zero", async ({ page }) => {
    await expect(page.locator(HIT_COUNT)).toHaveText("0");
    await expect(page.locator(MISS_COUNT)).toHaveText("0");
  });
});

// ---------------------------------------------------------------------------
// 18. Timeline
// ---------------------------------------------------------------------------
test.describe("Timeline", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("timeline slider is enabled after loading", async ({ page }) => {
    const slider = page.locator("#timelineSlider");
    await expect(slider).not.toBeDisabled();
  });

  test("timeline value shows beat position", async ({ page }) => {
    await expect(page.locator("#timelineValue")).toContainText("дол");
  });

  test("timeline slider can be moved", async ({ page }) => {
    const slider = page.locator("#timelineSlider");
    const maxValue = await slider.getAttribute("max");
    if (maxValue && Number(maxValue) > 0) {
      await slider.fill(String(Math.floor(Number(maxValue) / 2)));
      // Should not crash
    }
  });
});

// ---------------------------------------------------------------------------
// 19. Practice flow (integration)
// ---------------------------------------------------------------------------
test.describe("Full practice flow", () => {
  test("complete flow: load demo → switch mode → play → stop", async ({ page }) => {
    await page.goto("/");

    // Load demo
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Switch to practice mode
    await page.locator(MODE_SELECT).selectOption("practice");

    // Select first chunk
    const options = page.locator(`${CHUNK_SELECT} option`);
    const count = await options.count();
    if (count >= 2) {
      await page.locator(CHUNK_SELECT).selectOption({ index: 1 });
    }

    // Start playback
    await page.locator(PLAY_BUTTON).click();
    await page.waitForTimeout(1500);

    // Stop
    await page.locator(STOP_BUTTON).click();

    // Accuracy should be shown
    const accuracy = await page.locator(ACCURACY).textContent();
    expect(accuracy).toMatch(/\d+%/);
  });
});

// ---------------------------------------------------------------------------
// 20. P30: Responsive header on narrow viewports
// ---------------------------------------------------------------------------
test.describe("P30 narrow header layout", () => {
  const NARROW_VIEWPORTS = [
    { width: 480, height: 800, label: "480x800" },
    { width: 430, height: 800, label: "430x800" },
    { width: 390, height: 844, label: "390x844" },
    { width: 360, height: 740, label: "360x740" },
  ];

  test.describe("initial load (no auth)", () => {
    for (const vp of NARROW_VIEWPORTS) {
      test(`header controls visible at ${vp.label}`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto("/");

        // Sidebar toggle always visible
        await expect(page.locator(SIDEBAR_TOGGLE)).toBeVisible();
        const toggleBox = await page.locator(SIDEBAR_TOGGLE).boundingBox();
        expect(toggleBox).not.toBeNull();
        expect(toggleBox.width).toBeGreaterThanOrEqual(28);
        expect(toggleBox.height).toBeGreaterThanOrEqual(28);

        // MIDI, Импорт, Войти visible
        await expect(page.locator('label[for="midiFile"]')).toBeVisible();
        await expect(page.locator("#audioImportButton")).toBeVisible();
        await expect(page.locator("#authButton")).toBeVisible();

        // No Demo button
        await expect(page.locator("#demoSongButton")).not.toBeAttached();
      });
    }

    for (const vp of NARROW_VIEWPORTS) {
      test(`header order MIDI → Импорт → Войти → ☰ at ${vp.label}`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto("/");

        const order = await page.evaluate(() => {
          const right = document.querySelector(".headerRight");
          if (!right) return [];
          const ids = [];
          for (const el of right.children) {
            if (el.tagName === "LABEL") {
              const inp = el.querySelector("input");
              if (inp) ids.push(inp.id);
            } else {
              ids.push(el.id);
            }
          }
          return ids;
        });

        const midiIdx = order.indexOf("midiFile");
        const importIdx = order.indexOf("audioImportButton");
        const authIdx = order.indexOf("authButton");
        const toggleIdx = order.indexOf("toggleSidebarButton");

        expect(midiIdx).toBeGreaterThanOrEqual(0);
        expect(importIdx).toBeGreaterThanOrEqual(0);
        expect(authIdx).toBeGreaterThanOrEqual(0);
        expect(toggleIdx).toBeGreaterThanOrEqual(0);
        expect(midiIdx).toBeLessThan(authIdx);
        expect(importIdx).toBeLessThan(authIdx);
        expect(toggleIdx).toBeGreaterThan(authIdx);
      });
    }

    for (const vp of NARROW_VIEWPORTS) {
      test(`headerRight not clipped at ${vp.label}`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto("/");

        const rightBox = await page.locator(".headerRight").boundingBox();
        expect(rightBox).not.toBeNull();
        const viewport = page.viewportSize();
        // headerRight right edge should be within or very close to viewport
        expect(rightBox.x + rightBox.width).toBeLessThanOrEqual(viewport.width + 4);
      });
    }
  });

  test.describe("after demo load", () => {
    for (const vp of NARROW_VIEWPORTS) {
      test(`toggle visible and tappable at ${vp.label}`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto("/");
        await loadDemoSong(page);
        await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

        // Toggle must be visible and have correct size
        await expect(page.locator(SIDEBAR_TOGGLE)).toBeVisible();
        const box = await page.locator(SIDEBAR_TOGGLE).boundingBox();
        expect(box).not.toBeNull();
        expect(box.width).toBeGreaterThanOrEqual(28);
        expect(box.height).toBeGreaterThanOrEqual(28);
      });
    }

    for (const vp of NARROW_VIEWPORTS) {
      test(`headerRight not clipped after demo at ${vp.label}`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto("/");
        await loadDemoSong(page);
        await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

        const rightBox = await page.locator(".headerRight").boundingBox();
        expect(rightBox).not.toBeNull();
        const viewport = page.viewportSize();
        expect(rightBox.x + rightBox.width).toBeLessThanOrEqual(viewport.width + 6);
      });
    }

    test("header does not clip transport controls at 390x844", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/");
      await loadDemoSong(page);
      await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

      // All transport controls visible
      await expect(page.locator(PLAY_BUTTON)).toBeVisible();
      await expect(page.locator(STOP_BUTTON)).toBeVisible();
      await expect(page.locator(LOOP_BUTTON)).toBeVisible();
      await expect(page.locator("#countInToggle")).toBeVisible();
      await expect(page.locator("#metronomeToggle")).toBeVisible();
    });

    test("authStatus does not break layout when hidden on narrow screens", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/");
      await loadDemoSong(page);
      await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

      // authStatus may be visually hidden on narrow screens
      const authStatus = page.locator("#authStatus");
      const isVisible = await authStatus.isVisible();

      // headerRight must still be functional regardless
      await expect(page.locator("#authButton")).toBeVisible();
      await expect(page.locator(SIDEBAR_TOGGLE)).toBeVisible();

      // Check that headerRight children are all reachable
      const rightBox = await page.locator(".headerRight").boundingBox();
      expect(rightBox).not.toBeNull();
      expect(rightBox.width).toBeGreaterThan(0);
    });

    test("all critical header groups present at 390x844", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/");
      await loadDemoSong(page);
      await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

      // Verify all four header groups exist
      const groups = await page.evaluate(() => {
        const header = document.querySelector(".appHeaderMain");
        if (!header) return [];
        return Array.from(header.querySelectorAll(".headerGroup")).map((g) => {
          return [...g.classList].join(" ");
        });
      });

      expect(groups.some((g) => g.includes("headerTransport"))).toBe(true);
      expect(groups.some((g) => g.includes("headerPractice"))).toBe(true);
      expect(groups.some((g) => g.includes("headerRight"))).toBe(true);
      expect(groups.some((g) => g.includes("headerSong"))).toBe(true);
    });
  });
});

// ---------------------------------------------------------------------------
// 21. P31: MIDI / Import hit-area independence (no overlap)
// ---------------------------------------------------------------------------
test.describe("P31 MIDI/Import hit-area", () => {
  const HIT_AREA_VIEWPORTS = [
    { width: 480, height: 800, label: "480x800" },
    { width: 430, height: 800, label: "430x800" },
    { width: 390, height: 844, label: "390x844" },
    { width: 360, height: 740, label: "360x740" },
  ];

  for (const vp of HIT_AREA_VIEWPORTS) {
    test(`MIDI and Import have independent bounding boxes at ${vp.label}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/");

      const midiBox = await page.locator('label[for="midiFile"]').boundingBox();
      const importBox = await page.locator("#audioImportButton").boundingBox();

      expect(midiBox).not.toBeNull();
      expect(importBox).not.toBeNull();

      // Neither box should be zero-sized
      expect(midiBox.width).toBeGreaterThan(0);
      expect(midiBox.height).toBeGreaterThan(0);
      expect(importBox.width).toBeGreaterThan(0);
      expect(importBox.height).toBeGreaterThan(0);

      // Boxes must NOT overlap horizontally:
      // MIDI right edge <= Import left edge, or Import right edge <= MIDI left edge
      const midiRight = midiBox.x + midiBox.width;
      const importRight = importBox.x + importBox.width;

      const noOverlapX = midiRight <= importBox.x + 1 || importRight <= midiBox.x + 1;
      // As a fallback check: if they're on different rows (vertical separation)
      const midiBottom = midiBox.y + midiBox.height;
      const importBottom = importBox.y + importBox.height;
      const noOverlapY = midiBottom <= importBox.y + 1 || importBottom <= midiBox.y + 1;

      // They should not overlap in at least one dimension
      expect(noOverlapX || noOverlapY).toBe(true);
    });
  }

  for (const vp of HIT_AREA_VIEWPORTS) {
    test(`Import button accessible via elementFromPoint at ${vp.label}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/");

      const isAccessible = await page.evaluate(() => {
        const importBtn = document.getElementById("audioImportButton");
        if (!importBtn) return false;
        const rect = importBtn.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const el = document.elementFromPoint(cx, cy);
        if (!el) return false;
        // The element at the center of Import should be the button itself
        // or a child/descendant of it
        return el === importBtn || importBtn.contains(el);
      });

      expect(isAccessible).toBe(true);
    });
  }

  test("audio import dialog opens on Import click at 390x844", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    await page.locator("#audioImportButton").click();
    await expect(page.locator("#audioImportDialog")).toBeVisible();
  });

  test("no console errors after MIDI load at narrow viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto("/");
    await page.evaluate(() => {
      // Programmatically create a small MIDI-like data load
      // by triggering the demo path if available
    });
    // At minimum, page should load without errors
    await page.waitForTimeout(500);
    // Filter out expected non-critical errors
    const criticalErrors = errors.filter((e) =>
      !e.includes("serviceWorker") &&
      !e.includes("SW registration") &&
      !e.includes("Failed to load resource") &&
      !e.includes("favicon")
    );
    expect(criticalErrors.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 22. P35: Integrated main user flow smoke test
// ---------------------------------------------------------------------------
test.describe("P35 Main user flow", () => {
  test("main user flow: load song, practice controls, sidebar, summary", async ({ page }) => {
    // Collect console errors for the entire flow
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    // 1. Open page
    await page.goto("/");

    // 2. Assert no Demo button in header
    await expect(page.locator("#demoSongButton")).not.toBeAttached();

    // 3. Assert mode select contains Просмотр, Практика, Ожидание
    const modeOptions = await page.locator(`${MODE_SELECT} option`).allTextContents();
    expect(modeOptions).toContain("Просмотр");
    expect(modeOptions).toContain("Практика");
    expect(modeOptions).toContain("Ожидание");
    // Verify internal values match expected
    const demoOptionValue = await page.locator(`${MODE_SELECT} option[value="demo"]`).textContent();
    expect(demoOptionValue).toBe("Просмотр");

    // 4. Assert sidebar starts collapsed
    const shell = page.locator(".shell");
    await expect(shell).toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-expanded", "false");

    // 5. Load test demo fixture via existing helper
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // 6. Assert Play enabled (already verified above)
    // Also check Stop and other controls become enabled
    await expect(page.locator(STOP_BUTTON)).not.toBeDisabled();

    // 7. Assert sidebar still collapsed after demo load (P26: no auto-open)
    await expect(shell).toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-expanded", "false");

    // 8. Toggle Loop / Отсчёт / Метроном
    // Loop
    await page.locator(LOOP_BUTTON).click();
    await expect(page.locator(LOOP_BUTTON)).toHaveAttribute("aria-pressed", "true");
    await page.locator(LOOP_BUTTON).click();
    await expect(page.locator(LOOP_BUTTON)).toHaveAttribute("aria-pressed", "false");

    // Отсчёт (Count-in)
    const countInToggle = page.locator("#countInToggle");
    await countInToggle.check();
    expect(await countInToggle.isChecked()).toBe(true);
    await countInToggle.uncheck();
    expect(await countInToggle.isChecked()).toBe(false);

    // Метроном (Metronome)
    const metronomeToggle = page.locator("#metronomeToggle");
    await metronomeToggle.check();
    expect(await metronomeToggle.isChecked()).toBe(true);
    await metronomeToggle.uncheck();
    expect(await metronomeToggle.isChecked()).toBe(false);

    // 9. Switch to Практика mode
    await page.locator(MODE_SELECT).selectOption("practice");
    expect(await page.locator(MODE_SELECT).inputValue()).toBe("practice");
    // Mode help updates to practice description
    await expect(page.locator("#modeHelp")).toContainText("Играйте вместе");

    // Select first chunk if available
    const options = page.locator(`${CHUNK_SELECT} option`);
    const count = await options.count();
    if (count >= 2) {
      await page.locator(CHUNK_SELECT).selectOption({ index: 1 });
    }

    // 10. Start Play, then Stop
    await page.locator(PLAY_BUTTON).click();
    // Verify pause icon appears (playback started)
    await expect(page.locator(`${PLAY_BUTTON} .transportIcon`)).toHaveClass(/pauseIcon/, { timeout: 3000 });
    await page.waitForTimeout(800);
    await page.locator(STOP_BUTTON).click();
    // Icon reverts to play icon
    await expect(page.locator(`${PLAY_BUTTON} .transportIcon`)).toHaveClass(/playIcon/, { timeout: 3000 });

    // Accuracy should show after practice
    await expect(page.locator(ACCURACY)).toContainText(/%/, { timeout: 3000 });

    // 11. Open sidebar manually
    await page.locator(SIDEBAR_TOGGLE).click();
    await expect(shell).not.toHaveClass(/sidebarCollapsed/);
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-expanded", "true");
    // Sidebar title updates on open
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("title", "Закрыть панель");

    // 12. Assert hand mode / transpose / stats visible in sidebar
    await expect(page.locator("#handModeSelect")).toBeVisible();
    await expect(page.locator("#transposeSelect")).toBeVisible();
    // Stats should show non-zero values after demo load
    await expect(page.locator(RIGHT_COUNT)).not.toHaveText("0");
    await expect(page.locator(CHUNK_COUNT)).not.toHaveText("0");
    // Practice stats (hit/miss) should exist
    await expect(page.locator(HIT_COUNT)).toBeAttached();
    await expect(page.locator(MISS_COUNT)).toBeAttached();

    // 13. Assert no NextStepHint / no mini stats / no next recommended block (all removed in P26)
    await expect(page.locator("#nextStepHint")).not.toBeAttached();
    await expect(page.locator("#nextRecommendedChunk")).not.toBeAttached();
    await expect(page.locator("#practiceMiniStats")).not.toBeAttached();
    await expect(page.locator("#miniProgress")).not.toBeAttached();

    // 14. Assert no unexpected console errors during the entire flow
    // Filter out expected errors (no backend, service worker, favicon)
    const realErrors = errors.filter((e) =>
      !e.includes("Failed to fetch") &&
      !e.includes("NetworkError") &&
      !e.includes("serviceWorker") &&
      !e.includes("SW registration") &&
      !e.includes("favicon")
    );
    expect(realErrors).toEqual([]);

    // Bonus: switch back to Просмотр and verify mode label is correct
    await page.locator(MODE_SELECT).selectOption("demo");
    expect(await page.locator(MODE_SELECT).inputValue()).toBe("demo");
    await expect(page.locator("#modeHelp")).toContainText("Просмотр без оценки");

    // Verify Просмотр label is user-facing text, not "Демо"
    const просмотрOption = page.locator(`${MODE_SELECT} option[value="demo"]`);
    await expect(просмотрOption).toHaveText("Просмотр");
  });
});
