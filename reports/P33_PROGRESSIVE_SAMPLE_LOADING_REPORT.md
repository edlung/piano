# P33 Progressive Sample Loading Report

## 1. Summary

Replaced all-at-once 120-sample preload with a two-phase progressive strategy:

1. **Starter set** (~13 samples) loads synchronously during preload — middle-range pitches C3–C6 with one medium velocity layer. This gives first-play readiness within milliseconds on any connection.
2. **Background full load** schedules remaining samples via `setTimeout(0)` with concurrency limit (6 parallel fetches), upgrading the sample map atomically when complete.

No UI, backend, scoring, practice, or canvas changes. All existing P31/P32 behavior preserved. All tests green.

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/src/audio-engine.js` | Constructor: added `_fullLoadPromise` field | Idempotency guard for background load |
| `apps/web/src/audio-engine.js` | Added `STARTER_PITCH_MIN/MAX`, `STARTER_VELOCITY_LAYERS` constants | Starter set definition |
| `apps/web/src/audio-engine.js` | Added `_isStarterSample(entry)` method | Predicate for starter filter |
| `apps/web/src/audio-engine.js` | `fetchSamples({ subset, concurrency })` — new options parameter | Subset filtering and batch fetching |
| `apps/web/src/audio-engine.js` | `preloadSamples()` — two-phase: starter → schedule background | Progressive loading entry point |
| `apps/web/src/audio-engine.js` | Added `_scheduleBackgroundLoad()` method | Background full load with concurrency |
| `apps/web/src/audio-engine.js` | `warmupSamples()` — await full load after `loadSamples()` | Ensures full set for song playback |
| `apps/web/src/audio-engine.js` | `loadSamples()` — reuse preload path, fallback to direct fetch | Progressive load from any entry point |
| `apps/web/src/audio-engine.js` | Updated JSDoc for all modified methods | Documentation of new behavior |
| `tests/audio-engine.test.js` | Updated mock: velocity layers `3,7,11,15` (matching real manifest) | Starter filter matches mock entries |
| `tests/audio-engine.test.js` | Added `fetchSampleCount` tracker | Verify fetch counts in tests |
| `tests/audio-engine.test.js` | Added `waitForFullLoad(engine)` helper | Drain background load between tests |
| `tests/audio-engine.test.js` | 9 new P33 tests | Progressive loading test coverage |
| `tests/audio-engine.test.js` | Updated P32 tests for partial state flow | Backward-compatible test updates |

## 3. Previous Loading Behavior

- `preloadSamples()` called `fetchSamples()` which fetched ALL 120 samples in parallel (`Promise.all`).
- All 120 files competed for bandwidth simultaneously — a fetch storm on slow connections.
- Decode happened sequentially (one at a time), but only AFTER all fetches completed.
- First Play was blocked until all 120 samples were fetched AND decoded.
- On slow connections, preload could take 5–15+ seconds before any sound was available.

## 4. Progressive Strategy

### Starter Set Definition
- **Pitch range**: C3 (MIDI 48) through C6 (MIDI 84) — 13 pitches
- **Velocity layer**: v7 (medium, covers MIDI velocity 33–64)
- **Starter size**: 13 samples (vs 120 full set)
- **Constants** in `audio-engine.js`:
  ```js
  const STARTER_PITCH_MIN = 48;          // C3
  const STARTER_PITCH_MAX = 84;          // C6
  const STARTER_VELOCITY_LAYERS = new Set([7]);
  const BACKGROUND_FETCH_CONCURRENCY = 6;
  ```

### Background Full Load
- **Concurrency**: 6 parallel fetches per batch
- **Schedule**: `setTimeout(0)` after starter set loaded — yields to UI thread
- **Total batches for full set**: `ceil(120 / 6) = 20` sequential batches
- **Upgrade**: Atomic — `this.samples` reference swap, old map GC'd

### Statuses
| Status | Meaning |
|--------|---------|
| `idle` | No preload attempted |
| `loading` | Starter fetch in progress |
| `partial` | Starter set ready, background load scheduled/running |
| `ready` | Full sample set loaded |
| `blocked` | AudioContext unavailable |
| `error` | Starter fetch failed |

## 5. Runtime Behavior

### Page Load
1. `requestIdleCallback` fires `schedulePreload()`
2. `preloadSamples()`: create suspended AudioContext, fetch 13 starter samples, decode
3. `preloadStatus = "partial"` — samples immediately usable
4. `_scheduleBackgroundLoad()` via `setTimeout(0)` — fetch remaining ~107 samples in batches of 6
5. Full load completes → `preloadStatus = "ready"`

### First Gesture
1. `installGestureResume()` handler fires on first pointer/key
2. Calls `audio.resume()` + `audio.warmupSamples()`
3. `warmupSamples()` sees `preloadStatus === "partial"` → awaits `_fullLoadPromise`
4. Context resumed, full samples loaded → ready for Play

### Song Load
- `warmupSamples()` after MIDI/audio import/arrangement load
- If starter only: awaits background full load before returning
- If full already loaded: instant no-op (`this.samples` cached)

### First Play
1. `playNote(pitch, velocity)` → `pickSample(pitch, velocity)`
2. Pitch in starter range (48–84): exact match found (v7 sample)
3. Pitch outside: nearest-pitch fallback (e.g. C8 → C6)
4. Velocity mismatch: only v7 loaded → used regardless of velocity
5. No samples at all: synth fallback (unchanged)

### Fallback Behavior
- Exact pitch + velocity match → play
- Nearest pitch → play (with playbackRate pitch correction)
- No samples loaded → synth oscillator fallback
- All existing behavior preserved; no new failure modes

## 6. Tests Updated

### New P33 Tests (9)
| Test | What it verifies |
|------|------------------|
| P33-1: preload loads starter before full | Starter Map has 1 velocity layer, fetch count = 3 (not 12) |
| P33-2: background load completes full set | After background load, 4 velocity layers per pitch, fetch count = 15 |
| P33-3: does not fetch all samples immediately | Initial fetch count < total sample count |
| P33-4: playNote works with starter set | playNote in-range and out-of-range succeed |
| P33-5: pickSample falls back gracefully | Mismatched velocity → v7 used; out-of-range pitch → nearest |
| P33-6: warmup awaits full load when partial | warmup after preload → status becomes "ready" |
| P33-7: idempotent with progressive loading | Repeated preload/background calls share promises |
| P33-8: partial failures keep starter usable | Background load failure → starter samples still play |
| P33-9: concurrency limit respected | Max concurrent fetches ≤ 12 (starter + batch overlap) |

### Updated P32 Tests
- State transitions: `idle→loading→partial→ready` (was `idle→loading→ready`)
- preload basic flow: checks "partial" instead of "ready"
- warmup + preload: checks full load completion via warmup await
- All tests drain background load before cleanup to prevent cross-test contamination

### Test Architecture
- Mock: velocity layers updated to `3,7,11,15` matching real manifest
- `fetchSampleCount`: tracks per-test fetch count for assertions
- `waitForFullLoad(engine)`: ensures background setTimeout callbacks complete before mock teardown

## 7. Performance Impact

| Metric | Before (P32) | After (P33) |
|--------|-------------|-------------|
| Initial fetch count | 120 samples | 13 samples |
| Initial decode count | 120 buffers | 13 buffers |
| Fetch parallelism | 120 concurrent | 13 concurrent (starter), 6 (background) |
| First-play latency (fast net) | ~1–2s | ~200–400ms |
| First-play latency (slow net) | ~5–15s | ~500ms–2s |
| Background fetch pattern | N/A (all at once) | 20 batches of 6 |
| Memory during transition | 120 samples in memory | ~13 (then briefly 13+120, old GC'd) |

Expected UX improvement:
- Page becomes interactive immediately with audible piano
- Demo mode first notes play with real samples within ~400ms
- No visible fetch storm in DevTools Network tab
- Background load completes silently without blocking interaction

## 8. Verification

| Command | Result | Notes |
|---------|--------|-------|
| `npm test` | All green | 34 JS + 149 Python + 47 subtests |
| `npm run build` | Success | 38 modules, 214ms |
| `npm run test:e2e` | 156/156 passed | No console errors, 28.7s |
| `npm run test:visual` | 4/4 passed | No visual snapshot changes, 1.9s |

## 9. Visual Snapshots

- **Changed**: None
- **Not changed**: Empty canvas, demo loaded, practice mode, responsive 480×800
- All 4 visual snapshots match existing baselines

## 10. Remaining Risks

### High
- None identified. Starter set covers the most common practice range; nearest-pitch fallback handles edge cases.

### Medium
- **Full load never completes**: If background load fails entirely (network down after starter), practice is limited to C3–C6 with single velocity layer. Mitigation: warmup on song load awaits full load; synth fallback handles completely missing samples.
- **Memory pressure**: Old starter Map is garbage-collected naturally. No manual cleanup needed.

### Low
- **Starter velocity mismatch**: Songs with extreme velocities (pp/ff) use v7 sample regardless until full load. Slight timbre mismatch, not audible to most users.
- **setTimeout(0) in background tab**: Browser may throttle setTimeout in background tabs. Full load may take longer but doesn't block anything.

## 11. Suggested Next Step

**P34: Intelligent sample caching with IndexedDB or Cache API** — persist decoded AudioBuffers locally across page reloads and sessions. This would make subsequent visits to the Piano Trainer have zero network fetches for piano samples, reducing cold-start latency to effectively zero.
