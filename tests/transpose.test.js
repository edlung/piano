import assert from "node:assert/strict";
import { recommendTranspose, transposeArrangement, transposeHarmony, transposeRoot } from "../apps/web/src/transpose.js";

assert.equal(recommendTranspose({ tonic: "C", mode: "major" }), 0);
assert.equal(recommendTranspose({ tonic: "F#", mode: "major" }), -1);
assert.equal(transposeRoot("C", 2), "D");
assert.equal(transposeRoot("Bb", -2), "G#");

const arrangement = {
  options: {},
  summary: {},
  rightHand: [{ id: "r", pitch: 60 }],
  leftHand: [{ id: "l", pitch: 36 }],
};
const shifted = transposeArrangement(arrangement, 2);
assert.equal(shifted.rightHand[0].pitch, 62);
assert.equal(shifted.leftHand[0].pitch, 38);
assert.equal(shifted.summary.transposeSemitones, 2);

// Crossed hands move with the rest: only the ends of the keyboard stop a note.
const crossed = transposeArrangement({ rightHand: [{ id: "r", pitch: 33 }], leftHand: [{ id: "l", pitch: 76 }, { id: "top", pitch: 107 }] }, 2);
assert.deepEqual([crossed.rightHand[0].pitch, crossed.leftHand[0].pitch, crossed.leftHand[1].pitch], [35, 78, 108]);

const harmony = transposeHarmony({
  key: { tonic: "F#", mode: "major" },
  chords: [{ root: "F#", quality: "maj" }, { root: "B", quality: "maj" }],
}, -6);
assert.equal(harmony.key.tonic, "C");
assert.deepEqual(harmony.chords.map((chord) => chord.root), ["C", "F"]);

console.log("Transpose tests passed.");
