import assert from "node:assert/strict";
import {
  accuracyStars,
  attemptResultModel,
  barRangeLabel,
  chordPrompt,
  difficultyLabel,
  formatApproxDuration,
  formatClock,
  fragmentName,
  fragmentOptionLabel,
  plural,
  snapTempo,
  songSummaryLine,
  toggleHand,
  weakSpotsFromMisses,
  WORDS,
} from "../apps/web/src/ux-format.js";

// Russian plurals, including the 11–14 exception.
assert.equal(plural(1, WORDS.track), "1 дорожка");
assert.equal(plural(3, WORDS.track), "3 дорожки");
assert.equal(plural(5, WORDS.track), "5 дорожек");
assert.equal(plural(11, WORDS.bar), "11 тактов");
assert.equal(plural(14, WORDS.bar), "14 тактов");
assert.equal(plural(21, WORDS.bar), "21 такт");
assert.equal(plural(22, WORDS.bar), "22 такта");
assert.equal(plural(0, WORDS.note), "0 нот");
assert.equal(plural(112, WORDS.note), "112 нот");

// Clock format.
assert.equal(formatClock(0), "0:00");
assert.equal(formatClock(7.9), "0:07");
assert.equal(formatClock(225), "3:45");
assert.equal(formatClock(3723), "1:02:03");
assert.equal(formatClock(-4), "0:00");
assert.equal(formatClock(Number.NaN), "0:00");

assert.equal(formatApproxDuration(35), "около 40 секунд");
assert.equal(formatApproxDuration(4), "около 10 секунд");
assert.equal(formatApproxDuration(170), "около 3 минут");
assert.equal(formatApproxDuration(60), "около 1 минуты");

// Bars and fragments.
assert.equal(barRangeLabel(0, 0), "такт 1");
assert.equal(barRangeLabel(0, 3), "такты 1–4");
assert.equal(fragmentName(1, 8, 15), "Фрагмент 2 · такты 9–16");
assert.equal(fragmentOptionLabel("Фрагмент 1 · такты 1–8", null), "Фрагмент 1 · такты 1–8");
assert.equal(fragmentOptionLabel("Ф", { attempts: 2, bestAccuracy: 82 }), "Ф · 82 %");
assert.equal(fragmentOptionLabel("Ф", { attempts: 2, bestAccuracy: 95, mastered: true }), "✓ Ф");

// Header summary.
assert.equal(songSummaryLine({ seconds: 24, bars: 4 }), "0:24 · 4 такта");
assert.equal(songSummaryLine({ seconds: 24, bars: 4, difficulty: 62 }), "0:24 · 4 такта · средняя");
assert.equal(difficultyLabel(0), null);
assert.equal(difficultyLabel(20).stars, 1);
assert.equal(difficultyLabel(80).stars, 3);

// Stars.
assert.equal(accuracyStars(95), 3);
assert.equal(accuracyStars(80), 2);
assert.equal(accuracyStars(55), 1);
assert.equal(accuracyStars(10), 0);

// Result model: full words, tempo change, weak spots.
const result = attemptResultModel({
  summary: { accuracy: 92, hits: 23, misses: 2, extras: 1, nextTempoPercent: 80 },
  tempoPercent: 75,
  weakSpots: [{ firstBar: 2, lastBar: 3, misses: 2 }],
});
assert.equal(result.stars, 2);
assert.equal(result.title, "Повторите без лишних нот");
assert.equal(result.countsText, "Верно 23 · Пропущено 2 · Лишние 1");
assert.equal(result.tempoChange?.text, "Темп повышен до 80 %");
assert.equal(result.weakText, "Слабые места: такты 3–4");
assert.equal(result.nextAction, "repeat");

const partial = attemptResultModel({
  summary: { accuracy: 40, hits: 2, misses: 3, extras: 0, nextTempoPercent: 60 },
  tempoPercent: 70,
  partial: true,
});
assert.equal(partial.title, "Попытка остановлена");
assert.equal(partial.tempoChange, null, "a stopped attempt never changes the tempo");
assert.equal(partial.nextAction, "slower");

const lowered = attemptResultModel({
  summary: { accuracy: 70, hits: 7, misses: 3, extras: 0, nextTempoPercent: 65 },
  tempoPercent: 70,
});
assert.equal(lowered.tempoChange?.text, "Темп снижен до 65 %");
assert.equal(lowered.nextAction, "repeat");
assert.equal(lowered.weakText, null);

// Weak spots merge neighbouring bars and keep the worst.
const spots = weakSpotsFromMisses(
  [{ startBeat: 0 }, { startBeat: 4.5 }, { startBeat: 5 }, { startBeat: 9 }, { startBeat: 20 }],
  (beat) => Math.floor(beat / 4),
);
assert.deepEqual(spots, [
  { firstBar: 0, lastBar: 2, misses: 4 },
  { firstBar: 5, lastBar: 5, misses: 1 },
]);

// Wait-mode prompt.
assert.equal(chordPrompt([64, 60, 64], (p) => (p === 60 ? "C4" : "E4")), "C4 + E4");

// Hand chips: never both off.
assert.equal(toggleHand("both", "left"), "right");
assert.equal(toggleHand("right", "left"), "both");
assert.equal(toggleHand("right", "right"), "left");
assert.equal(toggleHand("left", "left"), "right");
assert.equal(toggleHand("left", "right"), "both");

// Tempo snapping.
assert.equal(snapTempo(73), 75);
assert.equal(snapTempo(12), 40);
assert.equal(snapTempo(200), 120);
assert.equal(snapTempo(Number.NaN), 100);

console.log("UX format tests passed.");
