import assert from "node:assert/strict";
import { EXAMPLES } from "../apps/web/src/examples.js";
import { parseMidi } from "../apps/web/src/midi.js";
import { analyzeHarmony, estimateChords, estimateKey, formatChord } from "../apps/web/src/harmonic-analysis.js";

const notes = [
  note(60, 0, 1),
  note(64, 0, 1),
  note(67, 0, 1),
  note(65, 4, 1),
  note(69, 4, 1),
  note(72, 4, 1),
  note(67, 8, 1),
  note(71, 8, 1),
  note(74, 8, 1),
  note(60, 12, 1),
  note(64, 12, 1),
  note(67, 12, 1),
];

const key = estimateKey(notes);
assert.equal(key.tonic, "C");
assert.equal(key.mode, "major");

// The built-in pieces are in C major, except Für Elise in A minor.  An evenly
// spread one used to be called E minor (the profiles were summed, not
// correlated).
for (const { id, createMidi } of EXAMPLES) {
  const found = estimateKey(parseMidi(createMidi().buffer, `${id}.mid`).notes);
  assert.equal(`${found.tonic} ${found.mode}`, id === "elise" ? "A minor" : "C major", id);
  assert.ok(found.confidence > 0.7 && found.confidence <= 1);
}
assert.equal(estimateKey([]).confidence, 0);

const chords = estimateChords(notes, 4, 16);
assert.deepEqual(chords.map(formatChord), ["C", "F", "G", "C"]);

const harmony = analyzeHarmony({ notes, durationBeats: 16, timeSignature: { numerator: 4, denominator: 4 } });
assert.equal(harmony.chords.length, 4);
assert.equal(formatChord(harmony.chords[0]), "C");

console.log("Harmonic analysis tests passed.");

function note(pitch, startBeat, durationBeats) {
  return { pitch, startBeat, durationBeats, velocity: 80 };
}

