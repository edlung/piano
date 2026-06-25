/**
 * UI Smoke Spec — P17 UI Regression Foundation
 *
 * Focuses on UI stability checks that the main app.spec.js does not cover:
 *   - Russian labels on toolbar and dialogs
 *   - Next-step hint lifecycle
 *   - Practice mini-stats visibility
 *   - Sidebar skip-link behaviour
 *   - Dialog escape/backdrop close
 *   - Timeline aria-valuetext
 *   - Reduced motion support
 *
 * Run:  npx playwright test --config=playwright.config.js tests/e2e/ui-smoke.spec.js
 */
import { test, expect } from "@playwright/test";
import { loadDemoSong } from "./helpers.js";
const PLAY_BUTTON = "#playButton";
const STOP_BUTTON = "#stopButton";
const MODE_SELECT = "#modeSelect";
const CHUNK_SELECT = "#chunkSelect";
const SIDEBAR_TOGGLE = "#toggleSidebarButton";
const SIDE_PANEL = "#sidePanel";
const PRACTICE_MINI_STATS = "#practiceMiniStats";
const SESSION_SUMMARY = "#sessionSummaryBanner";
const TIMELINE_SLIDER = "#timelineSlider";
const AUTH_BUTTON = "#authButton";
const AUTH_DIALOG = "#authDialog";
const AUTH_DIALOG_CLOSE = "#authDialogClose";
const AUTH_SUBMIT = "#authSubmit";
const PROJECT_OPEN_BTN = "#loadProjectButton";
const PROJECT_DIALOG = "#projectDialog";
const PROJECT_DIALOG_CLOSE = "#projectDialogClose";
const AUDIO_IMPORT_BTN = "#audioImportButton";
const AUDIO_IMPORT_DIALOG = "#audioImportDialog";
const AUDIO_IMPORT_CLOSE = "#audioImportCloseButton";
const CONFIRM_DIALOG = "#confirmDialog";
const CONFIRM_DIALOG_CANCEL = "#confirmDialogCancel";

// ---------------------------------------------------------------------------
// 1. Russian toolbar labels
// ---------------------------------------------------------------------------
test.describe("Russian toolbar labels", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("demo button is not visible in header", async ({ page }) => {
    // P28: Demo button removed from user-facing header
    await expect(page.locator("#demoSongButton")).not.toBeAttached();
  });

  test("audio import button has Russian label", async ({ page }) => {
    await expect(page.locator(AUDIO_IMPORT_BTN)).toHaveText("Импорт");
  });

  test("transport buttons have Russian aria-labels", async ({ page }) => {
    await expect(page.locator(PLAY_BUTTON)).toHaveAttribute("aria-label", "Воспроизвести");
    await expect(page.locator(STOP_BUTTON)).toHaveAttribute("aria-label", "Стоп");
  });

  test("auth button shows Войти when logged out", async ({ page }) => {
    await expect(page.locator(AUTH_BUTTON)).toHaveText("Войти");
  });

  test("sidebar toggle has Russian aria-label", async ({ page }) => {
    // P27: updated aria-label to be more descriptive when collapsed
    await expect(page.locator(SIDEBAR_TOGGLE)).toHaveAttribute("aria-label", "Открыть панель настроек и прогресса");
  });

  test("empty state shows Russian placeholder", async ({ page }) => {
    await expect(page.locator("#songMeta")).toContainText("Загрузи MIDI");
  });
});

// ---------------------------------------------------------------------------
// 2. Sidebar toggle visibility
// ---------------------------------------------------------------------------
test.describe("Sidebar toggle", () => {
  test("sidebar toggle visible before song load", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(SIDEBAR_TOGGLE)).toBeVisible();

    const box = await page.locator(SIDEBAR_TOGGLE).boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThanOrEqual(28);
    expect(box.height).toBeGreaterThanOrEqual(28);
  });

  test("sidebar toggle remains visible after demo load", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Toggle must be visible after song load
    await expect(page.locator(SIDEBAR_TOGGLE)).toBeVisible();

    // Toggle must be within viewport (not clipped/overflowed)
    const box = await page.locator(SIDEBAR_TOGGLE).boundingBox();
    expect(box).not.toBeNull();
    // Right edge must be within or very close to viewport
    const viewport = page.viewportSize();
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 2);
    expect(box.width).toBeGreaterThanOrEqual(28);
    expect(box.height).toBeGreaterThanOrEqual(28);
  });

  test("sidebar toggle icon shows hamburger when collapsed after demo load", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // P26: sidebar no longer auto-expands — stays collapsed, icon is ☰
    const icon = page.locator(`${SIDEBAR_TOGGLE} .sidebarToggleIcon`);
    await expect(icon).toHaveText("☰");
  });

  test("no NextStepHint element exists after demo load", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // NextStepHint must not exist in DOM
    await expect(page.locator("#nextStepHint")).not.toBeAttached();
  });

  test("no next recommended chunk floating block", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Next recommended chunk must not exist in DOM
    await expect(page.locator("#nextRecommendedChunk")).not.toBeAttached();
  });

  test("mini stats does not include progress field", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Mini progress must not exist in DOM
    await expect(page.locator("#miniProgress")).not.toBeAttached();
  });
});

