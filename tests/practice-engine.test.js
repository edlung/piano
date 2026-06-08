import assert from "node:assert/strict";
import { recommendTempo, summarizePractice } from "../apps/web/src/practice-engine.js";

// ===========================================================================
// recommendTempo
// ===========================================================================

// --- High accuracy: increase tempo ---

assert.equal(recommendTempo(70, 95, 0), 75, "95% accuracy → +5 tempo");
assert.equal(recommendTempo(70, 90, 0), 75, "90% accuracy, 0 extras → +5 tempo");
assert.equal(recommendTempo(70, 90, 2), 75, "90% accuracy, 2 extras → +5 tempo");
assert.equal(recommendTempo(100, 95, 1), 105, "95% accuracy → +5 from 100");
assert.equal(recommendTempo(116, 95, 0), 120, "Cap at 120 (116+5 clamped)");
assert.equal(recommendTempo(118, 90, 0), 120, "Cap at 120 (118+5 clamped)");
assert.equal(recommendTempo(120, 95, 0), 120, "Already at 120, stays");

// --- Low accuracy: decrease tempo ---

assert.equal(recommendTempo(70, 60, 0), 60, "<65% accuracy → -10 tempo");
assert.equal(recommendTempo(70, 64, 0), 60, "64% accuracy → -10 tempo");
assert.equal(recommendTempo(50, 64, 0), 40, "64% accuracy from 50 → 40 (floor)");
assert.equal(recommendTempo(45, 60, 0), 40, "60% accuracy from 45 → clamped to 40");

// --- Many extras → decrease ---

assert.equal(recommendTempo(70, 90, 9), 60, "90% but 9 extras → -10 tempo");
assert.equal(recommendTempo(70, 85, 10), 60, "85% but 10 extras → -10 tempo");

// --- Moderate accuracy: small decrease ---

assert.equal(recommendTempo(70, 78, 1), 65, "78% accuracy → -5 tempo");
assert.equal(recommendTempo(70, 79, 0), 65, "79% accuracy → -5 tempo");
assert.equal(recommendTempo(70, 75, 3), 65, "75% accuracy → -5 tempo");
assert.equal(recommendTempo(45, 75, 0), 40, "75% accuracy from 45 → floor at 40");

// --- 80-89% accuracy with ≤2 extras: keep tempo ---

assert.equal(recommendTempo(70, 84, 1), 70, "84% accuracy, 1 extra → keep tempo");
assert.equal(recommendTempo(70, 80, 0), 70, "80% accuracy, 0 extras → keep tempo");
assert.equal(recommendTempo(70, 85, 2), 70, "85% accuracy, 2 extras → keep tempo");
assert.equal(recommendTempo(70, 88, 3), 70, "88% accuracy, 3 extras → keep tempo (extras ≤8, accuracy ≥80)");

// --- Edge cases ---

assert.equal(recommendTempo(0, 0, 0), 40, "Zero tempo floored at 40 (min tempo)");
assert.equal(recommendTempo(70, 65, 0), 65, "Exactly at 65% → -5 (not < 65, falls to <80 branch)");
assert.equal(recommendTempo(70, 65, 8), 65, "65% and 8 extras → -5 (<80 branch, extras ≤8)");
assert.equal(recommendTempo(70, 90, 3), 70, "90% but 3 extras → keep tempo (extras ≤8, accuracy ≥90 with too many extras to increase)");

// ===========================================================================
// summarizePractice
// ===========================================================================

// --- Strong performance ---

const strong = summarizePractice({ hits: 9, misses: 1, extras: 1 }, 10, 70);
assert.equal(strong.expected, 10, "Expected count");
assert.equal(strong.hits, 9, "Hits");
assert.equal(strong.misses, 1, "Misses");
assert.equal(strong.extras, 1, "Extras");
assert.equal(strong.attempted, 10, "Attempted = hits + misses");
assert.equal(strong.accuracy, 90, "Accuracy 90%");
assert.equal(strong.timingGrade, "steady", "Timing steady");
assert.equal(strong.nextTempoPercent, 75, "Next tempo 75");
assert.match(strong.message, /поднять темп/, "Message suggests raising tempo");

// --- Weak performance ---

const weak = summarizePractice({ hits: 4, misses: 6, extras: 0 }, 10, 70);
assert.equal(weak.accuracy, 40, "Accuracy 40%");
assert.equal(weak.nextTempoPercent, 60, "Next tempo 60");
assert.match(weak.message, /Снизь темп/, "Message suggests lowering tempo");

// --- Messy timing ---

const messy = summarizePractice({ hits: 5, misses: 5, extras: 5 }, 10, 70);
assert.equal(messy.timingGrade, "messy", "Timing grade messy due to many extras");
// accuracy < 65 takes priority in message
assert.match(messy.message, /Снизь темп/, "Message suggests lowering tempo (accuracy < 65 priority)");

// --- Unstable timing ---

const unstable = summarizePractice({ hits: 5, misses: 4, extras: 1 }, 10, 70);
assert.equal(unstable.timingGrade, "unstable", "Timing grade unstable due to misses > 25% of hits");
// 4 misses > 5*0.25 = 1.25 → unstable

// --- Steady timing ---

const steady = summarizePractice({ hits: 9, misses: 1, extras: 1 }, 10, 70);
assert.equal(steady.timingGrade, "steady", "Timing grade steady");

// --- Almost good: keep tempo ---

const almost = summarizePractice({ hits: 8, misses: 2, extras: 1 }, 10, 70);
assert.equal(almost.accuracy, 80, "Accuracy 80%");
assert.equal(almost.nextTempoPercent, 70, "Tempo unchanged");
assert.match(almost.message, /Темп подходит/, "Message says tempo is fine (80% is not < 80)");

// --- Perfect score ---

const perfect = summarizePractice({ hits: 10, misses: 0, extras: 0 }, 10, 70);
assert.equal(perfect.accuracy, 100, "Accuracy 100%");
assert.equal(perfect.nextTempoPercent, 75, "Tempo increases");

// --- Zero expected notes ---

const zero = summarizePractice({ hits: 0, misses: 0, extras: 0 }, 0, 70);
assert.equal(zero.accuracy, 0, "Zero expected → 0% accuracy");
assert.equal(zero.expected, 0, "Zero expected");

// --- Negative values sanitized ---

const neg = summarizePractice({ hits: -5, misses: -3, extras: -1 }, -10, 70);
assert.equal(neg.hits, 0, "Negative hits → 0");
assert.equal(neg.misses, 0, "Negative misses → 0");
assert.equal(neg.extras, 0, "Negative extras → 0");
assert.equal(neg.expected, 0, "Negative expected → 0");

// --- Missing fields ---

const missing = summarizePractice({}, 10, 70);
assert.equal(missing.hits, 0, "Missing hits → 0");
assert.equal(missing.misses, 0, "Missing misses → 0");
assert.equal(missing.extras, 0, "Missing extras → 0");

// --- Tempo stays message ---

const stay = summarizePractice({ hits: 8, misses: 2, extras: 2 }, 10, 70);
assert.equal(stay.nextTempoPercent, 70, "Tempo stays");
assert.match(stay.message, /Темп подходит/, "Message says tempo is fine");

console.log("Practice engine tests passed.");
