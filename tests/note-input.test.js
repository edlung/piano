/**
 * Unit tests for input validation and sorting (D2).
 */

import assert from "node:assert/strict";
import {
  DEFAULT_DURATION_BEATS,
  DEFAULT_VELOCITY,
  MIN_DURATION_BEATS,
  UNKNOWN_CONFIDENCE,
  describeReport,
  normalizeNotes,
  normalizeSong,
  reportNeedsAttention,
} from "../apps/web/src/note-input.js";

// ---------------------------------------------------------------------------
// Unusable notes are dropped with a reason, not kept as NaN
// ---------------------------------------------------------------------------

const mixed = normalizeNotes([
  { id: "ok", pitch: 60, startBeat: 1, durationBeats: 1, velocity: 80 },
  { id: "no-pitch", pitch: "x", startBeat: 0, durationBeats: 1 },
  { id: "no-onset", pitch: 61, startBeat: Number.NaN, durationBeats: 1 },
  null,
  "note",
]);

assert.deepEqual(mixed.notes.map((note) => note.id), ["ok"]);
assert.equal(mixed.report.total, 5);
assert.equal(mixed.report.kept, 1);
assert.deepEqual(
  mixed.report.dropped.map((entry) => entry.reason),
  ["pitch-not-finite", "startBeat-not-finite", "not-an-object", "not-an-object"],
);
assert.ok(mixed.notes.every((note) => Number.isFinite(note.pitch) && Number.isFinite(note.startBeat)));

// ---------------------------------------------------------------------------
// Repairable fields are repaired and counted
// ---------------------------------------------------------------------------

const repaired = normalizeNotes([
  { id: "a", pitch: 60.4, startBeat: -3, durationBeats: 0, velocity: 400 },
  { id: "b", pitch: 200, startBeat: 2, durationBeats: 1 / 512, velocity: "loud" },
  { id: "c", pitch: -5, startBeat: 3, durationBeats: 2, velocity: 0 },
]);

const [a, b, c] = repaired.notes;
assert.equal(a.pitch, 60);
assert.equal(a.startBeat, 0);
assert.equal(a.durationBeats, DEFAULT_DURATION_BEATS);
assert.equal(a.velocity, 127);
assert.equal(b.pitch, 127);
assert.equal(b.durationBeats, MIN_DURATION_BEATS);
assert.equal(b.velocity, DEFAULT_VELOCITY);
assert.equal(c.pitch, 0);
assert.equal(c.velocity, 1);
assert.equal(repaired.report.repairs.pitch, 3);
assert.equal(repaired.report.repairs.startBeat, 1);
assert.equal(repaired.report.repairs.durationBeats, 2);
assert.equal(repaired.report.repairs.velocity, 3);
assert.equal(reportNeedsAttention(repaired.report), true);
assert.match(describeReport(repaired.report), /исправлено полей: 9/);
assert.equal(describeReport(normalizeNotes([{ pitch: 60, startBeat: 0, durationBeats: 1, velocity: 70 }]).report), null);

// ---------------------------------------------------------------------------
// Sorting by onset, then pitch, then id
// ---------------------------------------------------------------------------

const unsorted = normalizeNotes([
  { id: "late", pitch: 60, startBeat: 4, durationBeats: 1, velocity: 70 },
  { id: "chord-high", pitch: 67, startBeat: 2, durationBeats: 1, velocity: 70 },
  { id: "chord-low", pitch: 55, startBeat: 2, durationBeats: 1, velocity: 70 },
  { id: "first", pitch: 48, startBeat: 0, durationBeats: 1, velocity: 70 },
]);
assert.deepEqual(unsorted.notes.map((note) => note.id), ["first", "chord-low", "chord-high", "late"]);
assert.equal(unsorted.report.sortedInput, false);

const alreadySorted = normalizeNotes([
  { id: "x", pitch: 48, startBeat: 0, durationBeats: 1, velocity: 70 },
  { id: "y", pitch: 60, startBeat: 1, durationBeats: 1, velocity: 70 },
]);
assert.equal(alreadySorted.report.sortedInput, true);

// ---------------------------------------------------------------------------
// Velocity, confidence and the verified flag stay separate
// ---------------------------------------------------------------------------

const confidences = normalizeNotes([
  { id: "known", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100, confidence: 0.42 },
  { id: "unknown", pitch: 61, startBeat: 1, durationBeats: 1, velocity: 100 },
  { id: "null", pitch: 62, startBeat: 2, durationBeats: 1, velocity: 100, confidence: null },
  { id: "broken", pitch: 63, startBeat: 3, durationBeats: 1, velocity: 100, confidence: 4 },
  { id: "checked", pitch: 64, startBeat: 4, durationBeats: 1, velocity: 20, confidence: 0.1, verified: true },
]);
const byId = new Map(confidences.notes.map((note) => [note.id, note]));

