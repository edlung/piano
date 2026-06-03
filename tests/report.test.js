import assert from "node:assert/strict";
import { createPracticeReport } from "../apps/web/src/report.js";

const report = createPracticeReport(
  { title: "Song", durationBeats: 8, tempoEvents: [{ beat: 0, bpm: 100 }] },
  {
    level: "beginner",
    options: { leftHandStyle: "root_notes" },
    summary: { estimatedDifficulty: 35 },
    rightHand: [{ id: "rh-1", hand: "right", pitch: 60, startBeat: 0, durationBeats: 1, confidence: 0.5 }],
    leftHand: [{ id: "lh-1", hand: "left", pitch: 48, startBeat: 0, durationBeats: 2, confidence: 0.9 }],
    practiceChunks: [
      { id: "chunk-1", name: "1", startBeat: 0, endBeat: 4 },
      { id: "chunk-2", name: "2", startBeat: 4, endBeat: 8 },
    ],
  },
  {
    chunks: {
      "chunk-1": {
        attempts: 2,
        bestAccuracy: 95,
        bestTempoPercent: 75,
        mastered: true,
        history: [{ accuracy: 95 }],
      },
    },
  },
  {
    key: { tonic: "C", mode: "major" },
    chords: [
      { root: "C", quality: "maj", startBeat: 0, durationBeats: 4, confidence: 0.85 },
      { root: "G", quality: "maj", startBeat: 4, durationBeats: 4, confidence: 0.55 },
    ],
  },
);

assert.equal(report.song.title, "Song");
assert.equal(report.progress.totalChunks, 2);
assert.equal(report.progress.masteredChunks, 1);
assert.equal(report.progress.totalAttempts, 2);
assert.equal(report.progress.chunks[1].bestAccuracy, 0);
assert.equal(report.arrangement.rightHandNotes, 1);
assert.equal(report.review.lowConfidenceNotes.length, 1);
assert.equal(report.review.lowConfidenceNotes[0].id, "rh-1");
assert.equal(report.review.lowConfidenceChords.length, 1);
assert.equal(report.review.lowConfidenceChords[0].root, "G");
assert.equal(Math.round(report.review.noteAverageConfidence * 100), 70);
assert.equal(Math.round(report.review.chordAverageConfidence * 100), 70);

console.log("Practice report tests passed.");
