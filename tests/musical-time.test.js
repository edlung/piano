/**
 * Unit tests for the TempoMap / MeterMap contract (D2).
 *
 * Covers the acceptance criterion for musical time: beat → seconds → beat
 * round-trips with an error below 1e-6 beat over fixtures with several BPMs,
 * 6/8 and 3/8 meters, initial rests and notes crossing a chunk boundary.
 */

import assert from "node:assert/strict";
import {
  DEFAULT_BPM,
  MAX_BPM,
  MIN_BPM,
  barLengthBeats,
  createTimeMap,
  normalizeMeterEvents,
  normalizeTempoEvents,
} from "../apps/web/src/musical-time.js";

// ---------------------------------------------------------------------------
// Bar length: numerator * 4 / denominator
// ---------------------------------------------------------------------------

assert.equal(barLengthBeats({ numerator: 4, denominator: 4 }), 4);
assert.equal(barLengthBeats({ numerator: 6, denominator: 8 }), 3);
assert.equal(barLengthBeats({ numerator: 3, denominator: 8 }), 1.5);
assert.equal(barLengthBeats({ numerator: 2, denominator: 2 }), 4);
assert.equal(barLengthBeats({ numerator: 7, denominator: 16 }), 1.75);
// Unusable input falls back to 4/4 instead of producing NaN.
assert.equal(barLengthBeats(undefined), 4);
assert.equal(barLengthBeats({ numerator: 0, denominator: 3 }), 4);

// ---------------------------------------------------------------------------
// Tempo event validation and sorting
// ---------------------------------------------------------------------------

const tempo = normalizeTempoEvents([
  { beat: 16, bpm: 90 },
  { beat: 0, bpm: 120 },
  { beat: 8, bpm: Number.NaN },
  { beat: Number.POSITIVE_INFINITY, bpm: 100 },
  { beat: 16, bpm: 72 },
  { beat: 24, bpm: 100000 },
  { beat: 32, bpm: 0.001 },
]);
assert.deepEqual(tempo, [
  { beat: 0, bpm: 120 },
  { beat: 16, bpm: 72 },   // same beat: the last event wins
  { beat: 24, bpm: MAX_BPM },
  { beat: 32, bpm: MIN_BPM },
]);

// A map always starts at beat 0 so every lookup has a segment; the inserted
// beat-0 event carries the first known tempo instead of a made-up 120.
assert.deepEqual(normalizeTempoEvents([{ beat: 12, bpm: 90 }]), [{ beat: 0, bpm: 90 }]);
assert.deepEqual(normalizeTempoEvents([{ beat: 12, bpm: 90 }, { beat: 20, bpm: 140 }]), [
  { beat: 0, bpm: 90 },
  { beat: 20, bpm: 140 },
]);
assert.deepEqual(normalizeTempoEvents([]), [{ beat: 0, bpm: DEFAULT_BPM }]);
assert.deepEqual(normalizeTempoEvents(null), [{ beat: 0, bpm: DEFAULT_BPM }]);

// ---------------------------------------------------------------------------
// Meter event validation and sorting
// ---------------------------------------------------------------------------

assert.deepEqual(
  normalizeMeterEvents([
    { beat: 8, numerator: 3, denominator: 8 },
    { beat: 0, numerator: 6, denominator: 8 },
    { beat: 4, numerator: 5, denominator: 3 },   // denominator not a power of two
    { beat: 12, numerator: 0, denominator: 4 },  // numerator below 1
  ]),
  [
    { beat: 0, numerator: 6, denominator: 8 },
    { beat: 8, numerator: 3, denominator: 8 },
  ],
);
assert.deepEqual(normalizeMeterEvents([]), [{ beat: 0, numerator: 4, denominator: 4 }]);

// A document with only the legacy single time signature keeps that meter.
assert.deepEqual(createTimeMap({ timeSignature: { numerator: 3, denominator: 4 } }).meterEvents, [
  { beat: 0, numerator: 3, denominator: 4 },
]);

// ---------------------------------------------------------------------------
// Tempo changes are not collapsed into a constant BPM
// ---------------------------------------------------------------------------

const changing = createTimeMap({
  tempoEvents: [
    { beat: 0, bpm: 120 },
    { beat: 8, bpm: 60 },
    { beat: 16, bpm: 180 },
  ],
  meterEvents: [{ beat: 0, numerator: 4, denominator: 4 }],
});

assert.equal(changing.hasTempoChanges, true);
assert.equal(changing.bpmAtBeat(0), 120);
assert.equal(changing.bpmAtBeat(7.999), 120);
assert.equal(changing.bpmAtBeat(8), 60);
assert.equal(changing.bpmAtBeat(20), 180);

// 8 beats at 120 bpm = 4 s; the next 8 beats at 60 bpm = 8 s.
assert.equal(changing.beatToSeconds(0), 0);
assert.equal(changing.beatToSeconds(8), 4);
assert.equal(changing.beatToSeconds(16), 12);
assert.equal(changing.beatToSeconds(20), 12 + 4 * (60 / 180));

// Count-in extrapolates backwards with the first segment.
assert.equal(changing.beatToSeconds(-4), -2);
assert.equal(changing.secondsToBeat(-2), -4);

// ---------------------------------------------------------------------------
// Round-trip accuracy: beat → seconds → beat under 1e-6 beat
// ---------------------------------------------------------------------------

