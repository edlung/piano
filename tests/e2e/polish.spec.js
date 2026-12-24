import { expect, test } from "@playwright/test";

/** What came with 2.9: the stage, the library without a limit, editing by hand. */

/** Quarter notes as a file, 120 a minute unless told otherwise. */
function piece(name, notes = [60, 62, 64, 65], perMinute = 120) {
  const quarter = Math.round(60e6 / perMinute);
  const track = notes.flatMap((pitch) => [0, 0x90, pitch, 80, 0x83, 0x60, 0x80, pitch, 0]);
  const body = [0, 0xff, 0x51, 3, quarter >> 16, (quarter >> 8) & 255, quarter & 255, ...track, 0, 0xff, 0x2f, 0];
  const bytes = [
    ...Buffer.from("MThd"), 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0,
    ...Buffer.from("MTrk"), 0, 0, body.length >> 8, body.length & 255, ...body,
  ];
  return { name, mimeType: "audio/midi", buffer: Buffer.from(bytes) };
}

async function open(page, file, title) {
  await page.locator("#midiFile").setInputFiles(file);
  await expect(page.locator("#title")).toHaveText(title);
}

/** Press the roll above a key, `above` pixels over the line where notes land. */
async function pressRoll(page, pitch, above) {
  const roll = page.locator("#rollCanvas");
  // The lanes slide to the range of a new piece: wait until they rest.
  await roll.click({ trial: true });
  const key = await page.locator(`.key[data-pitch="${pitch}"]`).boundingBox();
  const box = await roll.boundingBox();
  await roll.click({ position: { x: key.x + key.width / 2 - box.x, y: key.y - box.y - above } });
}

/** Press every key as it lights up, until the result is shown. */
async function playPerfectly(page) {
  await page.evaluate(() => {
    const down = new Set();
    let id = 10;
    (function watch() {
      for (const key of document.querySelectorAll("#keyboard .key")) {
        const lit = key.classList.contains("lit");
        if (lit && !down.has(key)) {
          down.add(key);
          const pointerId = ++id;
          key.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId }));
          setTimeout(() => key.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId })), 60);
        } else if (!lit) {
          down.delete(key);
        }
      }
      if (/** @type {HTMLElement} */ (document.querySelector("#resultCard")).hidden) requestAnimationFrame(watch);
    })();
  });
}

const settings = (page) => page.getByRole("button", { name: "Настройки", exact: true }).click();

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
});

test("the library keeps every piece and forgives a slip", async ({ page }) => {
  test.slow();
  for (let index = 1; index <= 14; index += 1) {
    await open(page, piece(`piece-${index}.mid`, [60, 62, 64, 60 + index]), `Piece ${index}`);
  }
  await page.getByRole("button", { name: "Библиотека" }).click();
  const pieces = page.locator("#recentList [data-recent]");
  await expect(pieces).toHaveCount(6);
  await page.getByRole("button", { name: /^Показать все · 1\d$/ }).click();
  // The one that is open stands above the list, on the "continue" button.
  await expect.poll(() => pieces.count()).toBeGreaterThanOrEqual(13);
  const all = await pieces.count();
  const first = page.locator("#recentList li", { hasText: /^Piece 1(?!\d)/ });
  await first.getByRole("button", { name: "Убрать «Piece 1» из недавних" }).click();
  await expect(page.locator(".recentGone")).toContainText("убрана");
  await expect(pieces).toHaveCount(all - 1);
  await page.locator(".recentGone").getByRole("button", { name: "Вернуть" }).click();
  await page.getByRole("button", { name: `Показать все · ${all}` }).click();
  await expect(pieces).toHaveCount(all);
  await first.locator("[data-recent]").click();
  await expect(page.locator("#title")).toHaveText("Piece 1");
});

test("a missing note is added on the roll, changes hands and comes back when deleted", async ({ page }) => {
  await open(page, piece("etude.mid"), "Etude");
  await page.keyboard.press("n");
  await expect(page.locator(".toast")).toContainText("где не хватает ноты");
  await page.keyboard.press("Escape");
  await expect(page.locator(".toast")).toHaveCount(0);

  await page.keyboard.press("n");
  await pressRoll(page, 67, 21);
  const label = page.locator("#noteToolbarLabel");
  await expect(label).toHaveText("G4 · правая");
  await expect(page.locator("#rightCount")).toHaveText("5");
  await page.keyboard.press("c");
  await expect(label).toHaveText("G4 · левая");
  await expect(page.locator("#leftCount")).toHaveText("1");
  await page.locator("#deleteNoteButton").click();
  await expect(page.locator("#leftCount")).toHaveText("0");
  await page.getByRole("button", { name: "Вернуть", exact: true }).click();
  await expect(page.locator("#leftCount")).toHaveText("1");
});

