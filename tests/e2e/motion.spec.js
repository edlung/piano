import { test, expect } from "@playwright/test";
import { findExample } from "../../apps/web/src/examples.js";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#motionTop")).toBeVisible();
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
});

test("opens an actual arrangement and controls its transport", async ({ page }) => {
  await expect(page.locator("#position")).toHaveText("0:40");
  await expect(page.locator("#keyboard .lit")).toHaveCount(3);
  await page.locator("#left").click();
  await expect(page.locator("#handModeSelect")).toHaveValue("right");
  await expect(page.locator("#keyboard .lit")).toHaveCount(2);
  await page.locator("#speed").click();
  await page.getByRole("button", { name: "75 %" }).click();
  await expect(page.locator("#tempoSlider")).toHaveValue("75");
  await expect(page.locator("#bpm")).toHaveText("54 уд/мин");
  await page.locator("#beat").click();
  await expect(page.locator("#metronomeToggle")).toBeChecked();
  await page.locator("#loop").click();
  await page.getByRole("button", { name: "2 такта" }).click();
  await expect(page.locator("#chunkSelect")).toHaveValue("__bars__");
  await expect(page.locator("#loopSelect")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#play").click();
  await expect(page.locator("#playButton")).toHaveAttribute("aria-label", "Пауза");
  await expect(page.locator("#position")).not.toHaveText("0:53");
  await page.locator("#play").click();
  await page.locator("#restart").click();
  await expect(page.locator("#position")).toHaveText("0:00");
  await page.locator("#forward").click();
  await expect(page.locator("#position")).toHaveText(/0:0[45]/);
  await page.locator("#timeline").click({ position: { x: 80, y: 10 } });
  await expect(page.locator("#timeline")).not.toHaveAttribute("aria-valuenow", "0");
});

test("wait mode accepts the chord, then waits for the following notes", async ({ page }) => {
  await page.locator("#learn").click();
  await expect(page.locator("#waitPrompt")).toContainText("C3 + G4 + E5");
  for (const pitch of [48, 67, 76]) await page.locator('.key[data-pitch="' + pitch + '"]').click();
  await expect(page.locator("#waitPrompt")).toContainText("G3 + G5");
  await page.locator("#learn").click();
  await expect(page.locator("#modeSelect")).toHaveValue("demo");
  await page.locator("#restart").click();
});

test("library, file import, editing and export use the same document", async ({ page }) => {
  await page.getByRole("button", { name: "Библиотека" }).click();
  await page.locator('[data-example="ode"]').click();
  await expect(page.locator("#title")).toHaveText("Ода к радости");
  await page.getByRole("button", { name: "Импорт", exact: true }).click();
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /MIDI или проект/ }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: "my-lesson.mid",
    mimeType: "audio/midi",
    buffer: Buffer.from(findExample("twinkle").createMidi()),
  });
  await expect(page.locator("#title")).toContainText("My lesson");
  await page.getByRole("button", { name: "Прогресс", exact: true }).click();
  await expect(page.locator("#panelPractice")).toBeVisible();
  await page.locator("#tabSong").click();
  await expect(page.locator("#panelSong")).toBeVisible();
  await page.locator("#tabFiles").click();
  const download = page.waitForEvent("download");
  await page.locator("#exportMidiButton").click();
  expect((await download).suggestedFilename()).toMatch(/\.mid$/);
});

test("a downloaded arrangement opens again from the Files tab", async ({ page }) => {
  await page.evaluate(() => /** @type {any} */ (window).__PIANO_TRAINER_TEST__.loadDemoSong());
  await page.getByRole("button", { name: "Прогресс", exact: true }).click();
  await page.locator("#tabFiles").click();
  const files = page.locator("#panelFiles");
  // The server no longer starts a program on its own machine for a visitor.
  await expect(files).not.toContainText("Neothesia");
  const download = page.waitForEvent("download");
  await files.getByRole("button", { name: "Скачать аранжировку (.json)" }).click();
  const saved = await (await download).path();

  await page.reload();
  await page.evaluate(() => document.getElementById("toggleSidebarButton").click());
  await page.locator("#tabFiles").click();
  const chooser = page.waitForEvent("filechooser");
  await files.getByText("Открыть аранжировку (.json)").click();
  await (await chooser).setFiles(saved);
  await expect(page.locator("#title")).toContainText("Beginner demo");
  await expect(page.locator("#play")).toBeEnabled();
  // The small line under the name is for the eye only, as on the buttons beside it.
  await expect(files.locator("#arrangementFile")).toHaveAccessibleName("Открыть аранжировку (.json)");
});

