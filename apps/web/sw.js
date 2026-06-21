// Piano Trainer — Service Worker
// Caches app shell for offline practice.

const CACHE = "piano-trainer-v1";

const PRECACHE = [
  "/",
  "/index.html",
  "/styles.css",
  "/src/main.js",
  "/src/types.js",
  "/src/midi.js",
  "/src/midi-writer.js",
  "/src/arrangement.js",
  "/src/editor.js",
  "/src/piano-utils.js",
  "/src/harmonic-analysis.js",
  "/src/audio-engine.js",
  "/src/playback-scheduler.js",
  "/src/practice-engine.js",
  "/src/progress-store.js",
  "/src/live-evaluator.js",
  "/src/keyboard-input.js",
  "/src/latency-calibration.js",
  "/src/demo-song.js",
  "/src/tutor.js",
  "/src/transpose.js",
  "/src/review.js",
  "/src/report.js",
  "/src/state-store.js",
  "/src/audio-job.js",
  "/src/audio-command.js",
  "/src/audio-import.js",
  "/src/audio-import-ui.js",
  "/src/mock-audio-job.js",
  "/src/neothesia.js",
  "/src/project-store.js",
  "/src/exercise-generator.js",
  "/src/hand-mode.js",
  "/src/loop-practice.js",
  "/src/wait-mode.js",
  "/src/arrangement-import.js",
  "/manifest.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  // Skip non-GET and API requests
  if (event.request.method !== "GET") return;
  if (event.request.url.includes("/api/")) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request).then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, clone));
        }
        return response;
      });
      return cached || fetchPromise;
    })
  );
});
