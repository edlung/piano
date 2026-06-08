import assert from "node:assert/strict";
import { createDemoMidi } from "../apps/web/src/demo-song.js";
import { parseMidi } from "../apps/web/src/midi.js";

// --- Basic smoke test ---

const bytes = createDemoMidi();
assert.ok(bytes instanceof Uint8Array, "Returns Uint8Array");
assert.ok(bytes.length > 100, "MIDI file has reasonable size");

// --- Parse and validate ---

const song = parseMidi(bytes.buffer, "demo.mid");

assert.equal(song.title, "demo", "Song title from filename");
assert.equal(song.tracks.length, 3, "3 tracks (right hand, left hand, tempo)");
assert.equal(song.notes.length, 20, "20 total notes (16 right + 4 left)");
assert.equal(song.tempoEvents[0].bpm, 96, "Tempo 96 BPM");
assert.equal(song.ticksPerBeat, 480, "Ticks per beat 480");
assert.deepEqual(song.timeSignature, { numerator: 4, denominator: 4 }, "4/4 time signature");
assert.ok(song.durationBeats > 0, "Positive duration");

// --- Right hand notes ---

const rightNotes = song.notes.filter((n) => n.trackRole === "melody" || n.trackRole === "right");
assert.ok(rightNotes.length >= 16, `Right hand has at least 16 notes (got ${rightNotes.length})`);

// First right note: C4 (60) at beat 0
const firstRight = rightNotes.find((n) => n.pitch === 60 && n.startBeat === 0);
assert.ok(firstRight, "First right note: C4 at beat 0");

// --- Left hand notes ---

const leftNotes = song.notes.filter((n) => n.trackRole === "bass" || n.trackRole === "left");
assert.ok(leftNotes.length >= 2, `Left hand has at least 2 notes (got ${leftNotes.length})`);

// --- Note structure ---

for (const note of song.notes) {
  assert.equal(typeof note.pitch, "number", `Note ${note.id || "?"} has numeric pitch`);
  assert.equal(typeof note.startBeat, "number", `Note ${note.id || "?"} has numeric startBeat`);
  assert.equal(typeof note.durationBeats, "number", `Note ${note.id || "?"} has numeric durationBeats`);
  assert.ok(note.pitch >= 21 && note.pitch <= 108, `Pitch ${note.pitch} in range`);
  assert.ok(note.durationBeats > 0, `Duration positive: ${note.durationBeats}`);
}

// --- Second call returns same structure ---

const bytes2 = createDemoMidi();
assert.equal(bytes2.length, bytes.length, "Deterministic: same size");
const song2 = parseMidi(bytes2.buffer, "demo.mid");
assert.equal(song2.notes.length, 20, "Deterministic: same note count");
assert.equal(song2.tempoEvents[0].bpm, 96, "Deterministic: same BPM");

// --- Bytes are byte-for-byte identical ---

let identical = true;
for (let i = 0; i < bytes.length; i++) {
  if (bytes[i] !== bytes2[i]) {
    identical = false;
    break;
  }
}
assert.ok(identical, "Byte-identical on repeat calls");

console.log("Demo song tests passed.");
