/**
 * Unit tests for the bounded decoded-sample cache (D6).
 */

import assert from "node:assert/strict";
import {
  DEFAULT_LIMIT_BYTES,
  bufferBytes,
  createSampleCache,
  neededPitchRange,
  sampleKey,
} from "../apps/web/src/sample-cache.js";

/** A fake AudioBuffer of a given byte size (Float32, mono). */
function fakeBuffer(bytes, { channels = 1 } = {}) {
  return { length: bytes / 4 / channels, numberOfChannels: channels };
}

assert.equal(bufferBytes(fakeBuffer(4096)), 4096);
assert.equal(bufferBytes({ length: 1000, numberOfChannels: 2 }), 8000);
assert.equal(bufferBytes(undefined), 0);
assert.equal(sampleKey(60, 7), "60:7");
assert.equal(DEFAULT_LIMIT_BYTES, 128 * 1024 * 1024);

// ---------------------------------------------------------------------------
// Accounting and LRU eviction
// ---------------------------------------------------------------------------

{
  const cache = createSampleCache({ limitBytes: 300 });
  const put = (pitch, bytes) =>
    cache.put({ key: sampleKey(pitch, 7), pitch, velocityLayer: 7, buffer: fakeBuffer(bytes) });

  assert.deepEqual(put(60, 100), { admitted: true, evicted: [] });
  put(61, 100);
  put(62, 100);
  assert.equal(cache.bytes, 300);
  assert.equal(cache.size, 3);

  // Using 60 and 62 makes 61 the least recently used.
  cache.get("60:7");
  cache.get("62:7");

  const fourth = put(63, 100);
  assert.equal(fourth.admitted, true);
  assert.deepEqual(fourth.evicted.map((entry) => entry.key), ["61:7"]);
  assert.equal(cache.bytes, 300, "the budget is held, not exceeded");
  assert.equal(cache.has("61:7"), false);
  assert.equal(cache.has("60:7"), true);
  assert.equal(cache.get("61:7"), undefined);
}

// ---------------------------------------------------------------------------
// A buffer feeding a sounding voice is never evicted
// ---------------------------------------------------------------------------

{
  const cache = createSampleCache({ limitBytes: 200 });
  const put = (pitch, bytes) =>
    cache.put({ key: sampleKey(pitch, 7), pitch, velocityLayer: 7, buffer: fakeBuffer(bytes) });

  put(60, 100);
  put(61, 100);
  cache.acquire("60:7");          // 60 is sounding
  cache.get("61:7");              // and 61 is the more recently used one

  // The new sample can only take 60's place, but 60 is sounding: the cache
  // evicts 61 instead.
  const third = put(62, 100);
  assert.equal(third.admitted, true);
  assert.deepEqual(third.evicted.map((entry) => entry.key), ["61:7"]);
  assert.equal(cache.has("60:7"), true, "a sounding buffer survives eviction");

  // Once the voice ends the buffer becomes evictable again.
  cache.release("60:7");
  const fourth = put(63, 100);
  assert.deepEqual(fourth.evicted.map((entry) => entry.key), ["60:7"]);

  // Several voices on one buffer are counted, not overwritten.
  cache.acquire("62:7");
  cache.acquire("62:7");
  cache.release("62:7");
  const fifth = put(64, 100);
  assert.deepEqual(fifth.evicted.map((entry) => entry.key), ["63:7"]);
  assert.equal(cache.has("62:7"), true, "still one voice on it");
  cache.release("62:7");
  assert.equal(cache.clearEvictable().length, 2);
  assert.equal(cache.bytes, 0);
}

// ---------------------------------------------------------------------------
// Pinned starter samples stay, and are admitted even over the limit
// ---------------------------------------------------------------------------

