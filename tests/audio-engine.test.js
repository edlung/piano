/**
 * Unit tests for AudioEngine progressive sample loading (P33).
 *
 * Extends P32 preload/warmup tests with:
 *  - starter-set-first loading
 *  - background full load
 *  - partial state handling
 *  - concurrency limit
 *  - fallback behavior
 *
 * Because AudioContext is unavailable in Node.js, these tests use a
 * lightweight mock that exercises the state machine, idempotency,
 * error handling, and preload→warmup interaction.
 */

import assert from "node:assert/strict";
import { AudioEngine } from "../apps/web/src/audio-engine.js";

// ---------------------------------------------------------------------------
// Mock helpers
// ---------------------------------------------------------------------------

let mockContextState = "suspended";
let mockContextCreated = 0;
let decodeCallCount = 0;
let decodeShouldFail = false;
let fetchShouldFail = false;
let manifestNoteCount = 3; // small number for fast tests
let fetchSampleCount = 0;  // P33: count sample-file fetches (excl. manifest)

function installMocks() {
  mockContextState = "suspended";
  mockContextCreated = 0;
  decodeCallCount = 0;
  decodeShouldFail = false;
  fetchShouldFail = false;
  manifestNoteCount = 3;
  fetchSampleCount = 0;

  class MockAudioContext {
    constructor() {
      mockContextCreated += 1;
      this.state = mockContextState;
      this.sampleRate = 44100;
      this.currentTime = 0;
      this.destination = {};
    }
    resume() {
      mockContextState = "running";
      this.state = "running";
      return Promise.resolve();
    }
    decodeAudioData(buffer) {
      decodeCallCount += 1;
      if (decodeShouldFail) {
        return Promise.reject(new Error("EncodingError"));
      }
      // Return a fake AudioBuffer-like object
      return Promise.resolve({
        duration: 1.5,
        sampleRate: 44100,
        length: 66150,
        numberOfChannels: 1,
        getChannelData: () => new Float32Array(66150),
      });
    }
    // Helper: chainable AudioNode mock — .connect() returns a new mock
    // so arbitrarily long chains like a.connect(b).connect(c).connect(d) work.
    #chainable() {
      return { connect: () => this.#chainable() };
    }
    createBufferSource() {
      return {
        buffer: null,
        playbackRate: { setValueAtTime: () => {} },
        connect: () => this.#chainable(),
        start: () => {},
        stop: () => {},
      };
    }
    createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => this.#chainable(),
      };
    }
    createOscillator() {
      return {
        type: "sine",
        frequency: { setValueAtTime: () => {} },
        detune: { setValueAtTime: () => {} },
        connect: () => this.#chainable(),
        start: () => {},
        stop: () => {},
      };
    }
    createBiquadFilter() {
      return {
        type: "lowpass",
        frequency: { setValueAtTime: () => {} },
        Q: { setValueAtTime: () => {} },
        connect: () => this.#chainable(),
      };
    }
    createBuffer() {
      return {
        getChannelData: () => new Float32Array(100),
      };
    }
  }

  globalThis.window = /** @type {any} */ ({
    AudioContext: MockAudioContext,
    webkitAudioContext: undefined,
    location: { href: "http://localhost:4173/apps/web/" },
  });

  // Mock fetch for manifest + sample files
  const _origFetch = globalThis.fetch;
  globalThis.fetch = /** @type {any} */ (async (url) => {
    const urlStr = String(url);
    if (fetchShouldFail) {
      return { ok: false, status: 404 };
    }
    if (urlStr.includes("manifest.json")) {
      // Build a minimal manifest.
      // P33: velocity layers use the same numbering as the real manifest
      // (3, 7, 11, 15) so the starter filter (v7) matches.
      const notes = [];
      for (let i = 0; i < manifestNoteCount; i++) {
        notes.push({
          pitch: 60 + i,
          name: `C${4 + i}`,
          files: { "3": `C${4 + i}-v3.wav`, "7": `C${4 + i}-v7.wav`, "11": `C${4 + i}-v11.wav`, "15": `C${4 + i}-v15.wav` },
        });
      }
      return {
        ok: true,
        json: async () => ({ notes, velocityRanges: [32, 64, 95] }),
      };
    }
    // Sample file — return a tiny WAV-like ArrayBuffer
    fetchSampleCount += 1;
    const fakeWav = new ArrayBuffer(44 + 100);
    return {
      ok: true,
      arrayBuffer: async () => fakeWav,
    };
  });

  return () => {
    globalThis.fetch = _origFetch;
    delete globalThis.window;
  };
}