const roundTripFixtures = [
  {
    name: "constant 120 bpm 4/4",
    tempoEvents: [{ beat: 0, bpm: 120 }],
    meterEvents: [{ beat: 0, numerator: 4, denominator: 4 }],
  },
  {
    name: "63.7 bpm 6/8 with an initial rest",
    tempoEvents: [{ beat: 0, bpm: 63.7 }],
    meterEvents: [{ beat: 0, numerator: 6, denominator: 8 }],
  },
  {
    name: "3/8 with three tempo changes",
    tempoEvents: [
      { beat: 0, bpm: 92 },
      { beat: 1.5, bpm: 143.25 },
      { beat: 7.5, bpm: 51.5 },
      { beat: 19.5, bpm: 208 },
    ],
    meterEvents: [{ beat: 0, numerator: 3, denominator: 8 }],
  },
  {
    name: "meter and tempo changing together",
    tempoEvents: [
      { beat: 0, bpm: 120 },
      { beat: 12, bpm: 73.33 },
      { beat: 33, bpm: 155 },
    ],
    meterEvents: [
      { beat: 0, numerator: 4, denominator: 4 },
      { beat: 12, numerator: 6, denominator: 8 },
      { beat: 33, numerator: 7, denominator: 16 },
    ],
  },
];

for (const fixture of roundTripFixtures) {
  const map = createTimeMap(fixture);
  let worst = 0;
  for (let beat = -8; beat <= 64; beat += 1 / 48) {
    const back = map.secondsToBeat(map.beatToSeconds(beat));
    worst = Math.max(worst, Math.abs(back - beat));
  }
  // Also check the exact tempo-change boundaries and a chunk boundary at 16.
  for (const beat of [0, 1.5, 7.5, 12, 15.999999, 16, 16.000001, 19.5, 33, 64]) {
    const back = map.secondsToBeat(map.beatToSeconds(beat));
    worst = Math.max(worst, Math.abs(back - beat));
  }
  assert.ok(worst < 1e-6, `${fixture.name}: round-trip error ${worst} must stay under 1e-6 beat`);
}

// Seconds → beat → seconds is stable too (the scheduler converts both ways).
const secondsMap = createTimeMap(roundTripFixtures[3]);
let worstSeconds = 0;
for (let seconds = 0; seconds <= 40; seconds += 1 / 32) {
  const back = secondsMap.beatToSeconds(secondsMap.secondsToBeat(seconds));
  worstSeconds = Math.max(worstSeconds, Math.abs(back - seconds));
}
assert.ok(worstSeconds < 1e-9, `seconds round-trip error ${worstSeconds} must stay tiny`);

// ---------------------------------------------------------------------------
// Bars follow the meter map, including a meter change mid-document
// ---------------------------------------------------------------------------

const bars = createTimeMap({
  tempoEvents: [{ beat: 0, bpm: 120 }],
  meterEvents: [
    { beat: 0, numerator: 4, denominator: 4 },   // bars 0,1 → beats 0..8
    { beat: 8, numerator: 6, denominator: 8 },   // bars 2,3 → beats 8..14 (3 beats each)
    { beat: 14, numerator: 3, denominator: 8 },  // bars 4,5 → beats 14..17 (1.5 each)
  ],
});

assert.equal(bars.hasMeterChanges, true);
assert.deepEqual(pickBar(bars.barAtBeat(0)), { bar: 0, beatInBar: 0, barStartBeat: 0 });
assert.deepEqual(pickBar(bars.barAtBeat(4)), { bar: 1, beatInBar: 0, barStartBeat: 4 });
assert.deepEqual(pickBar(bars.barAtBeat(7.5)), { bar: 1, beatInBar: 3.5, barStartBeat: 4 });
assert.deepEqual(pickBar(bars.barAtBeat(8)), { bar: 2, beatInBar: 0, barStartBeat: 8 });
assert.deepEqual(pickBar(bars.barAtBeat(11)), { bar: 3, beatInBar: 0, barStartBeat: 11 });
assert.deepEqual(pickBar(bars.barAtBeat(14)), { bar: 4, beatInBar: 0, barStartBeat: 14 });
assert.deepEqual(pickBar(bars.barAtBeat(15.5)), { bar: 5, beatInBar: 0, barStartBeat: 15.5 });
assert.equal(bars.barAtBeat(8).meter.numerator, 6);
assert.equal(bars.barAtBeat(8).barLengthBeats, 3);

// beatAtBar is the inverse of barAtBeat on bar starts.
for (let bar = 0; bar < 8; bar += 1) {
  const beat = bars.beatAtBar(bar);
  assert.equal(bars.barAtBeat(beat).bar, bar, `bar ${bar} round-trip`);
  assert.ok(Math.abs(bars.barAtBeat(beat).beatInBar) < 1e-9);
}

assert.equal(bars.beatAtBar(0), 0);
assert.equal(bars.beatAtBar(2), 8);
assert.equal(bars.beatAtBar(4), 14);
assert.equal(bars.barCount(17), 6);
assert.equal(bars.barCount(0), 1);
assert.deepEqual(
  bars.barStarts(17).map((entry) => entry.beat),
  [0, 4, 8, 11, 14, 15.5],
);

// A meter change off the bar grid still starts a new bar; the short bar counts.
const offGrid = createTimeMap({
  meterEvents: [
    { beat: 0, numerator: 4, denominator: 4 },
    { beat: 6, numerator: 4, denominator: 4.5 },  // dropped: invalid denominator
    { beat: 6, numerator: 3, denominator: 4 },
  ],
});
assert.equal(offGrid.barAtBeat(4).bar, 1);
assert.equal(offGrid.barAtBeat(5.9).bar, 1);
assert.equal(offGrid.barAtBeat(6).bar, 2);
assert.equal(offGrid.barAtBeat(9).bar, 3);

console.log("Musical time tests passed.");

function pickBar(entry) {
  return {
    bar: entry.bar,
    beatInBar: round(entry.beatInBar),
    barStartBeat: round(entry.barStartBeat),
  };
}

function round(value) {
  return Math.round(value * 1e9) / 1e9;
}
