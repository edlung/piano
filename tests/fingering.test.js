import assert from "node:assert/strict";
import { assignFingering } from "../apps/web/src/fingering.js";

const arrangement = assignFingering({
  rightHand: [
    { id: "r1", pitch: 60, startBeat: 0 },
    { id: "r2", pitch: 62, startBeat: 1 },
    { id: "r3", pitch: 64, startBeat: 2 },
    { id: "r4", pitch: 72, startBeat: 3 },
  ],
  leftHand: [
    { id: "l1", pitch: 48, startBeat: 0 },
    { id: "l2", pitch: 47, startBeat: 1 },
  ],
});

assert.deepEqual(arrangement.rightHand.map((note) => note.finger), [1, 2, 3, 5]);
assert.deepEqual(arrangement.leftHand.map((note) => note.finger), [5, 5]);
assert.equal(assignFingering(null), null);

console.log("Fingering tests passed.");