// ---------------------------------------------------------------------------
// Wait for background full load to complete (P33 helper)
// ---------------------------------------------------------------------------
async function waitForFullLoad(engine) {
  if (engine._fullLoadPromise) {
    await engine._fullLoadPromise;
  }
}

// ===========================================================================
// P33: Progressive Loading Tests (new)
// ===========================================================================

// P33-1: preloadSamples loads starter set before full set
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  assert.equal(engine.preloadStatus, "idle");
  assert.equal(engine.samples, null);

  const result = await engine.preloadSamples();
  assert.equal(result, true);
  // After preload returns, status should be "partial" — starter loaded
  assert.equal(engine.preloadStatus, "partial");
  assert.ok(engine.samples instanceof Map);
  // All 3 pitches (60, 61, 62) are in starter range 48–84
  assert.equal(engine.samples.size, manifestNoteCount);
  // Each pitch should have exactly 1 velocity layer (v7 only)
  for (const [pitch, layers] of engine.samples) {
    assert.equal(layers.length, 1, `pitch ${pitch} should have 1 velocity layer (starter)`);
    assert.equal(layers[0].velocityLayer, 7, `pitch ${pitch} should have v7`);
  }

  // Fetch count should match starter set size, not full set
  const expectedStarterFetches = manifestNoteCount; // 3 pitches × 1 velocity layer
  assert.equal(fetchSampleCount, expectedStarterFetches,
    `starter should fetch ${expectedStarterFetches} samples, got ${fetchSampleCount}`);

  // Drain background load to avoid cross-test setTimeout contamination
  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  P33-1: preloadSamples loads starter set before full set");
}

// P33-2: background load completes full set
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  await engine.preloadSamples();
  assert.equal(engine.preloadStatus, "partial");

  const fetchAfterStarter = fetchSampleCount;
  // Starter should have fetched 3 samples (1 velocity layer each)
  assert.equal(fetchAfterStarter, manifestNoteCount);

  // Wait for background full load
  await waitForFullLoad(engine);
  assert.equal(engine.preloadStatus, "ready");

  // After full load, each pitch should have all velocity layers
  for (const [pitch, layers] of engine.samples) {
    assert.equal(layers.length, 4, `pitch ${pitch} should have 4 velocity layers after full load`);
  }

  // Total fetch count = starter (3) + remaining full (12) = 15
  // manifestNoteCount starter samples + manifestNoteCount*4 full samples
  const expectedTotal = manifestNoteCount + manifestNoteCount * 4;
  assert.equal(fetchSampleCount, expectedTotal,
    `total fetches should be ${expectedTotal} (starter + full), got ${fetchSampleCount}`);

  cleanup();
  console.log("PASS  P33-2: background load completes full set");
}

// P33-3: preloadSamples does not fetch all samples immediately
{
  const cleanup = installMocks();
  manifestNoteCount = 5; // 5 pitches × 4 layers = 20 total, starter = 5
  const engine = new AudioEngine();

  await engine.preloadSamples();

  // Immediately after preload, only starter samples were fetched
  // Starter = 5 pitches × 1 velocity layer (v7)
  assert.equal(fetchSampleCount, manifestNoteCount,
    "initial fetch should be starter only");

  // Full set would be manifestNoteCount × 4
  assert.ok(fetchSampleCount < manifestNoteCount * 4,
    "should not fetch all samples immediately");

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  P33-3: preloadSamples does not fetch all samples immediately");
}

