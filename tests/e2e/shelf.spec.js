import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { parseMidi } from "../../apps/web/src/midi.js";
import { shortPiece } from "./helpers.js";

/** The library on Mac mini: pieces reach it by themselves and any device finds them. */

const dialog = (page) => page.locator(".studioDialog");
const button = (page, name) => dialog(page).getByRole("button", { name, exact: true });
const shelf = (page) => dialog(page).locator(".shelfList .studioLine");

async function visit(page) {
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
}
async function openShelf(page) {
  await page.locator("#home").click();
  await button(page, "Мои пьесы").click();
  await expect(dialog(page)).toBeVisible();
}
async function sign(page, user, create = false) {
  await openShelf(page);
  await page.getByPlaceholder("Имя пользователя").fill(user.name);
  await page.getByPlaceholder("Пароль").fill(user.password);
  await button(page, create ? "Создать профиль" : "Войти").click();
  await expect(dialog(page)).toContainText(user.name);
}
async function load(page, name, notes) {
  await page.locator("#midiFile").setInputFiles(shortPiece(name + ".mid", notes));
  await expect(page.locator("#title")).toHaveText(name);
}
const close = (page) => dialog(page).locator(".studioClose").click();
const account = () => ({ name: "shelf-" + randomUUID(), password: randomUUID() });

// WebKit does not let a test hold a request that passes through the offline cache.
test.use({ serviceWorkers: "block" });

test("pieces reach the library by themselves and another device finds, downloads and removes them", async ({ page, browser, baseURL }) => {
  test.slow();
  const user = account();
  await visit(page);
  await sign(page, user, true);
  await expect(dialog(page)).toContainText("Здесь пока нет сохранённых пьес");
  await close(page);
  for (const [i, name] of ["Etude", "Gavotte", "Largo", "Minuet", "Polka", "Vals"].entries()) {
    await load(page, name, [60 + i, 62, 64, 65]);
  }
  await expect(page.locator(".toast")).toContainText("сами попадают в библиотеку");
  await openShelf(page);
  await expect(async () => {
    await button(page, "Мои пьесы").click();
    await expect(shelf(page)).toHaveCount(6, { timeout: 1500 });
  }).toPass();
  await expect(dialog(page).locator(".syncBadge")).toContainText("Сохранено на Mac mini");
  // Deleted while another piece is open: its link on this device goes too.
  const links = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("piano:sync:1:")).length);
  expect(await links()).toBe(6);
  await page.getByRole("button", { name: "Удалить из библиотеки: Etude" }).click();
  await page.locator("#confirmDialogOk").click();
  await expect(shelf(page)).toHaveCount(5);
  expect(await links()).toBe(5);
  await close(page);
  // Opened again as a new copy, the piece returns to the library.
  await page.locator("#midiFile").setInputFiles(shortPiece("Etude.mid", [60, 62, 64, 65]));
  await page.locator('#sameMidi button[value="copy"]').click();
  await expect(page.locator("#title")).toHaveText("Etude");
  await openShelf(page);
  await expect(async () => {
    await button(page, "Мои пьесы").click();
    await expect(shelf(page)).toHaveCount(6, { timeout: 1500 });
  }).toPass();

  const other = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    const phone = await other.newPage();
    await visit(phone);
    await sign(phone, user);
    await expect(shelf(phone)).toHaveCount(6);
    await phone.getByLabel("Найти пьесу в библиотеке").fill("gav");
    await expect(shelf(phone).filter({ visible: true })).toHaveCount(1);
    expect(await dialog(phone).evaluate((box) => box.scrollWidth - box.clientWidth)).toBeLessThanOrEqual(1);
    const file = phone.waitForEvent("download");
    await phone.getByRole("button", { name: "Скачать MIDI: Gavotte" }).click();
    const download = await file;
    expect(download.suggestedFilename()).toBe("gavotte.mid");
    const bytes = await readFile(await download.path());
    const midi = parseMidi(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    expect(midi.notes.map((note) => note.pitch)).toEqual([61, 62, 64, 65]);
    await phone.getByLabel("Найти пьесу в библиотеке").fill("вальс");
    await expect(dialog(phone)).toContainText("Такой пьесы в библиотеке нет");
    await phone.getByLabel("Найти пьесу в библиотеке").fill("");
    await phone.getByRole("button", { name: "Удалить из библиотеки: Polka" }).click();
    await phone.locator("#confirmDialogOk").click();
    await expect(shelf(phone)).toHaveCount(5);

    // The same file on the second device is the same piece, not another one.
    await shelf(phone).filter({ hasText: "Etude" }).locator("button").first().click();
    await expect(phone.locator("#title")).toHaveText("Etude");
    await load(phone, "Largo", [62, 62, 64, 65]);
    await phone.locator(".toast").filter({ hasText: "уже есть в библиотеке" }).getByRole("button", { name: "Открыть оттуда" }).click();
    await openShelf(phone);
    await expect(dialog(phone).locator(".syncBadge")).toContainText("Сохранено на Mac mini");
    await expect(shelf(phone)).toHaveCount(5);
  } finally {
    await other.close();
  }
});