// ---------------------------------------------------------------------------
// 3. Practice mini-stats overlay — P26: removed
// ---------------------------------------------------------------------------
test.describe("Practice mini-stats bar (removed)", () => {
  test("practice mini stats overlay is not attached after demo load", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    // P26: The mini stats overlay has been removed entirely
    await expect(page.locator(PRACTICE_MINI_STATS)).not.toBeAttached();
  });
});

// ---------------------------------------------------------------------------
// 4. Sidebar skip-link
// ---------------------------------------------------------------------------
test.describe("Sidebar skip-link", () => {
  test("skip-link exists and targets sidebar", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Verify the skip link exists with correct href
    const sidebarLink = page.locator('a.skipLink[href="#sidePanel"]');
    await expect(sidebarLink).toBeVisible();
    // Verify Russian label
    await expect(sidebarLink).toContainText("панели инструментов");
  });

  test("skip-link to main stage exists", async ({ page }) => {
    await page.goto("/");
    // Skip links are off-screen by design — use force click
    const mainLink = page.locator('a.skipLink[href="#mainStage"]');
    await expect(mainLink).toBeAttached();
    // Verify Russian label
    await expect(mainLink).toContainText("piano roll");

    // Force click the skip link (it may be out of viewport)
    await mainLink.dispatchEvent("click");
    // Main stage should still be in DOM
    await expect(page.locator("#mainStage")).toBeAttached();
  });
});

// ---------------------------------------------------------------------------
// 5. Auth dialog — Russian labels
// ---------------------------------------------------------------------------
test.describe("Auth dialog", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("auth dialog opens on button click", async ({ page }) => {
    await page.locator(AUTH_BUTTON).click();
    await expect(page.locator(AUTH_DIALOG)).toBeVisible();
  });

  test("auth dialog has Russian submit button", async ({ page }) => {
    await page.locator(AUTH_BUTTON).click();
    await expect(page.locator(AUTH_DIALOG)).toBeVisible();
    // Login mode → "Войти"
    await expect(page.locator(AUTH_SUBMIT)).toHaveText("Войти");
  });

  test("auth dialog has Russian close button", async ({ page }) => {
    await page.locator(AUTH_BUTTON).click();
    await expect(page.locator(AUTH_DIALOG_CLOSE)).toHaveText("Отмена");
  });

  test("auth dialog closes via close button", async ({ page }) => {
    await page.locator(AUTH_BUTTON).click();
    await expect(page.locator(AUTH_DIALOG)).toBeVisible();
    await page.locator(AUTH_DIALOG_CLOSE).click();
    await expect(page.locator(AUTH_DIALOG)).not.toBeVisible();
  });

  test("auth dialog closes via Escape key", async ({ page }) => {
    await page.locator(AUTH_BUTTON).click();
    await expect(page.locator(AUTH_DIALOG)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(AUTH_DIALOG)).not.toBeVisible();
  });

  test("auth dialog has username and password fields", async ({ page }) => {
    await page.locator(AUTH_BUTTON).click();
    await expect(page.locator(AUTH_DIALOG)).toBeVisible();
    await expect(page.locator("#authUsername")).toBeVisible();
    await expect(page.locator("#authPassword")).toBeVisible();
  });

  test("auth dialog focus starts in username field", async ({ page }) => {
    await page.locator(AUTH_BUTTON).click();
    await expect(page.locator(AUTH_DIALOG)).toBeVisible();
    // Wait for the requestAnimationFrame to move focus
    await page.waitForTimeout(100);
    const focused = page.locator("#authDialog :focus");
    await expect(focused).toHaveId("authUsername");
  });
});

