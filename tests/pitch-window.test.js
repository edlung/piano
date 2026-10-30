/**
 * Unit tests for the shared pitch window (D7).
 */

import assert from "node:assert/strict";
import {
  HIGHEST_PITCH,
  LOWEST_PITCH,
  MAX_SPAN,
  MIN_SPAN,
  MIN_TOUCH_KEY_PX,
  createPitchWindow,
  fitPitchWindow,
  fullPitchWindow,
  keyMetrics,
  panPitchWindow,
  pitchWindowContains,
  revealPitch,
  whitePitchesIn,
  zoomPitchWindow,
} from "../apps/web/src/pitch-window.js";
import { isBlackPitch } from "../apps/web/src/piano-utils.js";

// ---------------------------------------------------------------------------
// Construction clamps into the instrument and keeps a usable span
// ---------------------------------------------------------------------------

assert.deepEqual(fullPitchWindow(), { low: 21, high: 108, span: 88 });
assert.equal(MAX_SPAN, 88);

// A one-note range is widened to the minimum span, not left as one key.
const single = createPitchWindow({ low: 60, high: 60 });
assert.equal(single.span, MIN_SPAN);
assert.ok(single.low <= 60 && single.high >= 60);

// Out-of-range input is clamped, not rejected.
assert.deepEqual(createPitchWindow({ low: -10, high: 200 }), { low: 21, high: 108, span: 88 });
assert.deepEqual(createPitchWindow({ low: 104, high: 130 }).high, HIGHEST_PITCH);
assert.equal(createPitchWindow({ low: 104, high: 130 }).span, MIN_SPAN);
assert.deepEqual(createPitchWindow({ low: 10, high: 20 }).low, LOWEST_PITCH);
// Reversed bounds are sorted.
assert.deepEqual(createPitchWindow({ low: 80, high: 50 }), createPitchWindow({ low: 50, high: 80 }));
// Junk falls back to the whole instrument.
assert.deepEqual(createPitchWindow({ low: Number.NaN, high: Number.NaN }), fullPitchWindow());
assert.deepEqual(createPitchWindow(), fullPitchWindow());

// ---------------------------------------------------------------------------
// Fitting a piece's range
// ---------------------------------------------------------------------------

const fitted = fitPitchWindow({ minPitch: 55, maxPitch: 79 });
assert.ok(fitted.low <= 53 && fitted.high >= 81, "the range keeps some air around it");
assert.ok(fitted.span >= MIN_SPAN);
assert.deepEqual(fitPitchWindow(null), fullPitchWindow());
// A piece that uses the whole instrument gets the whole instrument.
assert.deepEqual(fitPitchWindow({ minPitch: 21, maxPitch: 108 }), fullPitchWindow());

// ---------------------------------------------------------------------------
// Zoom and pan
// ---------------------------------------------------------------------------

const wide = createPitchWindow({ low: 36, high: 84 });   // 49 semitones
const narrower = zoomPitchWindow(wide, 0.5);
assert.ok(narrower.span < wide.span, "zooming in narrows the window");
assert.ok(narrower.span >= MIN_SPAN);
const centre = (wide.low + wide.high) / 2;
assert.ok(narrower.low < centre && narrower.high > centre, "it stays around the centre");

// Zooming in never goes below the minimum span, and out never past 88.
let tight = wide;
for (let i = 0; i < 12; i += 1) {
  tight = zoomPitchWindow(tight, 0.5);
}
assert.equal(tight.span, MIN_SPAN);
let loose = wide;
for (let i = 0; i < 12; i += 1) {
  loose = zoomPitchWindow(loose, 2);
}
assert.deepEqual(loose, fullPitchWindow());

// Zoom can be centred on a pitch the user is looking at.
const aroundBass = zoomPitchWindow(fullPitchWindow(), 0.3, { center: 40 });
assert.ok(pitchWindowContains(aroundBass, 40));
assert.ok(aroundBass.span >= MIN_SPAN);
assert.deepEqual(zoomPitchWindow(wide, 0), wide, "a junk factor changes nothing");

// Panning keeps the span and clamps at the ends.
const panned = panPitchWindow(createPitchWindow({ low: 48, high: 72 }), 12);
assert.deepEqual(panned, { low: 60, high: 84, span: 25 });
assert.equal(panPitchWindow(panned, 100).high, HIGHEST_PITCH);
assert.equal(panPitchWindow(panned, -100).low, LOWEST_PITCH);
assert.equal(panPitchWindow(panned, -100).span, panned.span);

// Revealing a pitch outside the window slides it just far enough.
const window = createPitchWindow({ low: 60, high: 84 });
assert.deepEqual(revealPitch(window, 72), window, "already visible");
assert.equal(revealPitch(window, 40).low, 40);
assert.equal(revealPitch(window, 40).span, window.span);
assert.equal(revealPitch(window, 100).high, 100);
assert.deepEqual(revealPitch(window, Number.NaN), window);

// ---------------------------------------------------------------------------
// Key size: the point of zooming on a phone
// ---------------------------------------------------------------------------

const allKeys = keyMetrics(fullPitchWindow(), 390, isBlackPitch);
assert.equal(allKeys.whiteKeys, 52);
assert.ok(allKeys.whiteKeyPx < MIN_TOUCH_KEY_PX, "88 keys on a phone are not playable");
assert.equal(allKeys.playable, false);

const twoOctaves = keyMetrics(createPitchWindow({ low: 60, high: 83 }), 390, isBlackPitch);
assert.equal(twoOctaves.whiteKeys, 14);
assert.ok(twoOctaves.whiteKeyPx >= MIN_TOUCH_KEY_PX, `two octaves give ${twoOctaves.whiteKeyPx} px keys`);
assert.equal(twoOctaves.playable, true);

// A one-octave request is widened to the minimum span, so its white keys
// cover two octaves.
assert.deepEqual(
  whitePitchesIn(createPitchWindow({ low: 60, high: 71 }), isBlackPitch),
  [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83],
);

console.log("Pitch window tests passed.");