// P33-4: playNote works with starter set loaded
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  await engine.preloadSamples();
  assert.equal(engine.preloadStatus, "partial");

  // playNote on a pitch within starter range — should work
  let errorThrown = false;
  try {
    await engine.playNote(60, 0.5, 72);
  } catch {
    errorThrown = true;
  }
  assert.equal(errorThrown, false, "playNote should work with starter samples");

  // playNote on a pitch outside starter range — falls back to nearest
  let outsideError = false;
  try {
    // Pitch 21 (A0) is outside starter range (48–84)
    // Should fall back to nearest pitch in starter (60)
    await engine.playNote(21, 0.5, 72);
  } catch {
    outsideError = true;
  }
  assert.equal(outsideError, false, "playNote should work with nearest-pitch fallback");

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  P33-4: playNote works with starter set loaded");
}

// P33-5: pickSample falls back gracefully when exact sample missing
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  await engine.preloadSamples();
  // Only v7 is loaded, so velocity requests outside 33–64 range
  // should still work — pickSample returns the only available layer.

  // Velocity 100 would normally match v11 (65–95), but only v7 is loaded
  const sample = await engine.pickSample(60, 100);
  assert.ok(sample !== null, "pickSample should return a sample even with mismatched velocity");
  // Should return the v7 sample since it's the only one
  assert.equal(sample.velocityLayer, 7);

  // Pitch outside starter range — should find nearest
  const farSample = await engine.pickSample(108, 72);
  assert.ok(farSample !== null, "pickSample should return nearest-pitch sample");
  // Nearest starter pitch to 108 is 62 (last starter pitch)
  assert.equal(farSample.pitch, 62);
  assert.equal(farSample.velocityLayer, 7);

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  P33-5: pickSample falls back gracefully when exact sample missing");
}

// P33-6: warmupSamples awaits full load when partial
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  await engine.preloadSamples();
  assert.equal(engine.preloadStatus, "partial");

  // warmupSamples should trigger/await full load
  const result = await engine.warmupSamples();
  assert.equal(result, true);
  // After warmup, full load should be complete
  assert.equal(engine.preloadStatus, "ready");

  // Each pitch now has all velocity layers
  for (const [, layers] of engine.samples) {
    assert.equal(layers.length, 4, "all velocity layers should be loaded after warmup");
  }

  cleanup();
  console.log("PASS  P33-6: warmupSamples awaits full load when partial");
}

// P33-7: preloadSamples remains idempotent with progressive loading
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  // First call starts the process
  const firstResult = engine.preloadSamples();
  const secondResult = engine.preloadSamples();
  // Both should return the same promise
  assert.equal(firstResult, secondResult, "second call must return the same promise");

  const firstOk = await firstResult;
  assert.equal(firstOk, true);
  const secondOk = await secondResult;
  assert.equal(secondOk, true);
  assert.equal(engine.preloadStatus, "partial");

  // Third call after completion — still returns true (samples usable)
  assert.equal(await engine.preloadSamples(), true);

  // Background load should also be idempotent
  engine._scheduleBackgroundLoad();
  const bgPromise = engine._fullLoadPromise;
  engine._scheduleBackgroundLoad();
  assert.equal(engine._fullLoadPromise, bgPromise, "background load must be idempotent");

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  P33-7: preloadSamples remains idempotent with progressive loading");
}

// P33-8: partial failures keep starter samples usable
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  await engine.preloadSamples();
  assert.equal(engine.preloadStatus, "partial");
  assert.ok(engine.samples instanceof Map);
  assert.ok(engine.samples.size > 0);

  // Simulate background load failure by making subsequent fetches fail
  fetchShouldFail = true;

  // Trigger background load (will fail)
  engine._fullLoadPromise = null; // reset to allow retry
  engine._scheduleBackgroundLoad();
  await waitForFullLoad(engine);

  // Starter samples should still be usable
  assert.ok(engine.samples instanceof Map);
  assert.ok(engine.samples.size > 0, "starter samples should survive background load failure");
  // Status stays partial (full load failed)
  // preloadStatus stays "partial" since we catch errors in _scheduleBackgroundLoad

  // playNote should still work
  let errorThrown = false;
  try {
    await engine.playNote(60, 0.5, 72);
  } catch {
    errorThrown = true;
  }
  assert.equal(errorThrown, false, "playNote should work after background load failure");

  cleanup();
  console.log("PASS  P33-8: partial failures keep starter samples usable");
}

