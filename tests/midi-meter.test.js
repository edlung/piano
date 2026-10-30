/**
 * MIDI tempo and meter maps (D2).
 *
 * A file that changes tempo and time signature mid-way must come out of the
 * parser with both maps intact: collapsing it to "120 bpm, 4/4" silently
 * rewrites the music.
 */

import assert from "node:assert/strict";
import { createTimeMap } from "../apps/web/src/musical-time.js";
import { parseMidi } from "../apps/web/src/midi.js";
import { normalizeSong } from "../apps/web/src/note-input.js";

const song = parseMidi(makeMeterChangeMidi().buffer, "meter-change.mid");

// Two meter events: 6/8 from the start, 3/4 from beat 3 (tick 1440).
assert.deepEqual(song.meterEvents, [
  { beat: 0, numerator: 6, denominator: 8 },
  { beat: 3, numerator: 3, denominator: 4 },
]);
// The legacy single field reports the meter in force at beat 0, not the last
// one seen in the file.
assert.deepEqual(song.timeSignature, { numerator: 6, denominator: 8 });

// Two tempo events, both kept.
assert.deepEqual(song.tempoEvents, [
  { beat: 0, bpm: 90 },
  { beat: 3, bpm: 120 },
]);

assert.equal(song.notes.length, 2);

// The time map derived from the file has 3-beat bars in 6/8 and in 3/4.
const timeMap = createTimeMap(song);
assert.equal(timeMap.barLengthAtBeat(0), 3);
assert.equal(timeMap.barLengthAtBeat(3), 3);
assert.equal(timeMap.bpmAtBeat(0), 90);
assert.equal(timeMap.bpmAtBeat(3), 120);
assert.equal(timeMap.barAtBeat(3).bar, 1);
// 3 beats at 90 bpm = 2 s, then 120 bpm.
assert.ok(Math.abs(timeMap.beatToSeconds(3) - 2) < 1e-9);
assert.ok(Math.abs(timeMap.beatToSeconds(4) - 2.5) < 1e-9);

// Validation keeps both maps as they are.
const normalized = normalizeSong(song);
assert.deepEqual(normalized.song.meterEvents, song.meterEvents);
assert.deepEqual(normalized.song.tempoEvents, song.tempoEvents);
assert.equal(normalized.report.warnings.includes("tempo-map-defaulted"), false);
assert.equal(normalized.report.warnings.includes("meter-map-defaulted"), false);

console.log("MIDI meter map tests passed.");

/**
 * Format 1, 480 ticks per quarter:
 *   track 1 — 6/8 + 90 bpm at tick 0, then 3/4 + 120 bpm at tick 1440
 *   track 2 — two quarter notes
 */
function makeMeterChangeMidi() {
  const header = [
    ...ascii("MThd"),
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x01,          // format 1
    0x00, 0x02,          // two tracks
    0x01, 0xe0,          // 480 ticks per quarter note
  ];
  const mapTrack = track([
    0x00, 0xff, 0x58, 0x04, 6, 3, 24, 8,          // 6/8
    0x00, 0xff, 0x51, 0x03, 0x0a, 0x2c, 0x2b,     // 666667 µs → 90 bpm
    0x8b, 0x20, 0xff, 0x58, 0x04, 3, 2, 24, 8,    // tick 1440: 3/4
    0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20,     // 500000 µs → 120 bpm
    0x00, 0xff, 0x2f, 0x00,
  ]);
  const noteTrack = track([
    0x00, 0x90, 0x3c, 0x64,
    0x83, 0x60, 0x80, 0x3c, 0x00,                 // off after 480 ticks
    0x00, 0x90, 0x40, 0x64,
    0x83, 0x60, 0x80, 0x40, 0x00,
    0x00, 0xff, 0x2f, 0x00,
  ]);
  return new Uint8Array([...header, ...mapTrack, ...noteTrack]);
}

function track(events) {
  return [
    ...ascii("MTrk"),
    (events.length >>> 24) & 0xff,
    (events.length >>> 16) & 0xff,
    (events.length >>> 8) & 0xff,
    events.length & 0xff,
    ...events,
  ];
}

function ascii(value) {
  return [...value].map((char) => char.charCodeAt(0));
}
