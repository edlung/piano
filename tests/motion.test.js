import assert from "node:assert/strict";
import { lanes, lookAhead, waitOnset } from "../apps/web/src/motion/geometry.js";
import { createPitchWindow } from "../apps/web/src/pitch-window.js";
import { findExample } from "../apps/web/src/examples.js";
import { parseMidi } from "../apps/web/src/midi.js";
import { createFaithfulArrangement } from "../apps/web/src/arrangement.js";

const window = createPitchWindow({ low: 36, high: 96 });
const columns = lanes(window, 1440);
assert.equal(columns.get(48).x, 300);
assert.equal(columns.get(67).x, 740);
assert.equal(columns.get(76).x, 940);
for (const low of [21, 37, 48, 53]) {
  const cols = lanes(createPitchWindow({ low, high: low + 25 }), 390);
  for (const { x, keyWidth } of cols.values()) {
    assert.ok(x - keyWidth / 2 >= -0.001 && x + keyWidth / 2 <= 390.001);
  }
}
assert.ok(lookAhead(170) < lookAhead(600));
const bytes = findExample("clair").createMidi();
const song = parseMidi(bytes.buffer, "clair.mid");
const { leftHand, rightHand } = createFaithfulArrangement(song);
assert.deepEqual(
  leftHand.filter((n) => n.startBeat === 48).map((n) => n.pitch),
  [48],
);
assert.deepEqual(
  rightHand.filter((n) => n.startBeat === 48).map((n) => n.pitch),
  [67, 76],
);
assert.equal(waitOnset(rightHand, 48.18), 48);
assert.equal(waitOnset(rightHand, 48.9), 49.5);
assert.equal(waitOnset([], 48), 48);