assert.equal(byId.get("known").confidence, 0.42);
assert.equal(byId.get("unknown").confidence, UNKNOWN_CONFIDENCE);
assert.equal(byId.get("null").confidence, UNKNOWN_CONFIDENCE);
assert.equal(byId.get("broken").confidence, UNKNOWN_CONFIDENCE);
assert.equal(confidences.report.unknownConfidence, 3);
assert.equal(confidences.report.repairs.confidence, 1);
// A loud note does not become a confident one, and a quiet note stays quiet.
assert.equal(byId.get("unknown").velocity, 100);
assert.equal(byId.get("checked").velocity, 20);
assert.equal(byId.get("checked").confidence, 0.1);
assert.equal(byId.get("checked").verified, true);
assert.equal(byId.get("known").verified, false);

// ---------------------------------------------------------------------------
// Ids: preserved, de-duplicated, optional
// ---------------------------------------------------------------------------

const duplicated = normalizeNotes([
  { id: "same", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 70 },
  { id: "same", pitch: 62, startBeat: 1, durationBeats: 1, velocity: 70 },
  { id: "same", pitch: 64, startBeat: 2, durationBeats: 1, velocity: 70 },
]);
assert.deepEqual(duplicated.notes.map((note) => note.id), ["same", "same#2", "same#3"]);
assert.equal(duplicated.report.duplicateIds, 2);

const withoutIds = normalizeNotes([{ pitch: 60, startBeat: 0, durationBeats: 1, velocity: 70 }]);
assert.equal("id" in withoutIds.notes[0], false);
const assigned = normalizeNotes([{ pitch: 60, startBeat: 0, durationBeats: 1, velocity: 70 }], {
  assignIds: true,
});
assert.equal(assigned.notes[0].id, "n0");

// Only left/right survive as a fixed hand.
const hands = normalizeNotes([
  { id: "l", pitch: 48, startBeat: 0, durationBeats: 1, velocity: 70, hand: "left" },
  { id: "junk", pitch: 60, startBeat: 1, durationBeats: 1, velocity: 70, hand: "both" },
]);
assert.equal(hands.notes[0].hand, "left");
assert.equal("hand" in hands.notes[1], false);

// ---------------------------------------------------------------------------
// Songs: tempo/meter maps are kept, defaults are reported, duration recomputed
// ---------------------------------------------------------------------------

const song = normalizeSong({
  title: "Mixed",
  notes: [
    { id: "b", pitch: 60, startBeat: 2, durationBeats: 4, velocity: 70 },
    { id: "a", pitch: 48, startBeat: 1, durationBeats: 1, velocity: 70 },
  ],
  tempoEvents: [{ beat: 8, bpm: 72 }, { beat: 0, bpm: 120 }],
  meterEvents: [{ beat: 0, numerator: 6, denominator: 8 }],
  durationBeats: 4,
});

assert.deepEqual(song.song.notes.map((note) => note.id), ["a", "b"]);
assert.deepEqual(song.song.tempoEvents, [{ beat: 0, bpm: 120 }, { beat: 8, bpm: 72 }]);
assert.deepEqual(song.song.meterEvents, [{ beat: 0, numerator: 6, denominator: 8 }]);
assert.deepEqual(song.song.timeSignature, { numerator: 6, denominator: 8 });
// Declared duration is smaller than the last note end — the notes win.
assert.equal(song.song.durationBeats, 6);
assert.deepEqual(song.report.warnings, ["notes-resorted"]);
assert.equal(song.timeMap.barLengthAtBeat(0), 3);
assert.equal(song.timeMap.bpmAtBeat(8), 72);

// A song without maps gets defaults, and says so.
const bare = normalizeSong({ notes: [{ pitch: 60, startBeat: 0, durationBeats: 1, velocity: 70 }] });
assert.deepEqual(bare.song.tempoEvents, [{ beat: 0, bpm: 120 }]);
assert.deepEqual(bare.song.timeSignature, { numerator: 4, denominator: 4 });
assert.ok(bare.report.warnings.includes("tempo-map-defaulted"));
assert.ok(bare.report.warnings.includes("meter-map-defaulted"));

// The legacy single time signature still produces a meter map.
const legacy = normalizeSong({ notes: [], timeSignature: { numerator: 3, denominator: 4 } });
assert.deepEqual(legacy.song.meterEvents, [{ beat: 0, numerator: 3, denominator: 4 }]);
assert.equal(legacy.report.warnings.includes("meter-map-defaulted"), false);

// Track note lists are validated with the same rules.
const tracked = normalizeSong({
  notes: [],
  tracks: [{ id: "t1", notes: [{ pitch: 60, startBeat: 1, durationBeats: 1, velocity: 1000 }, { pitch: "x", startBeat: 0 }] }],
});
assert.equal(tracked.song.tracks[0].notes.length, 1);
assert.equal(tracked.song.tracks[0].notes[0].velocity, 127);

// Dropped notes are reported on the song level too.
const dropped = normalizeSong({ notes: [{ pitch: Number.NaN, startBeat: 0 }] });
assert.ok(dropped.report.warnings.includes("notes-dropped"));

console.log("Note input tests passed.");
