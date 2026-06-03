import assert from "node:assert/strict";
import { keyboardKeyToPitch, keyboardLegend } from "../apps/web/src/keyboard-input.js";

assert.equal(keyboardKeyToPitch("a"), 60);
assert.equal(keyboardKeyToPitch("A"), 60);
assert.equal(keyboardKeyToPitch("w"), 61);
assert.equal(keyboardKeyToPitch("x"), null);
assert.equal(keyboardLegend()[0].key, "a");
assert.equal(keyboardLegend().at(-1).pitch, 76);

console.log("Keyboard input tests passed.");

