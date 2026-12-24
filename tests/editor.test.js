import assert from "node:assert/strict";
import {
  addArrangementNote,
  deleteArrangementNote,
  findArrangementNote,
  moveArrangementNote,
  placeNote,
  resizeArrangementNote,
  switchArrangementNoteHand,
  transposeArrangementNote,
} from "../apps/web/src/editor.js";

const arrangement = {
  rightHand: [
    { id: "rh-1", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80, hand: "right" },
  ],
  leftHand: [
    { id: "lh-1", pitch: 48, startBeat: 0, durationBeats: 2, velocity: 70, hand: "left" },
  ],
};

const transposed = transposeArrangementNote(arrangement, "rh-1", 2);
assert.equal(findArrangementNote(transposed, "rh-1").pitch, 62);
assert.equal(findArrangementNote(transposed, "rh-1").source, "manual");

const moved = moveArrangementNote(transposed, "rh-1", 0.25);
assert.equal(findArrangementNote(moved, "rh-1").startBeat, 0.25);

const resized = resizeArrangementNote(moved, "rh-1", -0.75);
assert.equal(findArrangementNote(resized, "rh-1").durationBeats, 0.25);

const deleted = deleteArrangementNote(resized, "lh-1");
assert.equal(deleted.leftHand.length, 0);
assert.equal(deleted.rightHand.length, 1);

// A half-tone up is a half-tone up wherever the hand happens to be.
const high = { rightHand: [], leftHand: [{ id: "x", pitch: 80, startBeat: 0, durationBeats: 1, hand: "left" }] };
assert.equal(findArrangementNote(transposeArrangementNote(high, "x", 1), "x").pitch, 81);
assert.equal(findArrangementNote(transposeArrangementNote(high, "x", 99), "x").pitch, 108, "the keyboard ends at C8");

const switched = switchArrangementNoteHand(arrangement, "lh-1");
assert.deepEqual([switched.leftHand.length, switched.rightHand.map((note) => note.id)], [0, ["lh-1", "rh-1"]]);
assert.equal(findArrangementNote(switched, "lh-1").hand, "right");
assert.equal(arrangement.leftHand.length, 1, "arrangements are never changed in place");
assert.equal(switchArrangementNoteHand(arrangement, "missing"), arrangement);

const added = addArrangementNote(arrangement, { id: "new", pitch: 50, startBeat: 1, durationBeats: 1, hand: "left" });
assert.deepEqual(added.leftHand.map((note) => note.id), ["lh-1", "new"]);
assert.equal(findArrangementNote(added, "new").source, "manual");

// Where a press puts a note: with its neighbours, or on the grid.
const around = [
  { pitch: 48, startBeat: 0.97, durationBeats: 3, velocity: 60, hand: /** @type {const} */ ("left") },
  { pitch: 72, startBeat: 3, durationBeats: 0.5, velocity: 90, hand: /** @type {const} */ ("right") },
];
assert.deepEqual(placeNote(around, { pitch: 52, beat: 1.1 }), { pitch: 52, startBeat: 0.97, durationBeats: 2, velocity: 60, hand: "left" });
assert.deepEqual(placeNote(around, { pitch: 70, beat: 2.3 }), { pitch: 70, startBeat: 2.25, durationBeats: 0.5, velocity: 90, hand: "right" });
assert.deepEqual(placeNote([], { pitch: 40, beat: 0.1 }), { pitch: 40, startBeat: 0, durationBeats: 1, velocity: 76, hand: "left" });

console.log("Arrangement editor tests passed.");

