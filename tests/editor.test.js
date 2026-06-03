import assert from "node:assert/strict";
import {
  deleteArrangementNote,
  findArrangementNote,
  moveArrangementNote,
  resizeArrangementNote,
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

console.log("Arrangement editor tests passed.");