test("starting to play leaves the adding of notes", async ({ page }) => {
  await page.keyboard.press("n");
  await expect(page.locator("body")).toHaveClass(/addingNote/);
  await page.locator("#play").click();
  await expect(page.locator("body")).not.toHaveClass(/addingNote/);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("notes are named the way the player learnt them, and stay so", async ({ page }) => {
  const key = page.locator('.key[data-pitch="60"]');
  await settings(page);
  await page.getByLabel("До Ре Ми").check();
  await page.keyboard.press("Escape");
  await expect(key).toHaveAttribute("aria-label", /До4/);
  await page.reload();
  await expect(key).toHaveAttribute("aria-label", /До4/);
});

test("letters on the keys show what to press and move by octaves", async ({ page }) => {
  const letter = page.locator('.key[data-pitch="60"] .typeKey');
  await expect(letter).toBeHidden();
  await page.locator("#learn").click();
  await expect(letter).toHaveText("A");
  await expect(letter).toBeVisible();
  await page.keyboard.press("x");
  await expect(page.locator('.key[data-pitch="72"] .typeKey')).toHaveText("A");
  await expect(letter).toHaveCount(0);
  await page.keyboard.press("z");
  await expect(letter).toHaveText("A");
});

test("the edges of the repeated part can be dragged bar by bar", async ({ page }) => {
  await page.locator("#loop").click();
  await page.getByRole("button", { name: "2 такта" }).click();
  const label = page.locator('#chunkSelect option[value="__bars__"]');
  const from = Number((await label.textContent()).match(/\d+/)[0]);
  const bar = await page.locator("#timeline").boundingBox();
  const grip = await page.locator('#loop-range [data-edge="end"]').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2, grip.y + grip.height / 2, { steps: 5 });
  await expect(page.locator("#loop-range")).toHaveClass(/held/);
  await page.mouse.up();
  await expect(label).toContainText(`${from}–24`);
});

test("beside the open drawer every control stays in reach", async ({ page }) => {
  for (const width of [1200, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    await page.getByRole("button", { name: "Прогресс", exact: true }).click();
    await expect(page.locator("#panelPractice")).toBeVisible();
    for (const selector of ["#play", "#speed", "#right", "#learn", "#expand", ".ms .import"]) {
      await page.locator(selector).click({ trial: true, timeout: 2500 });
    }
    const drawer = await page.locator("#sidePanel").boundingBox();
    const last = await page.locator("#expand").boundingBox();
    expect(last.x + last.width).toBeLessThanOrEqual(drawer.x);
    await page.keyboard.press("Escape");
    await expect(page.locator("#panelPractice")).toBeHidden();
  }
});

test("menus open from the keyboard and give the focus back", async ({ page }) => {
  await page.locator("#speed").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "100 %", exact: true }).last()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", { name: "90 %", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#speeds")).toBeHidden();
  await expect(page.locator("#speed")).toBeFocused();
});

test("an attempt nobody played gets an explanation, not a zero", async ({ page }) => {
  await open(page, piece("silence.mid", [60, 62, 64, 65, 67, 69], 240), "Silence");
  await choose(page, "#modeSelect", "practice");
  const speed = await page.locator("#tempoSlider").inputValue();
  await page.locator("#play").click();
  const card = page.locator("#resultCard");
  await expect(card).toContainText("Не слышно ни одной ноты", { timeout: 15000 });
  await expect(page.locator("#resultAccuracy")).toBeHidden();
  await expect(page.locator("#resultInputButton")).toBeVisible();
  expect(await page.locator("#tempoSlider").inputValue()).toBe(speed);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("piano-trainer:history:v1") || "[]").length)).toBe(0);
  await page.locator("#resultInputButton").click();
  await expect(page.locator(".studioDialog[open]")).toBeVisible();
});

/** Nine bars: a fragment of eight and a fragment of one. */
async function longPiece(page) {
  await open(page, piece("long.mid", Array.from({ length: 36 }, (_, index) => [60, 62, 64, 65, 67][index % 5])), "Long");
  await choose(page, "#modeSelect", "practice");
}

const choose = (page, id, value) => page.locator(id).evaluate((/** @type {HTMLSelectElement} */ select, next) => {
  select.value = next;
  select.dispatchEvent(new Event("change"));
}, value);

test("after the last fragment comes the whole piece", async ({ page }) => {
  await longPiece(page);
  await choose(page, "#chunkSelect", "chunk-2");
  await playPerfectly(page);
  await page.locator("#play").click();
  await expect(page.locator("#resultCard")).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: "Сыграть целиком" }).click();
  await expect(page.locator("#chunkSelect")).toHaveValue("__full__");
  await expect(page.locator("#resultCard")).toBeHidden();
  await expect(page.locator("#play")).toHaveAttribute("aria-label", "Пауза");
});

test("a clean run at full speed makes the piece learned and credits its fragments", async ({ page }) => {
  test.slow();
  await longPiece(page);
  await playPerfectly(page);
  await page.locator("#play").click();
  await expect(page.locator("#resultCard")).toBeVisible({ timeout: 40000 });
  await expect(page.locator("#resultTitle")).toHaveText("Пьеса выучена!");
  await page.locator("#resultCloseButton").click();
  await page.getByRole("button", { name: "Прогресс", exact: true }).click();
  await expect(page.locator("#masteredCount")).toHaveText("2 из 2");
});
