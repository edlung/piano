import assert from "node:assert/strict";
import { loopStatus, normalizeRepeatCount, shouldContinueLoop } from "../apps/web/src/loop-practice.js";

assert.equal(normalizeRepeatCount("3"), 3);
assert.equal(normalizeRepeatCount("bad"), 1);
assert.equal(normalizeRepeatCount(12), 8);
assert.equal(normalizeRepeatCount("infinite"), Infinity);
assert.equal(shouldContinueLoop(1, 3), true);
assert.equal(shouldContinueLoop(3, 3), false);
assert.equal(shouldContinueLoop(99, Infinity), true);
assert.equal(loopStatus(1, 1), "Single pass");
assert.equal(loopStatus(2, 5), "Repeat 2/5");
assert.equal(loopStatus(7, Infinity), "Loop 7/∞");

console.log("Loop practice tests passed.");