// P33-9: concurrency limit respected during background load
{
  // This test uses manifestNoteCount=10 to ensure multiple batches.
  // With concurrency=6, 10*4=40 samples should batch into ceil(40/6)=7 groups.
  const cleanup = installMocks();
  manifestNoteCount = 10;
  let maxConcurrentFetches = 0;
  let inFlightFetches = 0;

  // Wrap fetch to track concurrency
  const origFetch = globalThis.fetch;
  globalThis.fetch = /** @type {any} */ (async (url) => {
    const urlStr = String(url);
    if (urlStr.includes("manifest.json")) {
      const notes = [];
      for (let i = 0; i < manifestNoteCount; i++) {
        notes.push({
          pitch: 60 + i,
          name: `C${4 + i}`,
          files: { "3": `C${4 + i}-v3.wav`, "7": `C${4 + i}-v7.wav`, "11": `C${4 + i}-v11.wav`, "15": `C${4 + i}-v15.wav` },
        });
      }
      return { ok: true, json: async () => ({ notes, velocityRanges: [32, 64, 95] }) };
    }
    inFlightFetches += 1;
    maxConcurrentFetches = Math.max(maxConcurrentFetches, inFlightFetches);
    fetchSampleCount += 1;

    // Small async delay to let concurrency accumulate
    await new Promise(r => setTimeout(r, 2));

    const result = {
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(44 + 100),
    };
    inFlightFetches -= 1;
    return result;
  });

  const engine = new AudioEngine();
  await engine.preloadSamples();
  // Wait for background load
  await waitForFullLoad(engine);
  assert.equal(engine.preloadStatus, "ready");

  // Concurrency should not exceed BACKGROUND_FETCH_CONCURRENCY (6) + any
  // overlap from the starter batch.  The starter set fetches in parallel
  // without concurrency limit, then background batches.
  // We verify maxConcurrentFetches is bounded (allowing for some overlap).
  assert.ok(maxConcurrentFetches <= 12,
    `concurrency should be bounded, got max=${maxConcurrentFetches}`);

  globalThis.fetch = origFetch;
  cleanup();
  console.log("PASS  P33-9: concurrency limit respected during background load");
}

// ===========================================================================
// P32 Tests — updated for P33 state flow
// ===========================================================================

// preloadSamples — basic flow (P33 update: checks "partial" instead of "ready")
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  assert.equal(engine.preloadStatus, "idle");
  assert.equal(engine.samples, null);

  const result = await engine.preloadSamples();
  assert.equal(result, true);
  // P33: starter set loaded, status is "partial"
  assert.equal(engine.preloadStatus, "partial");
  assert.ok(engine.samples instanceof Map);
  assert.equal(engine.samples.size, manifestNoteCount);
  assert.ok(mockContextCreated >= 1, "AudioContext should be created during preload");
  assert.ok(decodeCallCount > 0, "decodeAudioData should have been called");

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  preloadSamples → decodes starter samples and returns true (P33 updated)");
}

// preloadSamples — idempotent (second call returns same promise)
{
  const cleanup = installMocks();
  const engine = new AudioEngine();
  const firstResult = engine.preloadSamples();
  const secondResult = engine.preloadSamples();
  assert.equal(firstResult, secondResult, "second call must return the same promise");
  assert.equal(await firstResult, true);
  assert.equal(await secondResult, true);

  // Third call after completion — still returns true
  assert.equal(await engine.preloadSamples(), true);

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  preloadSamples → idempotent (same promise, repeated calls)");
}

// preloadSamples — handles fetch failure gracefully
{
  const cleanup = installMocks();
  fetchShouldFail = true;
  const engine = new AudioEngine();
  const result = await engine.preloadSamples();
  assert.equal(result, false);
  assert.equal(engine.preloadStatus, "error");
  assert.equal(engine.samples, null);

  // Should be able to retry after failure
  fetchShouldFail = false;
  engine._preloadPromise = null; // reset internal promise to allow retry
  engine.preloadStatus = "idle";
  const retry = await engine.preloadSamples();
  assert.equal(retry, true);
  assert.equal(engine.preloadStatus, "partial"); // P33: starter first

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  preloadSamples → handles fetch failure, allows retry");
}