{
  const cache = createSampleCache({ limitBytes: 200 });
  cache.put({ key: "60:7", pitch: 60, velocityLayer: 7, buffer: fakeBuffer(100), pinned: true });
  cache.put({ key: "61:7", pitch: 61, velocityLayer: 7, buffer: fakeBuffer(100) });

  const third = cache.put({ key: "62:7", pitch: 62, velocityLayer: 7, buffer: fakeBuffer(100) });
  assert.deepEqual(third.evicted.map((entry) => entry.key), ["61:7"]);
  assert.equal(cache.has("60:7"), true, "a pinned buffer is not evicted");

  // Pinned admission is allowed to exceed the budget: first-play readiness
  // beats the byte target.
  const pinnedOverflow = cache.put({
    key: "63:7", pitch: 63, velocityLayer: 7, buffer: fakeBuffer(500), pinned: true,
  });
  assert.equal(pinnedOverflow.admitted, true);
  assert.ok(cache.bytes > cache.limitBytes);

  // An unpinned one is refused instead of blowing the budget further.
  const refused = cache.put({ key: "64:7", pitch: 64, velocityLayer: 7, buffer: fakeBuffer(100) });
  assert.equal(refused.admitted, false);
  assert.equal(cache.has("64:7"), false);
  assert.equal(cache.stats().rejected, 1);

  cache.unpin("63:7");
  assert.deepEqual(cache.clearEvictable().map((entry) => entry.key), ["63:7"]);
  assert.equal(cache.has("60:7"), true);
}

// ---------------------------------------------------------------------------
// Decodes are reserved against the same budget
// ---------------------------------------------------------------------------

{
  const cache = createSampleCache({ limitBytes: 1000 });
  cache.put({ key: "60:7", pitch: 60, velocityLayer: 7, buffer: fakeBuffer(400) });

  const first = cache.reserveDecode(400);
  assert.equal(first.fits, true);
  assert.equal(cache.stats().decodingBytes, 400);

  // 400 stored + 400 decoding leaves room for 200, so a 400-byte decode has to
  // evict the stored one.
  const second = cache.reserveDecode(400);
  assert.equal(second.fits, true);
  assert.deepEqual(second.evicted.map((entry) => entry.key), ["60:7"]);

  // A third does not fit at all, and is reported rather than overshooting.
  const third = cache.reserveDecode(400);
  assert.equal(third.fits, false);
  assert.equal(cache.stats().decodingBytes, 800);

  cache.finishDecode(400);
  cache.finishDecode(400);
  assert.equal(cache.stats().decodingBytes, 0);
}

// ---------------------------------------------------------------------------
// Limit changes and statistics
// ---------------------------------------------------------------------------

{
  const cache = createSampleCache({ limitBytes: 400 });
  for (const pitch of [60, 61, 62, 63]) {
    cache.put({ key: sampleKey(pitch, 7), pitch, velocityLayer: 7, buffer: fakeBuffer(100) });
  }
  cache.acquire("63:7");
  cache.pin("60:7");

  const stats = cache.stats();
  assert.equal(stats.bytes, 400);
  assert.equal(stats.entries, 4);
  assert.equal(stats.pinnedBytes, 100);
  assert.equal(stats.activeBytes, 100);

  // Halving the budget evicts the LRU evictable buffers immediately.
  const evicted = cache.setLimitBytes(200);
  assert.deepEqual(evicted.map((entry) => entry.key), ["61:7", "62:7"]);
  assert.equal(cache.bytes, 200);
  assert.equal(cache.limitBytes, 200);

  // A zero limit means "unbounded" for callers that disable the budget.
  const unbounded = createSampleCache({ limitBytes: 0 });
  unbounded.put({ key: "60:7", pitch: 60, velocityLayer: 7, buffer: fakeBuffer(10 ** 7) });
  assert.equal(unbounded.has("60:7"), true);
  assert.equal(unbounded.reserveDecode(10 ** 9).fits, true);
}

// ---------------------------------------------------------------------------
// The pitch range a document actually needs
// ---------------------------------------------------------------------------

assert.deepEqual(
  neededPitchRange([{ pitch: 60 }, { pitch: 48 }, { pitch: 72 }]),
  { minPitch: 45, maxPitch: 75 },
);
// Clamped to the sampled instrument and tolerant of junk.
assert.deepEqual(
  neededPitchRange([{ pitch: 21 }, { pitch: 108 }, { pitch: Number.NaN }, null]),
  { minPitch: 21, maxPitch: 108 },
);
assert.equal(neededPitchRange([]), null);
assert.equal(neededPitchRange(undefined), null);
assert.deepEqual(neededPitchRange([{ pitch: 60 }], { pad: 0 }), { minPitch: 60, maxPitch: 60 });

console.log("Sample cache tests passed.");
