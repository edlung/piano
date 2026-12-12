// Piano Trainer — service worker (D8).
//
// One worker, one cache, and three rules:
//
//   * the shell (the built HTML, JS and CSS) is precached from the list the
//     build emits, so the app opens offline;
//   * the API and the socket are never cached — they are per-user and
//     per-job, and caching them as public static files is exactly the bug
//     the previous worker had;
//   * the piano sample pack is not precached: it is tens of megabytes, and
//     the app already falls back to its synth without it (D6).
//
// Updates are controlled: a new worker installs and then waits.  The page is
// told, and the user decides when to switch, so a reload cannot swap the app
// out from under a practice session.  Activation deletes only this app's own
// caches and only the entries that are no longer in the manifest.

const CACHE_NAME = "piano-trainer-shell-motion-v2";
const OWN_CACHE_PREFIX = "piano-trainer-";
const PRECACHE_MANIFEST_URL = "/precache-manifest.json";
const MANIFEST_SENTINEL = "/__piano_precache__";
const SHELL_URL = "/index.html";

/** The API and the socket are never served from the cache. */
function isDynamicRequest(url) {
  return url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws");
}

/** The sample pack is streamed on demand, never precached. */
function isSamplePack(url) {
  return url.pathname.startsWith("/piano/");
}

async function readManifest() {
  const response = await fetch(PRECACHE_MANIFEST_URL, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`precache manifest HTTP ${response.status}`);
  }
  const manifest = await response.json();
  const files = Array.isArray(manifest?.files) ? manifest.files.filter((file) => typeof file === "string") : [];
  return { files, version: manifest?.version ?? null };
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      let manifest = { files: [], version: null };
      try {
        manifest = await readManifest();
      } catch (error) {
        // No manifest means a development server: install, promise no offline
        // support, and let every request pass through.
        console.info("SW: no precache manifest; running without offline support", error);
      }

      // One missing file must not fail the whole install — that is what made
      // the previous worker hang on a 404.
      await Promise.all(
        manifest.files.map(async (file) => {
          try {
            await cache.add(new Request(file, { cache: "reload" }));
          } catch (error) {
            console.warn("SW: precache skipped", file, error);
          }
        }),
      );

      await cache.put(
        MANIFEST_SENTINEL,
        new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/json" } }),
      );
    })(),
  );
  // Deliberately no skipWaiting(): the page decides when the new worker takes
  // over (controlled update).
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Drop this app's older caches, and nothing belonging to anyone else.
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(OWN_CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );

      // Prune entries the current manifest no longer lists.
      const cache = await caches.open(CACHE_NAME);
      const sentinel = await cache.match(MANIFEST_SENTINEL);
      if (sentinel) {
        const manifest = await sentinel.json().catch(() => ({ files: [] }));
        const wanted = new Set((manifest.files ?? []).map((file) => new URL(file, self.location.origin).pathname));
        wanted.add(MANIFEST_SENTINEL);
        for (const request of await cache.keys()) {
          const pathname = new URL(request.url).pathname;
          if (!wanted.has(pathname)) {
            await cache.delete(request);
          }
        }
      }

      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  // The page asks for the waiting worker to take over, and only then.
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

/** Cached shell first, network behind it — the app opens with no network. */
async function shellResponse(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    // Matched by URL, not by the Request object: a precached entry was added
    // from inside the worker (mode "no-cors"), but a navigation's own request
    // carries mode "navigate" — Cache.match() on the full Request treats that
    // as a miss even though the URL is exactly the one that was stored.
    const cached = (await cache.match(request.url)) ?? (await cache.match(SHELL_URL)) ?? (await cache.match("/"));
    if (cached) {
      return cached;
    }
    throw error;
  }
}

/** Precached assets are served from the cache; anything else just passes. */
async function assetResponse(request) {
  const cache = await caches.open(CACHE_NAME);
  // Matched by URL: the browser's own fetch for a module script or stylesheet
  // carries mode "cors", but the entry was precached from inside the worker
  // with mode "no-cors" — Cache.match() on the full Request object misses on
  // that mode difference, so every asset would fall through to the network
  // (and fail outright offline) despite being sitting right there in cache.
  const cached = await cache.match(request.url, { ignoreSearch: false });
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  // Only paths the build listed are stored, so the cache cannot grow without
  // bound from ordinary browsing.
  const sentinel = await cache.match(MANIFEST_SENTINEL);
  if (response && response.ok && sentinel) {
    const manifest = await sentinel.json().catch(() => ({ files: [] }));
    const pathname = new URL(request.url).pathname;
    const listed = (manifest.files ?? []).some((file) => new URL(file, self.location.origin).pathname === pathname);
    if (listed) {
      await cache.put(request, response.clone());
    }
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isDynamicRequest(url) || isSamplePack(url)) {
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(shellResponse(request));
    return;
  }
  event.respondWith(assetResponse(request));
});