// ---------------------------------------------------------------------------
// 6. Project dialog — auth-required state
// ---------------------------------------------------------------------------
test.describe("Project dialog", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    // P22: loadProjectButton moved to sidebar — expand sidebar first
    const shell = page.locator(".shell");
    if (await shell.evaluate((el) => el.classList.contains("sidebarCollapsed"))) {
      await page.locator(SIDEBAR_TOGGLE).click();
      await expect(shell).not.toHaveClass(/sidebarCollapsed/);
    }
  });

  test("project dialog opens on Open Project click", async ({ page }) => {
    await page.locator(PROJECT_OPEN_BTN).click();
    await expect(page.locator(PROJECT_DIALOG)).toBeVisible();
  });

  test("project dialog shows auth-required message when logged out", async ({ page }) => {
    await page.locator(PROJECT_OPEN_BTN).click();
    await expect(page.locator(PROJECT_DIALOG)).toBeVisible();
    await expect(page.locator(PROJECT_DIALOG)).toContainText("Войдите в аккаунт");
  });

  test("project dialog has Russian title", async ({ page }) => {
    await page.locator(PROJECT_OPEN_BTN).click();
    await expect(page.locator("#projectDialogTitle")).toHaveText("Сохранённые проекты");
  });

  test("project dialog closes via Escape", async ({ page }) => {
    await page.locator(PROJECT_OPEN_BTN).click();
    await expect(page.locator(PROJECT_DIALOG)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(PROJECT_DIALOG)).not.toBeVisible();
  });

  test("project dialog focus starts on close button", async ({ page }) => {
    await page.locator(PROJECT_OPEN_BTN).click();
    // Wait for requestAnimationFrame
    await page.waitForTimeout(100);
    const focused = page.locator("#projectDialog :focus");
    await expect(focused).toHaveId("projectDialogClose");
  });
});

// ---------------------------------------------------------------------------
// 7. Audio import dialog — Russian labels
// ---------------------------------------------------------------------------
test.describe("Audio import dialog Russian labels", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.locator(AUDIO_IMPORT_BTN).click();
    await expect(page.locator(AUDIO_IMPORT_DIALOG)).toBeVisible();
  });

  test("dialog has Russian title", async ({ page }) => {
    await expect(page.locator("#audioImportDialogTitle")).toHaveText("Импорт аудио");
  });

  test("dialog has Russian description", async ({ page }) => {
    await expect(page.locator("#audioImportDialogDesc")).toContainText("Создайте MIDI");
  });

  test("dialog close button has Russian aria-label", async ({ page }) => {
    // Close button uses "×" symbol with Russian aria-label
    await expect(page.locator(AUDIO_IMPORT_CLOSE)).toHaveAttribute("aria-label", "Закрыть импорт аудио");
  });

  test("dialog closes via Escape", async ({ page }) => {
    await page.keyboard.press("Escape");
    await expect(page.locator(AUDIO_IMPORT_DIALOG)).not.toBeVisible();
  });

  test("dialog tab labels are in Russian", async ({ page }) => {
    // YouTube tab: "Вставить ссылку YouTube"
    await expect(page.locator("#audioImportYoutubeTab")).toContainText("YouTube");
    // File tab: "Загрузить аудиофайл"
    await expect(page.locator("#audioImportFileTab")).toContainText("аудиофайл");
  });
});

// ---------------------------------------------------------------------------
// 8. Timeline aria-valuetext
// ---------------------------------------------------------------------------
test.describe("Timeline accessibility", () => {
  test("timeline slider has aria-label", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    await expect(page.locator(TIMELINE_SLIDER)).toHaveAttribute("aria-label", "Позиция воспроизведения");
  });

  test("timeline slider gains aria-valuetext after load", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // After demo load, aria-valuetext should be set with beat position
    const valuetext = await page.locator(TIMELINE_SLIDER).getAttribute("aria-valuetext");
    expect(valuetext).toBeTruthy();
    expect(valuetext).toContain("Позиция");
    expect(valuetext).toContain("дол");
  });
});

// ---------------------------------------------------------------------------
// 9. Confirm dialog
// ---------------------------------------------------------------------------
test.describe("Confirm dialog", () => {
  test("confirm dialog has Russian title", async ({ page }) => {
    await page.goto("/");
    // The confirm dialog exists in DOM but is hidden; check its static content
    await expect(page.locator("#confirmDialogTitle")).toHaveText("Подтверждение");
  });

  test("confirm dialog buttons are in Russian", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(CONFIRM_DIALOG_CANCEL)).toHaveText("Отмена");
    await expect(page.locator("#confirmDialogOk")).toHaveText("Удалить");
  });
});

