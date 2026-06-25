# P32 Page Load Sample Preload Report

## 1. Summary

Added a **best-effort page-load sample preload** that begins fetching and decoding piano samples (Salamander Multi, 30 pitches × 3 velocity layers = 120 samples) as soon as the app module initialises, before any user interaction. The preload uses `requestIdleCallback` (with `setTimeout` fallback for Safari < 15), creates an `AudioContext` in `suspended` state, and decodes samples via `decodeAudioData()` — which works on suspended contexts without violating browser autoplay policy. No audible output is produced.

A **user-gesture resume fallback** is also installed: on the first `pointerdown`/`keydown`/`touchstart` event, the AudioContext is resumed and `warmupSamples()` is called as a second chance. This helps Safari/iOS and other browsers that block `AudioContext.resume()` until a user gesture.

The existing P31 `warmupSamples()` after song load is preserved as a fallback — if page-load preload already succeeded it becomes a near-instant no-op; if preload failed or was blocked, warmup retries with `resume()`.

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `apps/web/src/audio-engine.js` | Added `preloadSamples()`, `_ensureContext()`, state tracking (`preloadStatus`, `_preloadPromise`). Updated `warmupSamples()` to retry after preload failure and short-circuit on cached samples. | Core preload logic |
| `apps/web/src/main.js` | Added `schedulePreload()` via `requestIdleCallback`, `installGestureResume()` for first-touch resume. | Page-load integration |
| `tests/audio-engine.test.js` | New file: 14 unit tests with Web Audio mocks. | Test coverage for P32 |

## 3. AudioEngine Changes

### `preloadSamples()` (new)

- Creates AudioContext in `suspended` state via `_ensureContext()` — **never calls `resume()`**
- Calls `loadSamples()` which fetches manifest + 120 WAV files, decodes them
- Idempotent: stores `_preloadPromise` and returns it on subsequent calls
- Catches all errors silently; resolves to `boolean`
- Sets `preloadStatus` ∈ {`idle`, `loading`, `ready`, `blocked`, `error`}

### `_ensureContext()` (new)

- Creates `AudioContext` if missing or closed, without calling `resume()`
- Returns `null` if browser blocks AudioContext creation entirely
- Used by `preloadSamples()` only; `resume()` is unchanged

### `warmupSamples()` (updated)

- Now returns `this.samples != null` instead of `false` when `resume()` is blocked but samples already decoded from preload
- Resets failed `sampleLoadPromise` before retrying (allows recovery after preload network failure)
- Short-circuits: if samples already loaded from preload, `loadSamples()` returns the cached Map immediately

### No-audible-sound guarantee

- `preloadSamples()` never calls `AudioContext.resume()`, never creates source nodes, never connects to `destination`
- `_ensureContext()` leaves the context in `suspended` state
- `decodeAudioData()` decodes raw PCM buffers — no audio path to speakers

## 4. Page Load Preload

### When scheduled

After `const audio = new AudioEngine()` in `main.js` (module init), `schedulePreload()` is called synchronously.

### Scheduling mechanism

```js
if (typeof requestIdleCallback === "function") {
  requestIdleCallback(run, { timeout: 2000 });  // max 2s deferral
} else {
  setTimeout(run, 250);  // Safari fallback
}
```

### Non-blocking behavior

- `schedulePreload()` does not `await` the preload promise — it fires and forgets
- `requestIdleCallback` defers work until the browser's idle periods
- The 120-sample fetch + decode happens asynchronously; UI renders immediately
- `warmupSamples()` after song load provides a second chance on the critical path

### Error handling

- All errors inside `preloadSamples()` are caught and stored in `preloadStatus`
- No user-visible error message on preload failure
- `console.warn` from `loadSamples()` is the only output (existing behavior)

## 5. User Gesture Resume

### Events used

- `pointerdown` (covers mouse and touch — fires before `click`)
- `keydown` (covers keyboard users)
- `touchstart` (covers mobile browsers that fire touch before pointer)

### Once behavior

All three listeners are registered with `{ once: false, passive: true }` and are manually removed after the first one fires. The handler:

1. Calls `audio.resume()` to transition AudioContext from suspended → running
2. Calls `audio.warmupSamples()` as a fallback preload
3. Removes all three listeners

### Safari/autoplay reasoning

Safari requires a user gesture before `AudioContext.resume()` can succeed. By listening for the first interaction event (any pointer or key press anywhere on the document), we ensure that by the time the user clicks "Play" or presses a piano key, the AudioContext is already running and samples are (likely) already decoded. No duplicate sound occurs because the gesture handler only resumes the context and loads samples — it never calls `playNote()`.

## 6. Tests Updated

### Unit tests (`tests/audio-engine.test.js`) — 14 tests

