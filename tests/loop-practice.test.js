import assert from "node:assert/strict";
import { loopStatus, normalizeRepeatCount, shouldContinueLoop } from "../apps/web/src/loop-practice.js";

assert.equal(normalizeRepeatCount("3"), 3);
assert.equal(normalizeRepeatCount("bad"), 1);
assert.equal(normalizeRepeatCount(12), 8);
assert.equal(shouldContinueLoop(1, 3), true);
assert.equal(shouldContinueLoop(3, 3), false);
assert.equal(loopStatus(1, 1), "Single pass");
assert.equal(loopStatus(2, 5), "Repeat 2/5");

console.log("Loop practice tests passed.");