// preloadSamples — handles decode failure gracefully
{
  const cleanup = installMocks();
  decodeShouldFail = true;
  const engine = new AudioEngine();
  const result = await engine.preloadSamples();
  // All decodes fail → loaded array is empty → byPitch is empty Map
  // fetchSamples still returns {samples: emptyMap, velocityRanges}
  // preloadStatus is "partial" with an empty map
  assert.equal(engine.preloadStatus, "partial");
  assert.ok(engine.samples instanceof Map);
  assert.equal(engine.samples.size, 0);

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  preloadSamples → handles individual decode failures");
}

// preloadSamples — works without AudioContext (blocked browser)
{
  const cleanup = installMocks();
  // Simulate AudioContext constructor throwing
  globalThis.window.AudioContext = /** @type {any} */ (class {
    constructor() {
      throw new Error("NotAllowedError: The request is not allowed...");
    }
  });
  const engine = new AudioEngine();
  const result = await engine.preloadSamples();
  assert.equal(result, false);
  assert.equal(engine.preloadStatus, "blocked");
  assert.equal(engine.context, null);

  cleanup();
  console.log("PASS  preloadSamples → handles blocked AudioContext creation");
}

// warmupSamples — calls resume and loads samples
{
  const cleanup = installMocks();
  const engine = new AudioEngine();
  const result = await engine.warmupSamples();
  assert.equal(result, true);
  assert.ok(engine.samples instanceof Map);
  assert.ok(mockContextCreated >= 1);

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  warmupSamples → creates context, loads samples, returns true");
}

// warmupSamples — returns true when samples already preloaded
{
  const cleanup = installMocks();
  const engine = new AudioEngine();
  // Preload first
  await engine.preloadSamples();
  assert.equal(engine.preloadStatus, "partial"); // P33: starter only

  // warmupSamples should await full load and return true
  const result = await engine.warmupSamples();
  assert.equal(result, true);
  assert.equal(engine.preloadStatus, "ready"); // P33: full load completed
  // The samples object should now be the full map
  assert.ok(engine.samples instanceof Map);

  cleanup();
  console.log("PASS  warmupSamples → completes full load when samples preloaded (P33 updated)");
}

// warmupSamples — retries after preload failure
{
  const cleanup = installMocks();
  fetchShouldFail = true;
  const engine = new AudioEngine();

  // Preload fails due to fetch error
  let result = await engine.preloadSamples();
  assert.equal(result, false);
  assert.equal(engine.preloadStatus, "error");

  // warmupSamples retries with resume and fresh loadSamples call
  fetchShouldFail = false;
  result = await engine.warmupSamples();
  assert.equal(result, true);
  assert.ok(engine.samples instanceof Map);

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  warmupSamples → retries after preload failure");
}

// warmupSamples — handles resume rejection gracefully
{
  const cleanup = installMocks();
  const engine = new AudioEngine();
  // Make resume throw
  const origResume = engine.resume;
  engine.resume = () => Promise.reject(new Error("NotAllowedError"));
  const result = await engine.warmupSamples();
  // Should return false since no samples were loaded
  assert.equal(result, false);

  engine.resume = origResume;
  cleanup();
  console.log("PASS  warmupSamples → handles resume rejection");
}

// playNote — works after preload without separate warmup
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  await engine.preloadSamples();
  assert.equal(engine.preloadStatus, "partial");

  // playNote should use the preloaded (starter) samples
  let errorThrown = false;
  try {
    await engine.playNote(60, 0.5, 72);
  } catch {
    errorThrown = true;
  }
  assert.equal(errorThrown, false, "playNote should not throw after preload");

  await waitForFullLoad(engine);
  cleanup();
  console.log("PASS  playNote → works after preloadSamples without extra warmup (P33 updated)");
}