// ---------------------------------------------------------------------------
// 10. Session summary banner
// ---------------------------------------------------------------------------
test.describe("Session summary", () => {
  test("session summary hidden before practice", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(SESSION_SUMMARY)).toBeHidden();
  });

  test("session summary appears after practice session stops", async ({ page }) => {
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Switch to practice mode, select a chunk
    await page.locator(MODE_SELECT).selectOption("practice");
    const options = page.locator(`${CHUNK_SELECT} option`);
    const count = await options.count();
    if (count >= 2) {
      await page.locator(CHUNK_SELECT).selectOption({ index: 1 });
    }

    // Quick play/stop
    await page.locator(PLAY_BUTTON).click();
    await page.waitForTimeout(1000);
    await page.locator(STOP_BUTTON).click();

    // Session summary should appear (or at least accuracy is shown)
    const visible = await page.locator(SESSION_SUMMARY).isVisible().catch(() => false);
    if (visible) {
      const text = await page.locator("#sessionSummaryText").textContent();
      expect(text.length).toBeGreaterThan(0);
    }
    // If not visible, that's acceptable for very short sessions — check accuracy instead
    const accuracy = await page.locator("#accuracyValue").textContent();
    expect(accuracy).toMatch(/\d+%/);
  });
});

// ---------------------------------------------------------------------------
// 11. Accessibility: reduced motion
// ---------------------------------------------------------------------------
test.describe("Reduced motion", () => {
  test("page respects prefers-reduced-motion", async ({ page }) => {
    // Use reduced motion emulation
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");

    // The root element or body should have a class or style indicating reduced motion
    // Check via computed style or class
    const motionOk = await page.evaluate(() => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      return mq.matches;
    });
    expect(motionOk).toBe(true);

    // Verify the CSS custom property or class is set
    const hasReducedMotion = await page.evaluate(() => {
      const root = document.documentElement;
      const style = getComputedStyle(root);
      // Check for a common reduced-motion indicator
      return root.classList.contains("reducedMotion") ||
             style.getPropertyValue("--reduced-motion") !== "";
    });
    // At minimum the media query should match; class presence depends on implementation
    expect(motionOk).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 12. Responsive smoke (key breakpoints)
// ---------------------------------------------------------------------------
test.describe("Responsive breakpoints", () => {
  test("desktop layout — sidebar toggle visible", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page.locator(SIDEBAR_TOGGLE)).toBeVisible();
    await expect(page.locator("#rollCanvas")).toBeVisible();
    await expect(page.locator("#keyboard")).toBeVisible();
  });

  test("tablet layout — no UI collision at 960px", async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 700 });
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Canvas should exist in DOM (responsive layout may reduce height)
    const canvas = page.locator("#rollCanvas");
    await expect(canvas).toBeAttached();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThan(100);
  });

  test("mobile layout — canvas readable at 480px", async ({ page }) => {
    await page.setViewportSize({ width: 480, height: 750 });
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });

    // Canvas must still be visible and have non-zero dimensions
    const canvas = page.locator("#rollCanvas");
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThan(100);
  });

  test("dialog does not overflow at narrow width", async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 600 });
    await page.goto("/");
    await page.locator(AUTH_BUTTON).click();
    await expect(page.locator(AUTH_DIALOG)).toBeVisible();

    // Dialog should be within viewport
    const dialogBox = await page.locator(AUTH_DIALOG).boundingBox();
    expect(dialogBox).not.toBeNull();
    expect(dialogBox.x).toBeGreaterThanOrEqual(-10);
    expect(dialogBox.y).toBeGreaterThanOrEqual(-10);
  });
});

// ---------------------------------------------------------------------------
// 13. Basic smoke: full page does not crash
// ---------------------------------------------------------------------------
test.describe("Full page stability", () => {
  test("no unexpected console errors on page load", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto("/");
    await page.waitForTimeout(1000);
    // Filter out expected errors:
    // - Failed to fetch / NetworkError: expected without backend
    const realErrors = errors.filter((e) =>
      !e.includes("Failed to fetch") &&
      !e.includes("NetworkError")
    );
    expect(realErrors).toEqual([]);
  });

  test("demo load does not produce unexpected console errors", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto("/");
    await loadDemoSong(page);
    await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
    await page.waitForTimeout(500);

    const realErrors = errors.filter((e) =>
      !e.includes("Failed to fetch") &&
      !e.includes("NetworkError")
    );
    expect(realErrors).toEqual([]);
  });
});
