import assert from "node:assert/strict";
import { handModeLabel, notesForHandMode } from "../apps/web/src/hand-mode.js";

const arrangement = {
  rightHand: [{ id: "r1" }, { id: "r2" }],
  leftHand: [{ id: "l1" }],
};

assert.deepEqual(notesForHandMode(arrangement, "right").map((note) => note.id), ["r1", "r2"]);
assert.deepEqual(notesForHandMode(arrangement, "left").map((note) => note.id), ["l1"]);
assert.deepEqual(notesForHandMode(arrangement, "both").map((note) => note.id), ["r1", "r2", "l1"]);
assert.deepEqual(notesForHandMode(null, "both"), []);
assert.equal(handModeLabel("right"), "Right hand");
assert.equal(handModeLabel("left"), "Left hand");
assert.equal(handModeLabel("both"), "Both hands");

console.log("Hand mode tests passed.");