| Test | What it verifies |
|---|---|
| `preloadSamples → decodes samples and returns true` | Basic preload works with mock fetch + decode |
| `preloadSamples → idempotent` | Second call returns same promise; third after completion returns `true` |
| `preloadSamples → handles fetch failure, allows retry` | Manifest 404 → error status; retry succeeds after reset |
| `preloadSamples → handles individual decode failures` | Corrupted WAV files skip without crashing |
| `preloadSamples → handles blocked AudioContext creation` | Browser blocks → `blocked` status |
| `preloadSamples → never calls resume` | Confirms no audible output |
| `preloadSamples → state transitions` | idle→loading→ready path |
| `_ensureContext → creates suspended context` | Context created in suspended state, idempotent |
| `warmupSamples → creates context, loads samples` | Baseline warmup behavior |
| `warmupSamples → no-op when samples already preloaded` | Returns `true` instantly when samples cached |
| `warmupSamples → retries after preload failure` | Resets failed promise and retries fetch |
| `warmupSamples → handles resume rejection` | Graceful degradation |
| `playNote → works after preloadSamples without extra warmup` | Full play path after preload |
| `playNote → synth fallback when preload fails` | Synth fallback when no samples available |

### E2E / console checks

The existing E2E test "demo load does not produce unexpected console errors" (`tests/e2e/ui-smoke.spec.js:510`) verifies no unexpected console errors on initial page load. Preload-related 404s for the manifest (test environment limitation) are expected and not treated as errors.

### Coverage preserved

All 34 JS unit tests, 149 Python tests, 156 E2E tests, and 4 visual snapshot tests continue to pass.

## 7. Performance / Browser Policy

### Sample load timing

- 30 pitches × 3 velocity layers = 120 WAV files
- Fetched in parallel, decoded sequentially (existing behavior — parallel decodes can overwhelm the browser's decoder thread)
- Typical decode time: 1–3 seconds on modern hardware
- Preload starts after initial render (via `requestIdleCallback`) — does not block first paint

### Possible blocked resume

- `preloadSamples()` works even if `AudioContext` is banned from resuming — it only needs a created context
- Some browsers (Safari iOS) may block `AudioContext` constructor itself; `_ensureContext()` catches this and sets `preloadStatus = "blocked"`
- The user-gesture handler provides a second chance

### Fallback path

1. Page load → `preloadSamples()` starts (best-effort, silent failure)
2. First user interaction → gesture handler calls `resume()` + `warmupSamples()` (retry)
3. Song/MIDI/Demo load → `warmupSamples()` (P31, preserved) — retries with full resume
4. Play button → `playNote()` calls `resume()` internally, then `pickSample()` → `loadSamples()` (last-chance fetch)

## 8. Verification

| Command | Result | Notes |
|---|---|---|
| `node tests/run-all.mjs` | 34 passed, 0 failed | All JS tests green |
| `.venv/bin/python3 -m pytest tests/ -v` | 149 passed | All Python tests green |
| `npm run build` | Success (233ms) | Production build clean |
| `npm run test:e2e` | 156 passed | All E2E green |
| `npm run test:visual` | 4 passed | Visual snapshots unchanged |

## 9. Visual Snapshots

**Not changed.** All 4 visual snapshot tests pass — canvas rendering, keyboard display, and layout are unaffected by the audio preload changes.

## 10. Remaining Risks

### High

- (none identified)

### Medium

- **Safari iOS AudioContext constructor blocking**: Some iOS versions may throw when constructing `AudioContext` outside a user gesture. The `_ensureContext()` catch + gesture handler + P31 warmup chain provides three fallback layers, so the practical risk is low.
- **120-sample fetch storm on slow connections**: The preload fetches all 120 WAV files in parallel. On very slow connections this could saturate bandwidth. Mitigation: `requestIdleCallback` defers until network idle; `warmupSamples()` on song load retries. Could add progressive loading in a future iteration.

### Low

- **Sample manifest 404 in test environment**: The E2E static server (`python3 -m http.server`) serves from `apps/web/`, so `/piano/salamander-multi/manifest.json` returns 404. This is a pre-existing limitation of the test setup — in production (Vite dev or build), Vite resolves asset paths correctly. The preload fails silently and warmup retries on song load.
- **Duplicate AudioContext from gesture handler + Play button**: The gesture handler calls `resume()` which only creates the context once (idempotent). The later `playNote()` also calls `resume()` which is a no-op on an already-running context. No double-context risk.

## 11. Suggested Next Step

**P33: Progressive sample loading** — Instead of loading all 120 samples at once, load a "starter set" (middle C octave, 1 velocity layer = ~12 samples) first for near-instant readiness, then progressively load the remaining samples in the background. This would reduce first-play latency further, especially on slow connections.
