import assert from "node:assert/strict";
import {
  MIN_VISIBLE_BEATS,
  MAX_VISIBLE_BEATS,
  visibleBeatsForSize,
  DEFAULT_PLAYHEAD_OFFSET,
  playheadBottomOffset,
} from "../apps/web/src/piano-roll-view.js";

// ===========================================================================
// visibleBeatsForSize
// ===========================================================================

// --- fallback / invalid input ---

{
  // Zero height → fallback to MAX
  assert.equal(visibleBeatsForSize(1100, 0), MAX_VISIBLE_BEATS,
    "zero height → MAX_VISIBLE_BEATS");
}

{
  // Negative height → fallback to MAX
  assert.equal(visibleBeatsForSize(800, -1), MAX_VISIBLE_BEATS,
    "negative height → MAX_VISIBLE_BEATS");
}

{
  // Undefined/NaN height → fallback
  assert.equal(visibleBeatsForSize(800, undefined), MAX_VISIBLE_BEATS,
    "undefined height → MAX_VISIBLE_BEATS");
  assert.equal(visibleBeatsForSize(800, NaN), MAX_VISIBLE_BEATS,
    "NaN height → MAX_VISIBLE_BEATS");
}

{
  // null height → fallback
  assert.equal(visibleBeatsForSize(800, null), MAX_VISIBLE_BEATS,
    "null height → MAX_VISIBLE_BEATS");
}

// --- desktop / tall canvas → 16 beats ---

{
  // 800px tall — plenty of room
  assert.equal(visibleBeatsForSize(1100, 800), 16,
    "desktop 1100×800 → 16 beats");
}

{
  // 680px tall — default canvas height
  assert.equal(visibleBeatsForSize(1100, 680), 16,
    "default canvas 1100×680 → 16 beats");
}

{
  // 500px tall — still comfortable for 16
  assert.equal(visibleBeatsForSize(900, 500), 16,
    "medium-tall 900×500 → 16 beats");
}

// --- medium → 12–14 beats ---

{
  // 400px tall — floor(400/28) = 14
  assert.equal(visibleBeatsForSize(700, 400), 14,
    "700×400 → 14 beats");
}

{
  // 420px tall — floor(420/28) = 15, snaps to 14
  assert.equal(visibleBeatsForSize(700, 420), 14,
    "700×420 → 14 beats");
  // 390px → floor(390/28) = 13, snaps to 12
  assert.equal(visibleBeatsForSize(700, 390), 12,
    "700×390 → 12 beats");
}

// --- small → 8–10 beats ---

{
  // 300px tall — floor(300/28) = 10
  assert.equal(visibleBeatsForSize(400, 300), 10,
    "400×300 → 10 beats");
}

{
  // 280px tall — floor(280/28) = 10
  assert.equal(visibleBeatsForSize(400, 280), 10,
    "400×280 → 10 beats");
}

{
  // 250px tall — floor(250/28) = 8
  assert.equal(visibleBeatsForSize(400, 250), 8,
    "400×250 → 8 beats");
}

// --- very small → 6 beats ---

{
  // 200px tall
  assert.equal(visibleBeatsForSize(350, 200), 6,
    "350×200 → 6 beats");
}

{
  // Barely above minimum pxPerBeat — 168px gives floor(168/28) = 6
  assert.equal(visibleBeatsForSize(350, 168), 6,
    "350×168 → 6 beats (minimum)");
}

{
  // Below minimum threshold still returns MIN
  assert.equal(visibleBeatsForSize(350, 100), MIN_VISIBLE_BEATS,
    "350×100 → MIN_VISIBLE_BEATS");
}

// --- pxPerBeat check ---

{
  // For each standard size, verify pxPerBeat ≥ 28
  const sizes = [
    [1100, 680, 16],
    [900, 500, 16],
    [700, 400, 14],
    [400, 300, 10],
    [400, 250, 8],
    [350, 200, 6],
  ];
  for (const [w, h, expected] of sizes) {
    const beats = visibleBeatsForSize(w, h);
    assert.equal(beats, expected, `${w}×${h} → ${expected} beats`);
    const pxPerBeat = h / beats;
    assert.ok(pxPerBeat >= 27, `${w}×${h}: pxPerBeat=${pxPerBeat.toFixed(1)} ≥ 27`);
  }
}

// --- snap-to-steps guarantees even steps ---

{
  // Check that all results are in the preferred step list
  const steps = new Set([6, 8, 10, 12, 14, 16]);
  for (let h = 100; h <= 900; h += 10) {
    const beats = visibleBeatsForSize(800, h);
    assert.ok(steps.has(beats), `height ${h}: ${beats} is a valid step`);
    assert.ok(beats >= MIN_VISIBLE_BEATS && beats <= MAX_VISIBLE_BEATS,
      `height ${h}: ${beats} is in range`);
    const pxPerBeat = h / beats;
    assert.ok(pxPerBeat >= 27 || beats === MIN_VISIBLE_BEATS,
      `height ${h}: pxPerBeat=${pxPerBeat.toFixed(1)} ≥ 27 (or MIN_VISIBLE_BEATS)`);
  }
}

// ===========================================================================
// playheadBottomOffset
// ===========================================================================

{
  // null → fallback
  assert.equal(playheadBottomOffset(null), DEFAULT_PLAYHEAD_OFFSET,
    "null keyboard → 80");
}

{
  // undefined → fallback
  assert.equal(playheadBottomOffset(undefined), DEFAULT_PLAYHEAD_OFFSET,
    "undefined keyboard → 80");
}

// ===========================================================================
// Constants
// ===========================================================================

{
  assert.equal(MIN_VISIBLE_BEATS, 6, "MIN_VISIBLE_BEATS = 6");
  assert.equal(MAX_VISIBLE_BEATS, 16, "MAX_VISIBLE_BEATS = 16");
  assert.ok(MIN_VISIBLE_BEATS < MAX_VISIBLE_BEATS, "MIN < MAX");
  assert.equal(DEFAULT_PLAYHEAD_OFFSET, 80, "DEFAULT_PLAYHEAD_OFFSET = 80");
}

// ===========================================================================
// Summary
// ===========================================================================

console.log("✅ piano-roll-view tests passed");