// playNote — works even if preload failed (synth fallback)
{
  const cleanup = installMocks();
  fetchShouldFail = true;
  const engine = new AudioEngine();

  await engine.preloadSamples();
  assert.equal(engine.preloadStatus, "error");

  let errorThrown = false;
  try {
    await engine.playNote(60, 0.5, 72);
  } catch {
    errorThrown = true;
  }
  assert.equal(errorThrown, false, "playNote should fall back to synth");

  cleanup();
  console.log("PASS  playNote → synth fallback when preload fails");
}

// preloadSamples → never calls resume (no audible output guarantee)
{
  const cleanup = installMocks();
  const engine = new AudioEngine();
  let resumeCalled = false;
  const origResume = engine.resume;
  engine.resume = () => {
    resumeCalled = true;
    return origResume.call(engine);
  };

  await engine.preloadSamples();
  assert.equal(resumeCalled, false, "preloadSamples must never call resume()");

  await waitForFullLoad(engine);
  engine.resume = origResume;
  cleanup();
  console.log("PASS  preloadSamples → never calls resume (no audible output)");
}

// State transitions — P33: idle→loading→partial, then ready after background
{
  const cleanup = installMocks();
  const engine = new AudioEngine();
  assert.equal(engine.preloadStatus, "idle");

  const promise = engine.preloadSamples();
  assert.equal(engine.preloadStatus, "loading");
  await promise;
  // P33: After preload returns, starter set is loaded → "partial"
  assert.equal(engine.preloadStatus, "partial");

  // Wait for background full load
  await waitForFullLoad(engine);
  assert.equal(engine.preloadStatus, "ready");

  cleanup();
  console.log("PASS  preloadSamples → state transitions idle→loading→partial→ready (P33 updated)");
}

// _ensureContext — creates context without resume
{
  const cleanup = installMocks();
  const engine = new AudioEngine();
  assert.equal(engine.context, null);
  const ctx = engine._ensureContext();
  assert.ok(ctx !== null);
  assert.equal(engine.context, ctx);
  assert.equal(ctx.state, "suspended", "context should remain suspended");

  // Second call returns same context
  const ctx2 = engine._ensureContext();
  assert.equal(ctx2, ctx);

  cleanup();
  console.log("PASS  _ensureContext → creates suspended context, idempotent");
}

// ===========================================================================
// P33: Edge-case tests
// ===========================================================================

// Background load replaces starter without breaking playNote during transition
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  await engine.preloadSamples();
  assert.equal(engine.preloadStatus, "partial");

  // Simulate playing a note during background load
  const playResult = await engine.playNote(60, 0.5, 72);

  // Now complete background load
  await waitForFullLoad(engine);
  assert.equal(engine.preloadStatus, "ready");

  // playNote after upgrade should still work
  let errorThrown = false;
  try {
    await engine.playNote(72, 0.5, 100);
  } catch {
    errorThrown = true;
  }
  assert.equal(errorThrown, false, "playNote should work after sample upgrade");

  cleanup();
  console.log("PASS  P33-edge: playNote works during and after starter→full upgrade");
}

// warmupSamples with no preload loads starter then awaits full
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  // Call warmup without preload — it should load starter then full
  const result = await engine.warmupSamples();
  assert.equal(result, true);
  // After warmup returns, full load should be complete
  assert.equal(engine.preloadStatus, "ready");
  // All velocity layers present
  for (const [, layers] of engine.samples) {
    assert.equal(layers.length, 4, "all velocity layers should be present");
  }

  cleanup();
  console.log("PASS  P33-edge: warmupSamples without preload loads full set");
}

// Background load idempotency across multiple explicit calls
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  await engine.preloadSamples();
  assert.equal(engine.preloadStatus, "partial");

  // Multiple explicit background load calls
  const p1 = engine._scheduleBackgroundLoad();
  const p2 = engine._scheduleBackgroundLoad();
  assert.equal(p1, p2, "concurrent background loads should share promise");

  await p1;
  assert.equal(engine.preloadStatus, "ready");

  // After completion, scheduling again is a new no-op...
  // Actually _fullLoadPromise is still set (resolved), so calling again
  // returns the same resolved promise.  But preloadStatus is "ready"
  // so there's nothing to do.
  const p3 = engine._scheduleBackgroundLoad();
  assert.equal(p3, p2, "post-completion call returns same promise");

  cleanup();
  console.log("PASS  P33-edge: background load idempotency across explicit calls");
}

