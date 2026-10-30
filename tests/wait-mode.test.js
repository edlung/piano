import assert from "node:assert/strict";
import {
  MIN_REST_BEATS,
  allExpectedAtBeatJudged,
  expectedNotesAtBeat,
  nextExpectedBeat,
  restBetween,
} from "../apps/web/src/wait-mode.js";

const notes = [
  { id: "a", startBeat: 0 },
  { id: "b", startBeat: 0 },
  { id: "c", startBeat: 1 },
];

assert.deepEqual(expectedNotesAtBeat(notes, 0).map((note) => note.id), ["a", "b"]);
assert.equal(nextExpectedBeat(notes, 0), 1);
assert.equal(nextExpectedBeat(notes, 1), null);
assert.equal(allExpectedAtBeatJudged(expectedNotesAtBeat(notes, 0), new Set(["a"])), false);
assert.equal(allExpectedAtBeatJudged(expectedNotesAtBeat(notes, 0), new Set(["a", "b"])), true);


// ---------------------------------------------------------------------------
// Rests (D2): a real rest is played out, a close gap is not
// ---------------------------------------------------------------------------

const withRest = [
  { id: "a", startBeat: 0 },
  { id: "b", startBeat: 0.25 },   // ornament-level gap
  { id: "c", startBeat: 4 },      // after a rest
];

assert.equal(restBetween(withRest, 0), null, "a quarter-beat gap advances at once");
assert.deepEqual(restBetween(withRest, 0.25), { fromBeat: 0.25, toBeat: 4, restBeats: 3.75 });
assert.equal(restBetween(withRest, 4), null, "no rest after the last note");
assert.deepEqual(restBetween(withRest, 0, { minRestBeats: 0.25 }), {
  fromBeat: 0,
  toBeat: 0.25,
  restBeats: 0.25,
});
// The caller can pass the onset it already computed; null falls back to
// looking the next onset up.
assert.deepEqual(restBetween(withRest, 1, { nextBeat: 4 }), { fromBeat: 1, toBeat: 4, restBeats: 3 });
assert.deepEqual(restBetween(withRest, 1, { nextBeat: null }), { fromBeat: 1, toBeat: 4, restBeats: 3 });
assert.equal(restBetween([], 1), null, "nothing left to wait for");
assert.equal(MIN_REST_BEATS > 0, true);

console.log("Wait mode tests passed.");

