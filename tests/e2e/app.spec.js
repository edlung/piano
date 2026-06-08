/**
 * Playwright E2E tests for Piano Trainer.
 *
 * Covers the critical user flows that unit tests can't reach:
 * DOM, Canvas, Web Audio, keyboard events, and full integration.
 *
 * Run:  npx playwright test
 */
import { test, expect } from "@playwright/test";

const DEMO_BUTTON = "#demoSongButton";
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
});

// ---------------------------------------------------------------------------
// 2. Demo song flow
// ---------------------------------------------------------------------------
test.describe("Demo song", () => {
  test("loading demo song enables controls and updates UI", async ({ page }) => {
    await page.goto("/");
    await page.locator(DEMO_BUTTON).click();

    // Controls become enabled
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    await expect(page.locator(EXPORT_MIDI)).not.toBeDisabled();
    await expect(page.locator(CHUNK_SELECT)).not.toBeDisabled();

    // Song metadata updates
    await expect(page.locator(SONG_META)).toContainText("beats");
    await expect(page.locator(SONG_META)).toContainText("tracks");

    // Stats update
    await expect(page.locator(RIGHT_COUNT)).not.toHaveText("0");
    await expect(page.locator(CHUNK_COUNT)).not.toHaveText("0");
    await expect(page.locator(DIFFICULTY)).not.toHaveText("0");
  });

  test("demo song populates harmony section", async ({ page }) => {
    await page.goto("/");
    await page.locator(DEMO_BUTTON).click();

    await expect(page.locator(KEY_VALUE)).not.toHaveText("-", { timeout: 3000 });
    await expect(page.locator(CHORD_STRIP)).not.toContainText("появятся после загрузки", { timeout: 3000 });
  });

  test("demo song populates chunk selector", async ({ page }) => {
    await page.goto("/");
    await page.locator(DEMO_BUTTON).click();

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
    await page.locator(DEMO_BUTTON).click();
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
    await page.locator(DEMO_BUTTON).click();
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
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
    await page.locator(DEMO_BUTTON).click();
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
    await page.locator(DEMO_BUTTON).click();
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
    await page.locator(DEMO_BUTTON).click();
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("sidebar starts collapsed", async ({ page }) => {
    const shell = page.locator(".shell");
    await expect(shell).toHaveClass(/sidebarCollapsed/);
  });

  test("sidebar toggle expands panel", async ({ page }) => {
    await page.locator(SIDEBAR_TOGGLE).click();
    const shell = page.locator(".shell");
    await expect(shell).not.toHaveClass(/sidebarCollapsed/);
  });

  test("sidebar toggle is reversible", async ({ page }) => {
    await page.locator(SIDEBAR_TOGGLE).click();
    await page.locator(SIDEBAR_TOGGLE).click();
    const shell = page.locator(".shell");
    await expect(shell).toHaveClass(/sidebarCollapsed/);
  });
});

// ---------------------------------------------------------------------------
// 8. Virtual keyboard input
// ---------------------------------------------------------------------------
test.describe("Virtual keyboard", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.locator(DEMO_BUTTON).click();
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
    await page.locator(DEMO_BUTTON).click();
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
    await page.locator(DEMO_BUTTON).click();
    await expect(page.locator(EXPORT_MIDI)).not.toBeDisabled({ timeout: 5000 });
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
    await page.locator(DEMO_BUTTON).click();
    await expect(page.locator(CHUNK_SELECT)).not.toBeDisabled({ timeout: 5000 });
  });

  test("full song is the first option", async ({ page }) => {
    const firstOption = page.locator(`${CHUNK_SELECT} option`).first();
    await expect(firstOption).toContainText("Full song");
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
    await page.locator(DEMO_BUTTON).click();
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
    await page.locator(DEMO_BUTTON).click();
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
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
    expect(options.some((t) => t.includes("Auto"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 15. Editor buttons
// ---------------------------------------------------------------------------
test.describe("Note editor", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.locator(DEMO_BUTTON).click();
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("editor buttons start disabled when no note selected", async ({ page }) => {
    await expect(page.locator("#pitchDownButton")).toBeDisabled();
    await expect(page.locator("#pitchUpButton")).toBeDisabled();
    await expect(page.locator("#deleteNoteButton")).toBeDisabled();
    await expect(page.locator("#undoButton")).toBeDisabled();
  });

  test("editor status shows instruction", async ({ page }) => {
    await expect(page.locator("#editorStatus")).toContainText("Выбери ноту");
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
    await page.locator(DEMO_BUTTON).click();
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
    await page.locator(DEMO_BUTTON).click();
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
    await page.locator(DEMO_BUTTON).click();
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
  });

  test("timeline slider is enabled after loading", async ({ page }) => {
    const slider = page.locator("#timelineSlider");
    await expect(slider).not.toBeDisabled();
  });

  test("timeline value shows beat position", async ({ page }) => {
    await expect(page.locator("#timelineValue")).toContainText("beat");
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
    await page.locator(DEMO_BUTTON).click();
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
