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

// The page was busy: the note was given up before the press that was in time
// could be heard.  The press knows its own beat, and the miss is taken back.
{
  const session = createEvaluationSession({ toleranceBeats: 0.25 });
  judgeNoteOn(session, notes, { pitch: 60, beat: 0 });
  assert.deepEqual(judgeMisses(session, notes, 1.4).map((n) => n.id), ["b"]);
  assert.equal(judgeNoteOn(session, notes, { pitch: 64, beat: 1.3 }).type, "extra", "really late stays late");
  assert.equal(judgeNoteOn(session, notes, { pitch: 64, beat: 1.05 }).type, "hit");
  assert.deepEqual([session.hits, session.misses, session.extras], [2, 0, 1]);
  assert.deepEqual(judgeMisses(session, notes, 1.5), [], "and is not given up again");
  assert.equal(judgeNoteOn(session, notes, { pitch: 64, beat: 1.05 }).type, "extra", "one press, one note");
}

// ---------------------------------------------------------------------------
// Phase 3 (D3): the evaluator is indexed by pitch and walks time once
// ---------------------------------------------------------------------------

{
  const session = createEvaluationSession({ toleranceBeats: 0.25 });
  const tune = [note("a", 60, 0), note("b", 64, 1), note("c", 67, 2), note("d", 60, 3)];

  // Misses are reported once, as the clock passes each note.
  assert.deepEqual(judgeMisses(session, tune, 0.1).map((n) => n.id), [], "not late yet");
  assert.deepEqual(judgeMisses(session, tune, 0.5).map((n) => n.id), ["a"]);
  assert.deepEqual(judgeMisses(session, tune, 0.5).map((n) => n.id), [], "no double report");
  assert.deepEqual(judgeMisses(session, tune, 2.5).map((n) => n.id), ["b", "c"]);
  assert.equal(session.misses, 3);

  // A hit ahead of the cursor is not later reported as a miss.
  assert.equal(judgeNoteOn(session, tune, { pitch: 60, beat: 3.1 }).type, "hit");
  assert.deepEqual(judgeMisses(session, tune, 4).map((n) => n.id), [], "the hit note is not missed");
  assert.equal(session.misses, 3);
  assert.equal(session.hits, 1);

  // Seeking backwards rewinds the cursor without re-counting decided notes.
  assert.deepEqual(judgeMisses(session, tune, 1.0).map((n) => n.id), []);
  assert.equal(session.misses, 3);
  assert.deepEqual(judgeMisses(session, tune, 4).map((n) => n.id), []);
  assert.equal(session.misses, 3);

  // A different note list (hand mode, chunk, edit) starts its own walk.
  const other = [note("x", 72, 0)];
  assert.deepEqual(judgeMisses(session, other, 1).map((n) => n.id), ["x"]);
}

// Candidates are found by pitch, not by scanning the song.
{
  const session = createEvaluationSession({ toleranceBeats: 0.3 });
  const crowd = [];
  for (let i = 0; i < 5000; i += 1) {
    crowd.push(note(`n${i}`, 21 + (i % 88), i * 0.25));
  }
  const target = crowd.find((n) => n.pitch === 60 && n.startBeat > 100);
  const result = judgeNoteOn(session, crowd, { pitch: 60, beat: target.startBeat + 0.05 });
  assert.equal(result.type, "hit");
  assert.equal(result.note.id, target.id);

  // The cursor must beat re-deciding the whole list on every call.  Both ways
  // are measured here, so the assertion is a ratio rather than a wall-clock
  // budget that a loaded machine can miss.
  const CALLS = 1000;

  const walking = createEvaluationSession({ toleranceBeats: 0.3 });
  const cursorStart = process.hrtime.bigint();
  for (let i = 0; i < CALLS; i += 1) {
    judgeMisses(walking, crowd, i * 0.5);
  }
  const cursorMs = Number(process.hrtime.bigint() - cursorStart) / 1e6 / CALLS;

  // A fresh session per call has to look at every note again — the old cost.
  const rescanStart = process.hrtime.bigint();
  for (let i = 0; i < CALLS; i += 1) {
    judgeMisses(createEvaluationSession({ toleranceBeats: 0.3 }), crowd, i * 0.5);
  }
  const rescanMs = Number(process.hrtime.bigint() - rescanStart) / 1e6 / CALLS;

  assert.ok(
    cursorMs * 5 < rescanMs,
    `cursor ${cursorMs.toFixed(4)} ms vs rescan ${rescanMs.toFixed(4)} ms — expected at least 5x better`,
  );
}

console.log("Live evaluator tests passed.");

function note(id, pitch, startBeat) {
  return { id, pitch, startBeat, durationBeats: 1 };
}