test("pieces from before signing in move when asked, and new ones wait for the network", async ({ page, context }) => {
  test.slow();
  await visit(page);
  await load(page, "Etude", [60, 62]);
  await load(page, "Largo", [65, 67]);
  await sign(page, account(), true);
  await button(page, "Перенести в библиотеку · 2").click();
  await expect(shelf(page)).toHaveCount(2);
  await expect(button(page, "Перенести в библиотеку · 2")).toHaveCount(0);
  await close(page);

  // Pressed while the piece is on its way, the button adds no double.
  let sent = 0, arrive = () => {};
  const arrived = new Promise((done) => { arrive = () => done(undefined); });
  await page.route("**/api/projects", async (route) => {
    if (route.request().method() === "POST") { sent++; await arrived; }
    await route.continue();
  });
  await load(page, "Gavotte", [74, 76]);
  await openShelf(page);
  await button(page, "Добавить текущую пьесу").click();
  arrive();
  await expect(button(page, "Синхронизировать сейчас")).toBeEnabled();
  await expect(shelf(page)).toHaveCount(3);
  expect(sent).toBe(1);
  await page.unroute("**/api/projects");
  await close(page);

  await page.route("**/api/projects", (route) => route.abort());
  await load(page, "Vals", [70, 72]);
  await openShelf(page);
  await expect(dialog(page).locator(".syncBadge")).toHaveText("Только здесь");
  await page.unroute("**/api/projects");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(dialog(page).locator(".syncBadge")).toContainText("Сохранено на Mac mini");

  // Switched off, a piece stays here until it is added by hand.
  await dialog(page).getByLabel("Новые пьесы добавлять автоматически").uncheck();
  await close(page);
  await load(page, "Polka", [71, 73]);
  await openShelf(page);
  await expect(button(page, "Добавить текущую пьесу")).toBeEnabled();
  await expect(shelf(page)).toHaveCount(4);
});

test("a piece opened while another is still arriving does not overwrite it", async ({ page }) => {
  test.slow();
  await visit(page);
  await sign(page, account(), true);
  await close(page);
  for (const [i, name] of ["Etude", "Largo"].entries()) await load(page, name, [60 + i, 62]);
  await openShelf(page);
  await expect(async () => {
    await button(page, "Мои пьесы").click();
    await expect(shelf(page)).toHaveCount(2, { timeout: 1500 });
  }).toPass();
  // The next piece arrives the moment the title of the first is on screen.
  const next = shortPiece("Vals.mid", [70, 72]).buffer.toString("base64");
  await page.evaluate((data) => {
    const input = /** @type {HTMLInputElement} */ (document.querySelector("#midiFile"));
    new MutationObserver((_, watcher) => {
      if (document.querySelector("#title")?.textContent !== "Etude") return;
      watcher.disconnect();
      const files = new DataTransfer();
      files.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], "Vals.mid", { type: "audio/midi" }));
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }).observe(/** @type {Node} */ (document.querySelector("#title")), { childList: true, characterData: true, subtree: true });
  }, next);
  await shelf(page).filter({ hasText: "Etude" }).locator("button").first().click();
  await expect(page.locator("#title")).toHaveText("Vals");
  const saved = () => page.evaluate(async () => {
    const headers = { Authorization: "Bearer " + localStorage.getItem("piano_auth_token") };
    const rows = await (await fetch("/api/projects", { headers })).json();
    const pieces = await Promise.all(rows.map(async (row) => (await fetch("/api/projects/" + row.id, { headers })).json()));
    return pieces.map((piece) => piece.song.title + " " + piece.song.notes.map((note) => note.pitch)).sort();
  });
  await expect.poll(saved, { timeout: 15000 }).toEqual(["Etude 60,62", "Largo 61,62", "Vals 70,72"]);
  // Both openings of the first piece and the two others know their copies.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage)
    .filter((key) => key.startsWith("piano:sync:1:")).length)).toBe(4);
});
