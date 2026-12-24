import assert from "node:assert/strict";
import { createOctaveWatch, octaveText } from "../apps/web/src/octave-watch.js";

const right = (pitch) => [{ pitch, hand: "right" }];

/** Play a tune `shift` semitones away; the keys at `placed` are struck right. */
function play(tune, shift, { placed = [], attempt = {}, watch = createOctaveWatch() } = {}) {
  return tune.map((pitch, i) => {
    const hit = placed.includes(i);
    return watch.press(attempt, { pitch: hit ? pitch : pitch + shift, hit, due: right(pitch) });
  });
}

const TUNE = [60, 62, 64, 65, 67, 69];

// The third key in a row tells, and it is said once.
assert.deepEqual(play(TUNE, 12), [null, null, { octaves: 1, hand: "right" }, null, null, null]);
assert.deepEqual(play(TUNE, -12)[2], { octaves: -1, hand: "right" });
assert.deepEqual(play(TUNE, 24)[2], { octaves: 2, hand: "right" });

// Other mistakes are not a matter of octaves.
assert.ok(play(TUNE, 1).every((found) => found === null));
assert.ok(play(TUNE, 7).every((found) => found === null));

// A key named wrongly by the microphone in between does not hide the slip…
assert.deepEqual(play(TUNE, 12, { placed: [1] })[3], { octaves: 1, hand: "right" });
// …but a hand that plays mostly right is in its place.
assert.ok(play(TUNE, 12, { placed: [1, 2, 4] }).every((found) => found === null));

// Up and down by turns is no shift of the hand.
{
  const watch = createOctaveWatch(), attempt = {};
  const found = [12, -12, 12, -12].map((shift) => watch.press(attempt, { pitch: 60 + shift, hit: false, due: right(60) }));
  assert.ok(found.every((slip) => slip === null));
}

// Every attempt starts from nothing and may be told again.
{
  const watch = createOctaveWatch();
  assert.equal(play(TUNE.slice(0, 2), 12, { watch, attempt: {} }).at(-1), null);
  assert.equal(play(TUNE.slice(0, 2), 12, { watch, attempt: {} }).at(-1), null);
  assert.ok(play(TUNE.slice(0, 3), 12, { watch, attempt: {} }).at(-1));
}

// Both hands off: no single hand is blamed.
{
  const watch = createOctaveWatch(), attempt = {};
  const due = [{ pitch: 48, hand: "left" }, { pitch: 60, hand: "right" }];
  const found = [48, 60, 48].map((pitch) => watch.press(attempt, { pitch: pitch - 12, hit: false, due }));
  // 48 is also an octave under the right hand's note, so it is asked from both.
  assert.equal(found.at(-1)?.octaves, -1);
}

assert.equal(octaveText({ octaves: 1, hand: "right" }),
  "Похоже, правая рука стоит на октаву выше. Играйте левее: подсвеченные клавиши покажут место.");
assert.equal(octaveText({ octaves: -2, hand: null }),
  "Похоже, руки стоят на две октавы ниже. Играйте правее: подсвеченные клавиши покажут место.");
