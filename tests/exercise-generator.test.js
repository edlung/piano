import assert from "node:assert/strict";
import {
  detectIntervalErrors,
  detectProblemNotes,
  detectRhythmErrors,
  generateExercises,
} from "../apps/web/src/exercise-generator.js";

function makeNote(id, pitch, startBeat, durationBeats, hand) {
  return { id, pitch, startBeat, durationBeats, velocity: 74, source: "fixture", hand };
}

function makeArrangement(rightNotes, leftNotes) {
  return {
    rightHand: rightNotes,
    leftHand: leftNotes,
  };
}

function makeChunkProgress(missedNoteIds, timingErrors) {
  const problemNotes = {};
  for (const noteId of missedNoteIds) {
    problemNotes[noteId] = {
      missCount: (problemNotes[noteId]?.missCount ?? 0) + 1,
      firstMissedAt: "2026-01-01T00:00:00Z",
      lastMissedAt: "2026-01-01T00:00:00Z",
      totalTimingError: 0,
      timingCount: 0,
    };
    // Duplicate to reach threshold
    problemNotes[noteId].missCount = 3;
  }
  for (const { noteId, error } of timingErrors ?? []) {
    if (problemNotes[noteId]) {
      problemNotes[noteId].totalTimingError += Math.abs(error);
      problemNotes[noteId].timingCount += 1;
    }
  }
  return {
    attempts: 5,
    bestAccuracy: 65,
    bestTempoPercent: 60,
    mastered: false,
    problemNotes,
  };
}

// -----------------------------------------------------------------------
// Tests
// -----------------------------------------------------------------------

const testNotes = [
  makeNote("n1", 60, 0, 1, "right"),
  makeNote("n2", 67, 1, 1, "right"),  // C→G jump of 7 semitones
  makeNote("n3", 64, 2, 1, "right"),
  makeNote("n4", 72, 3, 1, "right"),  // another jump
];
const testArr = makeArrangement(testNotes, [
  makeNote("l1", 48, 0, 2, "left"),
]);

// Problem notes
function testDetectProblemNotes() {
  const cp = makeChunkProgress(["n2", "n4"], []);
  const problems = detectProblemNotes(cp, testArr);
  console.assert(problems.length === 2, "should find 2 problem notes");
  console.assert(problems[0].noteId === "n2", "most missed should come first");
  console.log("✓ detectProblemNotes");
}

// Interval errors
function testDetectIntervalErrors() {
  const cp = makeChunkProgress(["n2", "n4"], []);
  const intervals = detectIntervalErrors(cp, testArr);
  console.assert(intervals.length >= 1, "should detect at least 1 interval error");
  const n2Interval = intervals.find((p) => p.toNote.id === "n2");
  console.assert(n2Interval != null, "should find n2 interval");
  console.assert(n2Interval.interval === 7, "C→G is 7 semitones");
  console.log("✓ detectIntervalErrors");
}

// Rhythm errors
function testDetectRhythmErrors() {
  const cp = makeChunkProgress([], [{ noteId: "n2", error: 0.35 }]);
  // Need timingCount >= 2 for rhythm detection
  cp.problemNotes["n2"] = { missCount: 1, totalTimingError: 0.7, timingCount: 2, firstMissedAt: "x", lastMissedAt: "x" };
  const rhythms = detectRhythmErrors(cp, testArr);
  console.assert(rhythms.length >= 1, "should detect rhythm error");
  console.assert(rhythms[0].tendency === "late", "positive error = late");
  console.log("✓ detectRhythmErrors");
}

// No errors with clean data
function testNoFalsePositives() {
  const cp = { attempts: 5, bestAccuracy: 90, problemNotes: {} };
  const problems = detectProblemNotes(cp, testArr);
  console.assert(problems.length === 0, "clean data should have 0 problems");
  const intervals = detectIntervalErrors(cp, testArr);
  console.assert(intervals.length === 0, "clean data should have 0 intervals");
  const rhythms = detectRhythmErrors(cp, testArr);
  console.assert(rhythms.length === 0, "clean data should have 0 rhythms");
  console.log("✓ noFalsePositives");
}

// Generate exercises
function testGenerateExercises() {
  const cp = makeChunkProgress(["n2"], [{ noteId: "n2", error: 0.3 }]);
  // Need at least 2 attempts
  cp.attempts = 3;
  const exercises = generateExercises("chunk-1", { chunks: { "chunk-1": cp } }, testArr);
  console.assert(exercises.length >= 1, "should generate at least 1 exercise");
  const ex = exercises[0];
  console.assert(typeof ex.type === "string", "exercise has type");
  console.assert(typeof ex.label === "string", "exercise has label");
  console.assert(typeof ex.recommendedTempo === "number", "exercise has tempo");
  const words = exercises.map((e) => `${e.label} ${e.description}`).join(" ");
  assert.doesNotMatch(words, /beat|Ramp|Играй |Повышай|Опаздываешь|Спешишь/, "one language, one tone");
  console.log("✓ generateExercises: " + exercises.length + " exercises generated");
}

// Few attempts = no exercises
function testTooFewAttempts() {
  const cp = makeChunkProgress(["n2"], []);
  cp.attempts = 1;  // only 1 attempt
  const exercises = generateExercises("chunk-1", { chunks: { "chunk-1": cp } }, testArr);
  console.assert(exercises.length === 0, "< 2 attempts = no exercises");
  console.log("✓ tooFewAttempts");
}

// Run
testDetectProblemNotes();
testDetectIntervalErrors();
testDetectRhythmErrors();
testNoFalsePositives();
testGenerateExercises();
testTooFewAttempts();
console.log("\nExercise generator tests passed.");
