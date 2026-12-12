// A navigation and all its static assets always come from one complete release.
// The build embeds its content hash here. A failed install leaves the active
// worker and its shell untouched. There is no automatic mid-song takeover.
const BUILD = "4c6f3680877682358325dd82";
const PREFIX = "piano-trainer-shell-";
const CACHE = PREFIX + BUILD;
const ALLOWED = /^\/(?:index\.html|assets\/[^/?#]+)?$/;

async function install() {
  const response = await fetch("/precache-manifest.json", { cache: "no-store" });
  if (!response.ok) throw Error("Missing release manifest");
  const manifest = await response.json();
  if (manifest.version !== BUILD || !Array.isArray(manifest.files) ||
      !manifest.files.includes("/index.html") || !manifest.files.includes("/") ||
      !manifest.files.every(path => ALLOWED.test(path))) throw Error("Mixed release");
  const cache = await caches.open(CACHE);
  // addAll commits the batch atomically and rejects the entire install on a 404.
  await cache.addAll(manifest.files.map(path => new Request(path, { cache: "reload" })));
  const check = await fetch("/precache-manifest.json", { cache: "no-store" });
  if (!check.ok || (await check.json()).version !== BUILD) throw Error("Release changed");
}

self.addEventListener("install", event => event.waitUntil(install()));
self.addEventListener("message", event => {
  if (event.data?.type === "SKIP_WAITING") event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || !ALLOWED.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const path = req.mode === "navigate" && (url.pathname === "/" || url.pathname === "/index.html")
      ? "/index.html" : url.pathname;
    return (await cache.match(path)) || fetch(req);
  })());
});
