import assert from "node:assert/strict";
import { allExpectedAtBeatJudged, expectedNotesAtBeat, nextExpectedBeat } from "../apps/web/src/wait-mode.js";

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

console.log("Wait mode tests passed.");

