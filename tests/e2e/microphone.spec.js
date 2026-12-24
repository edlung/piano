import { test, expect } from "@playwright/test";
import { chords, shortPiece } from "./helpers.js";

/**
 * An acoustic piano, listened to through the microphone.  The microphone here is
 * a stream made in the page, and what sounds in it are recordings of a grand:
 * the whole way from the air to the score is the real one.
 */

/** @param {import("@playwright/test").Page} page */
async function putPianoInTheRoom(page, { denied = false } = {}) {
  await page.addInitScript((refuse) => {
    const room = /** @type {any} */ ({ opened: 0 });
    /** @type {any} */ (window).room = room;
    const folder = "/piano/salamander-multi/";
    const near = (list, pitch, of) =>
      list.reduce((best, one) => (Math.abs(of(one) - pitch) < Math.abs(of(best) - pitch) ? one : best));
    const ask = async () => {
      if (refuse) throw new DOMException("Permission denied", "NotAllowedError");
      room.opened += 1;
      const context = new AudioContext();
      const out = context.createMediaStreamDestination();
      const hush = context.createBuffer(1, context.sampleRate, context.sampleRate);
      hush.getChannelData(0).forEach((_, i, noise) => { noise[i] = (Math.random() * 2 - 1) * 0.0006; });
      const hiss = new AudioBufferSourceNode(context, { buffer: hush, loop: true });
      hiss.connect(out);
      hiss.start();
      const strings = new Map();
      room.tune = async (pitches) => {
        const { notes } = await (await fetch(folder + "manifest.json")).json();
        for (const pitch of pitches) {
          const { pitch: root, files } = near(notes, pitch, (note) => note.pitch);
          if (!strings.has(root)) {
            const file = await (await fetch(folder + files["7"])).arrayBuffer();
            strings.set(root, await context.decodeAudioData(file));
          }
        }
      };
      room.strike = (pitch, sec = 0.5) => {
        const root = near([...strings.keys()], pitch, (key) => key);
        const string = new AudioBufferSourceNode(context, {
          buffer: strings.get(root), playbackRate: 2 ** ((pitch - root) / 12),
        });
        const damper = new GainNode(context, { gain: 0.5 });
        const now = context.currentTime;
        damper.gain.setValueAtTime(0.5, now + sec);
        damper.gain.exponentialRampToValueAtTime(0.001, now + sec + 0.3);
        string.connect(damper).connect(out);
        string.start(now);
        string.stop(now + sec + 0.4);
      };
      room.live = () => out.stream.getTracks().some((track) => track.readyState === "live");
      room.unplug = () => out.stream.getTracks()[0].dispatchEvent(new Event("ended"));
      await context.resume();
      return out.stream;
    };
    // On the prototype: WebKit may forget what is set on the object itself.
    Object.defineProperty(MediaDevices.prototype, "getUserMedia", { value: ask, configurable: true, writable: true });
  }, denied);
}

const strike = (page, pitch) => page.evaluate((key) => /** @type {any} */ (window).room.strike(key), pitch);

/** Strikes each key when it lights up, except the ones left out. */
async function playWhatLights(page, { skip = [] } = {}) {
  await page.evaluate((skipped) => {
    const down = new Set();
    const playing = () => !document.querySelector(".studioDialog[open]")
      && !/Отсч/.test(document.querySelector("#practiceSummary")?.textContent ?? "");
    (function watch() {
      if (playing()) for (const key of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll("#keyboard .key"))) {
        const lit = key.classList.contains("lit");
        if (lit && !down.has(key)) {
          down.add(key);
          const pitch = Number(key.dataset.pitch);
          if (!skipped.includes(pitch)) /** @type {any} */ (window).room.strike(pitch);
        } else if (!lit) {
          down.delete(key);
        }
      }
      if (/** @type {HTMLElement} */ (document.querySelector("#resultCard")).hidden) requestAnimationFrame(watch);
    })();
  }, skip);
}

async function open(page, piece) {
  await page.goto("/");
  await expect(page.locator("#title")).toHaveText("Clair de Lune");
  await page.locator("#midiFile").setInputFiles(piece);
  await expect(page.locator("#title")).toHaveText("Etude");
}

const TUNE = [60, 62, 64, 65, 67, 65, 64, 62];
const dialog = (page) => page.locator(".studioDialog");
const button = (page, name) => dialog(page).getByRole("button", { name, exact: true });

/** Settings → "Обычное пианино", and the microphone on. */
async function switchOn(page) {
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  await page.getByRole("button", { name: /Обычное пианино/ }).click();
  await button(page, "Включить микрофон").click();
  await expect(dialog(page).locator(".earHeard")).toBeVisible();
  await expect(dialog(page).locator(".earHeard")).toHaveText("Сыграйте любую ноту");
  await page.evaluate((keys) => /** @type {any} */ (window).room.tune(keys), [...TUNE, 48, 50, 52, 53, 55, 69]);
  // The ear takes a quarter of a second to get used to the room (SETTLE_SEC in
  // piano-ear.js).  Nobody strikes a key sooner after the button, a fast test does.
  await page.waitForTimeout(400);
}

test.use({
  launchOptions: [async ({ browserName }, use) => {
    await use(browserName === "chromium" ? { args: ["--autoplay-policy=no-user-gesture-required"] }
      : browserName === "firefox" ? { firefoxUserPrefs: { "media.autoplay.default": 0, "media.autoplay.blocking_policy": 0 } } : {});
  }, { scope: "worker" }],
});