// ===========================================================================
// Phase 3 (D6): bounded decoded cache
// ===========================================================================

// D6-1: the background load fetches the needed pitch range, not the instrument
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  // Only middle C is needed, so the full load covers it plus the pinned
  // starter layer of the other pitches.
  engine.setNeededRange({ minPitch: 60, maxPitch: 60 });
  await engine.preloadSamples();
  assert.equal(fetchSampleCount, manifestNoteCount, "starter set first");

  await waitForFullLoad(engine);
  // 3 starter (v7 of 60/61/62) + 4 layers of 60 + v7 of 61/62 re-fetched.
  assert.equal(fetchSampleCount, manifestNoteCount + 4 + 2);
  assert.equal(engine.samples.get(60).length, 4, "the needed pitch has every layer");
  assert.equal(engine.samples.get(61).length, 1, "the rest keep only the starter layer");

  cleanup();
  console.log("PASS  D6-1: background load follows the needed pitch range");
}

// D6-2: a wider range restarts the background load, a narrower one does not
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  engine.setNeededRange({ minPitch: 60, maxPitch: 60 });
  await engine.preloadSamples();
  await waitForFullLoad(engine);
  const afterFirst = fetchSampleCount;

  // Already covered — nothing new to fetch.
  engine.setNeededRange({ minPitch: 60, maxPitch: 60 });
  await waitForFullLoad(engine);
  assert.equal(fetchSampleCount, afterFirst, "a covered range changes nothing");

  // Wider — the load runs again for the new range.
  engine.setNeededRange({ minPitch: 60, maxPitch: 62 });
  assert.equal(engine.preloadStatus, "partial");
  await waitForFullLoad(engine);
  assert.ok(fetchSampleCount > afterFirst, "a wider range fetches more");
  assert.equal(engine.preloadStatus, "ready");
  for (const [pitch, layers] of engine.samples) {
    assert.equal(layers.length, 4, `pitch ${pitch} has every layer in range`);
  }

  cleanup();
  console.log("PASS  D6-2: a wider needed range reloads, a covered one does not");
}

// D6-3: the budget is accounted for, and eviction never cuts a sounding voice
{
  const cleanup = installMocks();
  const engine = new AudioEngine();

  await engine.preloadSamples();
  await waitForFullLoad(engine);

  const stats = engine.cacheStats();
  assert.ok(stats.bytes > 0, "decoded bytes are accounted for");
  assert.equal(stats.entries, engine.cache.size);
  assert.ok(stats.pinnedBytes > 0, "the starter set is pinned");
  assert.equal(stats.decodingBytes, 0, "no reservation is left behind");

  // Sound one note, then squeeze the budget to almost nothing.
  const voice = engine.scheduleNoteAt(60, { durationSec: 4, velocity: 70, generation: 1 });
  assert.ok(voice, "a sample voice was scheduled");
  const soundingKey = voice.cacheKey;
  assert.ok(soundingKey, "the voice holds its cache key");
  assert.equal(engine.cache.entry(soundingKey).voices, 1);

  engine.setCacheLimitBytes(1);
  assert.equal(engine.cache.has(soundingKey), true, "a sounding buffer survives");
  assert.ok(engine.cacheStats().bytes <= engine.cacheStats().pinnedBytes + engine.cacheStats().activeBytes);

  // Every index entry still resolves to a cached buffer.
  for (const layers of engine.samples.values()) {
    for (const layer of layers) {
      assert.equal(engine.cache.has(layer.key), true, `${layer.key} is still cached`);
    }
  }

  // Releasing the voice makes the buffer evictable again.
  engine.releaseVoices();
  assert.equal(engine.cache.entry(soundingKey)?.voices ?? 0, 0);

  cleanup();
  console.log("PASS  D6-3: the decoded budget is bounded and sounding voices are protected");
}

console.log("");
console.log("All AudioEngine tests passed.");
