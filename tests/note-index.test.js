/**
 * Unit tests for the interval-aware note index (D3/D6).
 */

import assert from "node:assert/strict";
import { createNoteIndex } from "../apps/web/src/note-index.js";
import { notesInBeatRange } from "../apps/web/src/piano-utils.js";

const notes = [
  { id: "a", pitch: 60, startBeat: 0, durationBeats: 1 },
  { id: "hold", pitch: 48, startBeat: 0, durationBeats: 16 },   // long hold
  { id: "b", pitch: 62, startBeat: 2, durationBeats: 1 },
  { id: "c", pitch: 64, startBeat: 4, durationBeats: 0.5 },
  { id: "d", pitch: 60, startBeat: 8, durationBeats: 2 },
  { id: "e", pitch: 67, startBeat: 12, durationBeats: 1 },
];

const index = createNoteIndex(notes);
assert.equal(index.length, 6);
assert.deepEqual(index.notes.map((note) => note.id), ["hold", "a", "b", "c", "d", "e"]);

// ---------------------------------------------------------------------------
// Interval intersection, including a hold that started before the window
// ---------------------------------------------------------------------------

assert.deepEqual(
  index.intersecting(4, 6).map((note) => note.id),
  ["hold", "c"],
  "the 16-beat hold is visible in a window it never starts in",
);
assert.deepEqual(index.intersecting(0, 1).map((note) => note.id), ["hold", "a"]);
assert.deepEqual(index.intersecting(9, 9.5).map((note) => note.id), ["hold", "d"]);
assert.deepEqual(index.intersecting(16.5, 20).map((note) => note.id), [], "past the end");
assert.deepEqual(
  index.intersecting(12, 13).map((note) => note.id),
  ["hold", "e"],
  "the hold runs to beat 16, so it is still sounding here",
);
assert.deepEqual(index.intersecting(16.0001, 17).map((note) => note.id), [], "the hold has ended");
assert.deepEqual(index.intersecting(6, 4).map((note) => note.id), [], "inverted window");
assert.deepEqual(createNoteIndex([]).intersecting(0, 10), []);

// The index agrees with the linear helper it replaces, on every window.
for (let from = -2; from <= 20; from += 0.5) {
  for (const width of [0, 0.25, 1, 4, 18]) {
    const indexed = index.intersecting(from, from + width).map((note) => note.id);
    const linear = notesInBeatRange(index.notes, from, from + width).map((note) => note.id);
    assert.deepEqual(indexed, linear, `window ${from}..${from + width}`);
  }
}

// ---------------------------------------------------------------------------
// Onsets in a half-open window — the scheduler's view
// ---------------------------------------------------------------------------

assert.deepEqual(index.onsetsIn(0, 4).map((note) => note.id), ["hold", "a", "b"]);
assert.deepEqual(index.onsetsIn(4, 8).map((note) => note.id), ["c"], "8 belongs to the next window");
assert.deepEqual(index.onsetsIn(8, 100).map((note) => note.id), ["d", "e"]);
assert.deepEqual(index.onsetsIn(5, 6).map((note) => note.id), []);
assert.equal(index.lowerBound(2), 2);
assert.equal(index.upperBound(2), 3);

// ---------------------------------------------------------------------------
// Notes by pitch — the evaluator's view
// ---------------------------------------------------------------------------

assert.deepEqual(index.atPitch(60).map((note) => note.id), ["a", "d"]);
assert.deepEqual(index.atPitch(48).map((note) => note.id), ["hold"]);
assert.deepEqual(index.atPitch(99), []);

// ---------------------------------------------------------------------------
// Unusable notes never enter the index
// ---------------------------------------------------------------------------

const guarded = createNoteIndex([
  { id: "ok", pitch: 60, startBeat: 1, durationBeats: 1 },
  { id: "nan-start", pitch: 60, startBeat: Number.NaN, durationBeats: 1 },
  { id: "nan-duration", pitch: 60, startBeat: 2, durationBeats: Number.NaN },
  null,
]);
assert.deepEqual(guarded.notes.map((note) => note.id), ["ok"]);

// ---------------------------------------------------------------------------
// A large fixture: the index must not walk the whole song per query
// ---------------------------------------------------------------------------

const many = [];
for (let i = 0; i < 30000; i += 1) {
  many.push({ id: `n${i}`, pitch: 21 + (i % 88), startBeat: i * 0.25, durationBeats: 0.5 });
}
// One sustained bass note over the whole piece, to keep the hard case honest.
many.push({ id: "pedal", pitch: 21, startBeat: 0, durationBeats: 30000 * 0.25 });

const big = createNoteIndex(many);
const windowNotes = big.intersecting(4000, 4016);
assert.ok(windowNotes.some((note) => note.id === "pedal"), "the pedal note stays visible");
assert.ok(windowNotes.length < 100, `a 16-beat window holds few notes, got ${windowNotes.length}`);

// The index must be dramatically cheaper than the scan it replaced.  Both are
// measured in this same run, so the assertion is a ratio and does not depend
// on how loaded the machine is.
const QUERIES = 4000;
const SONG_BEATS = 30000 * 0.25;
// Windows spread over the whole piece: practising bar 300 must cost what
// practising bar 3 costs, which is the whole point of the index.
const windowStart = (i) => (i / QUERIES) * SONG_BEATS;

const indexedStart = process.hrtime.bigint();
for (let i = 0; i < QUERIES; i += 1) {
  big.intersecting(windowStart(i), windowStart(i) + 16);
}
const indexedMs = Number(process.hrtime.bigint() - indexedStart) / 1e6 / QUERIES;

const scanStart = process.hrtime.bigint();
for (let i = 0; i < QUERIES; i += 1) {
  notesInBeatRange(big.notes, windowStart(i), windowStart(i) + 16);
}
const scanMs = Number(process.hrtime.bigint() - scanStart) / 1e6 / QUERIES;

assert.ok(
  indexedMs * 10 < scanMs,
  `indexed ${indexedMs.toFixed(4)} ms vs scan ${scanMs.toFixed(4)} ms — expected at least 10x better`,
);

console.log(
  `Note index tests passed (${indexedMs.toFixed(3)} ms indexed vs ${scanMs.toFixed(3)} ms scanned, `
  + `16-beat window over 30k notes).`,
);
