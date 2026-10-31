import assert from "node:assert/strict";
import {
  arrangementConfidence,
  averageConfidence,
  chordKey,
  confidenceClass,
  confidenceLabel,
  harmonyConfidence,
  hasReviewableContent,
  lowConfidenceChords,
  lowConfidenceNotes,
  nextLowConfidenceChord,
  nextLowConfidenceNote,
  reviewStatus,
} from "../apps/web/src/review.js";

const arrangement = {
  rightHand: [
    { id: "a", startBeat: 4, pitch: 62, confidence: 0.8 },
    { id: "b", startBeat: 0, pitch: 60, confidence: 0.4 },
    { id: "c", startBeat: 2, pitch: 61, confidence: 0.59 },
  ],
  leftHand: [
    { id: "d", startBeat: 1, pitch: 48 },
    { id: "e", startBeat: 3, pitch: 50, confidence: 0.2 },
  ],
};

assert.deepEqual(lowConfidenceNotes(arrangement).map((note) => note.id), ["b", "c", "e"]);
assert.equal(nextLowConfidenceNote(arrangement, null).id, "b");
assert.equal(nextLowConfidenceNote(arrangement, "b").id, "c");
assert.equal(nextLowConfidenceNote(arrangement, "e").id, "b");
assert.equal(confidenceLabel(0.456), "46%");
assert.equal(confidenceLabel(undefined), "n/a");
assert.equal(confidenceClass(0.3), "low");
assert.equal(confidenceClass(0.6), "medium");
assert.equal(confidenceClass(0.9), "high");
assert.equal(confidenceClass(undefined), "unknown");
assert.equal(confidenceLabel(arrangementConfidence(arrangement)), "50%");
assert.equal(averageConfidence([{ confidence: 0.2 }, {}, { confidence: 0.8 }]), 0.5);
assert.equal(averageConfidence([{}]), null);

const harmony = {
  chords: [
    { root: "C", startBeat: 4, confidence: 0.8 },
    { root: "F", startBeat: 0, confidence: 0.55 },
    { root: "G", startBeat: 8 },
    { root: "Am", startBeat: 12, confidence: 0.4 },
  ],
};

assert.deepEqual(lowConfidenceChords(harmony).map((chord) => chord.root), ["F", "Am"]);
assert.equal(confidenceLabel(harmonyConfidence(harmony)), "58%");
assert.equal(nextLowConfidenceChord(harmony, null).root, "F");
assert.equal(nextLowConfidenceChord(harmony, chordKey(harmony.chords[1])).root, "Am");
assert.equal(nextLowConfidenceChord(harmony, chordKey(harmony.chords[3])).root, "F");
assert.equal(reviewStatus(arrangement, harmony).state, "needs_review");
assert.equal(reviewStatus({ rightHand: [{ confidence: 1 }], leftHand: [] }, { chords: [{ confidence: 1 }] }).state, "complete");
assert.equal(reviewStatus(null, harmony).state, "empty");

// --- hasReviewableContent (D7: review is a separate, optional scenario) ---

// A faithfully-imported MIDI/demo song: no note has ever been assigned a
// confidence value, and this particular document has no chords either
// (e.g. an arrangement file that shipped none) — truly nothing to review.
const noConfidenceAtAll = {
  rightHand: [{ id: "a", pitch: 60, confidence: null }],
  leftHand: [{ id: "b", pitch: 48 }],
};
assert.equal(hasReviewableContent(noConfidenceAtAll, { chords: [] }), false);
assert.equal(hasReviewableContent(noConfidenceAtAll, null), false);
assert.equal(hasReviewableContent(null, null), false, "no document at all");
assert.equal(hasReviewableContent(null, { chords: [] }), false);

// Any numeric confidence anywhere — a transcribed note, or a harmonic-
// analysis chord score — is something a person could accept or doubt.
assert.equal(hasReviewableContent(noConfidenceAtAll, harmony), true, "chords carry real confidence");
assert.equal(hasReviewableContent(arrangement, { chords: [] }), true, "notes carry real confidence");
assert.equal(hasReviewableContent(arrangement, harmony), true);

console.log("Review helper tests passed.");
