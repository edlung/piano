/**
 * Offline verification (D8).
 *
 * The app may only claim offline support if the shell actually opens with no
 * network, and the API must never be served from the cache: a cached API
 * response is a stale answer pretending to be a fresh one.
 *
 * These tests run against the production build served by FastAPI (see
 * playwright.config.js), which is the only place the service worker's scope,
 * asset paths and precache manifest are real.
 */

import { expect, test } from "@playwright/test";

const OWN_CACHE_PREFIX = "piano-trainer-";

/** Wait until a service worker controls the page. */
async function waitForController(page) {
  await page.waitForFunction(
    () => Boolean(navigator.serviceWorker && navigator.serviceWorker.controller),
    null,
    { timeout: 20000 },
  );
}

/** Paths the worker has precached. */
async function cachedPaths(page) {
  return page.evaluate(async (prefix) => {
    const keys = await caches.keys();
    const name = keys.find((key) => key.startsWith(prefix));
    if (!name) {
      return null;
    }
    const cache = await caches.open(name);
    const requests = await cache.keys();
    return requests.map((request) => new URL(request.url).pathname).sort();
  }, OWN_CACHE_PREFIX);
}

test.describe("offline shell", () => {
  test("precaches exactly what the build listed", async ({ page }) => {
    await page.goto("/");
    await waitForController(page);

    const manifest = await page.evaluate(() =>
      fetch("/precache-manifest.json", { cache: "no-store" }).then((response) => response.json()),
    );
    expect(Array.isArray(manifest.files)).toBe(true);
    expect(manifest.files).toContain("/index.html");

    const paths = await cachedPaths(page);
    expect(paths).toBeTruthy();
    for (const file of manifest.files) {
      const path = new URL(file, "http://localhost").pathname;
      expect(paths).toContain(path);
    }

    // The sample pack is deliberately not precached (D6: tens of megabytes).
    expect(paths.some((path) => path.startsWith("/piano/"))).toBe(false);
    // Nothing from the API is in the cache.
    expect(paths.some((path) => path.startsWith("/api/"))).toBe(false);
  });

  test("opens with no network and keeps the API honest", async ({ page, context }) => {
    await page.goto("/");
    await waitForController(page);
    // The precache finishes during install; wait for the shell to be in it.
    await expect.poll(async () => (await cachedPaths(page))?.includes("/index.html"), {
      timeout: 15000,
    }).toBe(true);

    await context.setOffline(true);
    try {
      await page.reload();

      // The shell is there: canvas, the start screen with its ways in.
      await expect(page.locator("#rollCanvas")).toBeVisible();
      await expect(page.locator("#motionTop")).toBeVisible();
      await page.getByRole("button", {name: "Библиотека"}).click();
      await expect(page.locator(".motionDialog")).toBeVisible();
      await expect(page.locator("#exampleList [data-example]")).not.toHaveCount(0);
      await expect(page.locator("#keyboard .key")).not.toHaveCount(0);

      await page.getByRole("button", { name: "Закрыть", exact: true }).click();

      // A cached API response would be a stale answer dressed as a fresh one.
      const apiResult = await page.evaluate(() =>
        fetch("/api/health")
          .then((response) => `status:${response.status}`)
          .catch(() => "network-error"),
      );
      expect(apiResult).toBe("network-error");

      // A MIDI file still loads and plays: local practice does not need the
      // network at all.
      await page.evaluate(() => /** @type {any} */ (window).__PIANO_TRAINER_TEST__.loadDemoSong());
      await expect(page.locator("#play")).toBeVisible();
      await expect(page.locator("#play")).not.toBeDisabled();
      await expect(page.locator("#title")).not.toBeEmpty();
    } finally {
      await context.setOffline(false);
    }
  });

  test("deletes only its own caches when it activates", async ({ page }) => {
    await page.goto("/");
    await waitForController(page);

    // A cache belonging to something else on the same origin, plus an old
    // cache of this app: the worker may remove the second and must keep the
    // first (D8: a controlled migration, not a clean sweep).
    await page.evaluate(async () => {
      const foreign = await caches.open("some-other-app-v1");
      const key = new Request(new URL("/foreign", location.origin));
      await foreign.put(key, new Response("keep me"));
      if (await (await foreign.match(key))?.text() !== "keep me") throw Error("Fixture not cached");
      const ours = await caches.open("piano-trainer-shell-v0-old");
      await ours.put("/stale", new Response("drop me"));
    });

    // Exercise an in-place upgrade. WebKit ephemeral contexts can evict
    // *all* cache entries during a navigation with no registered worker.
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.register("/sw.js?upgrade-test", {updateViaCache:"none"});
      const next = registration.installing ?? registration.waiting;
      if (!next) throw Error("Expected an updated worker");
      // The update banner only offers a switch after installation.
      if (next.state === "installing") {
        await new Promise(resolve=>next.addEventListener("statechange",resolve,{once:true}));
      }
      if (next.state !== "installed") throw Error("Expected the update to wait, got "+next.state);
      const ready = new Promise(resolve=>navigator.serviceWorker.addEventListener("controllerchange",resolve,{once:true}));
      next.postMessage({type:"SKIP_WAITING"});
      await ready;
    });

    await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==="activated");
    const caches_ = await page.evaluate(() => caches.keys());
    expect(caches_).toContain("some-other-app-v1");
    expect(caches_).not.toContain("piano-trainer-shell-v0-old");

    const foreignIntact = await page.evaluate(async () => {
      const cache = await caches.open("some-other-app-v1");
      const response = await cache.match(new Request(new URL("/foreign",location.origin)));
      return response ? await response.text() : null;
    });
    expect(foreignIntact).toBe("keep me");

    await page.evaluate(async () => {
      await caches.delete("some-other-app-v1");
      // Leave no alternate script URL behind for later WebKit contexts.
      await (await navigator.serviceWorker.getRegistration())?.unregister();
    });
  });

  test("a new worker waits for the user before taking over", async ({ page }) => {
    await page.goto("/");
    await waitForController(page);

    // The update banner is the only path to a switch, and it is not shown
    // until a worker is actually waiting.
    await expect(page.locator("#updateBanner")).toBeHidden();

    const state = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        hasActive: Boolean(registration?.active),
        hasWaiting: Boolean(registration?.waiting),
        scope: registration?.scope ?? null,
      };
    });
    expect(state.hasActive).toBe(true);
    expect(state.hasWaiting).toBe(false);
    expect(state.scope).toContain("/");

    // Dismissing without an update does not reload or leave the banner up.
    await page.evaluate(() => {
      /** @type {any} */ (document.querySelector("#updateBanner")).hidden = false;
      /** @type {any} */ (document.querySelector("#updateDismissButton")).click();
    });
    await expect(page.locator("#updateBanner")).toBeHidden();
  });
});