test("an ordinary piano is heard, and an attempt on it is graded", async ({ page }) => {
  test.slow();
  await putPianoInTheRoom(page);
  await open(page, shortPiece("Etude.mid", TUNE, 60));
  await switchOn(page);
  await expect(page.locator("body")).toHaveClass(/listening/);
  // The check says what it hears before anything is at stake.
  await strike(page, 67);
  await expect(dialog(page)).toContainText("Слышу: G4");

  // Seven of eight notes are played: G4 is left out.
  await playWhatLights(page, { skip: [67] });
  await button(page, "Играть с оценкой").click();
  await expect(page.locator("#modeSelect")).toHaveValue("practice");
  // A bar of count-in: the hands are still on their way to the keys.
  await expect(page.locator("#practiceSummary")).toContainText("Отсч");
  await expect(page.locator("#resultCard")).toBeVisible({ timeout: 25000 });
  await expect(page.locator("#resultCard .resultCounts")).toContainText(/7\D+1\D+0/);
});

test("a chord is heard as a whole, a wrong key does not help, and the microphone lets go", async ({ page }) => {
  test.slow();
  await putPianoInTheRoom(page);
  await open(page, chords("Etude.mid", [[48, 60, 64], [50, 62, 65]]));
  await switchOn(page);
  await button(page, "Разобрать по шагам").click();
  const waited = (pitch) => page.locator(`.key[data-pitch="${pitch}"]`);
  await expect(waited(64)).toHaveClass(/waitTarget/);
  // Not every wrong key is named (tools/piano-ear/README.md), none may help.
  await expect(async () => {
    await strike(page, 69);
    await expect(page.locator("#hudExtras")).not.toHaveText("0", { timeout: 1200 });
  }).toPass({ timeout: 8000 });
  await expect(waited(64)).toHaveClass(/waitTarget/);
  await expect(page.locator("#hudHits")).toHaveText("0");
  await page.waitForTimeout(700);
  await page.evaluate(() => [48, 60, 64].forEach((key) => /** @type {any} */ (window).room.strike(key)));
  await expect(waited(65)).toHaveClass(/waitTarget/);
  await expect(page.locator("#hudHits")).toHaveText("3");
  await expect(page.locator("#inputStatus")).toContainText("Микрофон");

  await page.locator(".micOff").click();
  await expect(page.locator("body")).not.toHaveClass(/listening/);
  expect(await page.evaluate(() => /** @type {any} */ (window).room.live())).toBe(false);
});

test("a refused or lost microphone is explained", async ({ page }) => {
  await putPianoInTheRoom(page, { denied: true });
  await open(page, shortPiece("Etude.mid", TUNE, 60));
  await page.getByRole("button", { name: "Настройки", exact: true }).first().click();
  await page.getByRole("button", { name: /Обычное пианино/ }).click();
  await button(page, "Включить микрофон").click();
  await expect(dialog(page).getByRole("alert")).toContainText("Разрешите его в настройках сайта");
  await expect(button(page, "Включить микрофон")).toBeEnabled();
  await expect(button(page, "Играть с оценкой")).toBeHidden();
});

test("the switch of the microphone covers nothing", async ({ page }) => {
  await putPianoInTheRoom(page);
  await open(page, shortPiece("Etude.mid", TUNE, 60));
  await switchOn(page);
  await button(page, "Разобрать по шагам").click();
  for (const [width, height] of [[1920, 1080], [1440, 900], [1024, 768], [701, 900], [390, 844], [320, 568], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await expect(async () => {
      const covered = await page.evaluate(() => {
        const mic = /** @type {HTMLElement} */ (document.querySelector(".micOff"));
        const a = mic.getBoundingClientRect();
        return [...document.querySelectorAll("button, .practiceHud, .song")]
          .filter((one) => one !== mic && /** @type {any} */ (one).checkVisibility({ visibilityProperty: true }))
          .filter((one) => {
            const b = one.getBoundingClientRect();
            return b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top;
          }).map((one) => one.id || one.className);
      });
      expect(covered, `${width}×${height}`).toEqual([]);
    }).toPass({ timeout: 3000 });
  }
});

test("a microphone taken away is announced", async ({ page }) => {
  await putPianoInTheRoom(page);
  await open(page, shortPiece("Etude.mid", TUNE, 60));
  await switchOn(page);
  await button(page, "Разобрать по шагам").click();
  await page.evaluate(() => /** @type {any} */ (window).room.unplug());
  await expect(page.locator(".toast")).toContainText("Микрофон отключился");
  await expect(page.locator("body")).not.toHaveClass(/listening/);
});

test("a hand an octave away is told so once", async ({ page }) => {
  await open(page, shortPiece("Etude.mid", TUNE, 60));
  await page.locator('#modeSegment [data-mode="wait"]').evaluate((mode) => /** @type {HTMLElement} */ (mode).click());
  await page.locator("#play").click();
  await expect(page.locator('.key[data-pitch="60"]')).toHaveClass(/waitTarget/);
  const wrong = page.locator('.key[data-pitch="72"]');
  await wrong.click({ force: true });
  await wrong.click({ force: true });
  await expect(page.locator(".toast")).toHaveCount(0);
  await wrong.click({ force: true });
  await expect(page.locator(".toast")).toContainText("правая рука стоит на октаву выше");
  await wrong.click({ force: true });
  await expect(page.locator(".toast")).toHaveCount(1);
});
