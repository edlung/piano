import assert from "node:assert/strict";
import { createEvaluationSession, evaluationStats, judgeMisses, judgeNoteOn } from "../apps/web/src/live-evaluator.js";

const notes = [
  note("a", 60, 0),
  note("b", 64, 1),
  note("c", 67, 2),
];

const session = createEvaluationSession({ toleranceBeats: 0.25 });

assert.equal(judgeNoteOn(session, notes, { pitch: 60, beat: 0.1 }).type, "hit");
assert.equal(judgeNoteOn(session, notes, { pitch: 62, beat: 0.2 }).type, "extra");
assert.equal(judgeNoteOn(session, notes, { pitch: 64, beat: 1.5 }).type, "extra");
assert.deepEqual(judgeMisses(session, notes, 2.6).map((missed) => missed.id), ["b", "c"]);

const stats = evaluationStats(session);
assert.equal(stats.hits, 1);
assert.equal(stats.extras, 2);
assert.equal(stats.misses, 2);
assert.equal(Math.round(stats.averageTimingErrorBeats * 100), 10);

const waitSession = createEvaluationSession();
assert.equal(judgeNoteOn(waitSession, notes, { pitch: 64, beat: 1.25, mode: "wait" }).type, "hit");
assert.equal(judgeNoteOn(waitSession, notes, { pitch: 64, beat: 1.25, mode: "wait" }).type, "extra");

console.log("Live evaluator tests passed.");

function note(id, pitch, startBeat) {
  return { id, pitch, startBeat, durationBeats: 1 };
}