test("import choices open the existing audio job form on the correct source", async ({ page }) => {
  for (const [label, tab] of [
    ["Аудиофайл", "File"],
    ["Ссылка YouTube", "Youtube"],
  ]) {
    await page.getByRole("button", { name: "Импорт", exact: true }).click();
    await page.locator(".importChoice").filter({ hasText: label }).click();
    await expect(page.locator("#audioImportDialog")).toBeVisible();
    await expect(page.locator("#audioImport" + tab + "Tab")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#audioModelAlt")).toBeVisible();
    await page.locator("#audioImportCloseButton").click();
  }
});

test("switches layouts without discarding position, tempo or selection", async ({ page }) => {
  await page.locator("#right").click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.locator("#tempoDownButton").click();
  await page.getByRole("button", { name: "Классический интерфейс" }).click();
  await expect(page.locator("#playButton")).toBeVisible();
  await expect(page.locator("#tempoValue")).toHaveText("95 %");
  await expect(page.locator("#songTitle")).toHaveText("Clair de Lune");
  await page.locator("#toggleSidebarButton").click();
  await page.locator("#switchToMotion").click();
  await expect(page.locator("#right")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#speed")).toContainText("95 %");
  await expect(page.locator("#position")).toHaveText("0:42");
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
]) {
  test("controls and hit line fit " + viewport.width + "x" + viewport.height, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.reload();
    for (const selector of ["#play", "#speed", "#restart", "#right", "#learn", "#expand", ".ms .import"]) {
      const item = page.locator(selector);
      await expect(item).toBeVisible();
      const box = await item.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(-0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5);
      await item.click({ trial: true, timeout: 2500 });
    }
    const keys = await page.locator("#keyboard").boundingBox();
    const roll = await page.locator("#rollCanvas").boundingBox();
    expect(Math.abs(keys.width - roll.width)).toBeLessThan(1);
    expect(Math.abs(keys.y + keys.height - roll.y - roll.height)).toBeLessThan(1);
  });
}

test("changing to wait mode keeps the selected bars and snaps to a chord", async ({ page }) => {
  await page.locator("#loop").click();
  await page.getByRole("button", { name: "2 такта" }).click();
  await page.locator("#play").click();
  await page.locator("#learn").click();
  await expect(page.locator("#chunkSelect")).toHaveValue("__bars__");
  await expect(page.locator("#waitPrompt")).toBeVisible();
  await expect(page.locator("#loop-range")).toBeVisible();
  await page.locator("#play").click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.locator('[data-mode="demo"]').click();
  await page.locator('[data-mode="wait"]').click();
  await page.keyboard.press("Escape");
  await page.locator("#play").click();
  await expect(page.locator("#waitPrompt")).toBeVisible();
  await page.locator("#restart").click();
  await expect(page.locator("#loop-range")).toBeHidden();
});

test("selects, transposes and undoes a note in the lane above its piano key", async ({ page }) => {
  const roll = page.locator("#rollCanvas");
  // Measure both elements after the entrance animation settles.
  await roll.click({ trial: true });
  const key = await page.locator('.key[data-pitch="48"]').boundingBox();
  await roll.click({ position: { x: key.x + key.width / 2, y: key.y - (await roll.boundingBox()).y - 21 } });
  await expect(page.locator("#noteToolbarLabel")).toContainText("C3");
  await page.locator("#pitchUpButton").click();
  await expect(page.locator("#noteToolbarLabel")).not.toContainText("C3");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#noteToolbarLabel")).toContainText("C3");
});

test("persists volume and reduced motion and leaves the recent list untouched", async ({ page }) => {
  await page.locator("#mute").click();
  await expect(page.locator("#volume")).toHaveValue("0");
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByLabel("Уменьшить движение").check();
  await page.reload();
  await expect(page.locator("body")).toHaveClass(/reduced/);
  await expect(page.locator("#volume")).toHaveValue("0");
  await page.locator("#mute").click();
  await expect(page.locator("#volume")).toHaveValue("70");
  await page.getByRole("button", { name: "Библиотека" }).click();
  await expect(page.locator("#continueButton")).toBeHidden();
});
