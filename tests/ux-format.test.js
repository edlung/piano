import assert from "node:assert/strict";
import {
  isLearned,
  accuracyStars,
  fileTitle,
  formatFileSize,
  readableTitle,
  attemptResultModel,
  barRangeLabel,
  chordPrompt,
  difficultyLabel,
  levelLabel,
  octaveSpan,
  formatApproxDuration,
  formatClock,
  keyLabel,
  silentAttemptModel,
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
assert.equal(songSummaryLine({ seconds: 24, bars: 4, label: levelLabel(2) }), "0:24 · 4 такта · средняя");
assert.deepEqual([1, 2, 3].map((level) => levelLabel(level).stars), [1, 2, 3]);
assert.equal(octaveSpan(61), "5 октав");
assert.equal(octaveSpan(50), "4 октавы");
assert.equal(octaveSpan(12), "1 октава");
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

// A silent attempt says what to press on this very device.
const silentMouse = silentAttemptModel({ letters: true });
assert.match(silentMouse.help, /буквы подписаны/);
assert.match(silentMouse.help, /не записана/);
assert.equal(silentMouse.offerMidi, true);
assert.match(silentAttemptModel({ touch: true, letters: true }).help, /клавиши на экране/);
const silentMidi = silentAttemptModel({ midi: true });
assert.match(silentMidi.help, /Проверьте, что она включена/);
assert.equal(silentMidi.offerMidi, false, "no point offering what is already connected");
assert.equal(silentMidi.microphoneLabel, null);
assert.equal(silentMidi.leading, "retry");
// Whoever has no cable is offered the microphone, a phone before anything else.
assert.equal(silentMouse.microphoneLabel, "Обычное пианино");
assert.equal(silentMouse.leading, "midi");
assert.equal(silentAttemptModel({ touch: true }).leading, "microphone");
const silentPiano = silentAttemptModel({ microphone: true, touch: true });
assert.match(silentPiano.help, /поближе к инструменту/);
assert.equal(silentPiano.offerMidi, false);
assert.equal(silentPiano.microphoneLabel, "Проверить микрофон");
assert.equal(silentPiano.leading, "microphone");

// Keys are named in words, with the chord sign next to them.
assert.equal(keyLabel({ tonic: "C", mode: "major" }), "до мажор · C");
assert.equal(keyLabel({ tonic: "A", mode: "minor" }), "ля минор · Am");
assert.equal(keyLabel(null), "—");

// File names read like titles; a real title is left alone.
assert.equal(readableTitle("o-holy-night"), "O holy night");
assert.equal(readableTitle("fur_elise__v2"), "Fur elise v2");
assert.equal(readableTitle("Chopin - Nocturne in E-flat major"), "Chopin - Nocturne in E-flat major");
assert.equal(readableTitle("К Элизе (начало)"), "К Элизе (начало)");
assert.equal(readableTitle("Generated MIDI"), "Ноты из записи");
assert.equal(fileTitle("Песня (live) 2024.mp3"), "Песня (live) 2024");
assert.equal(fileTitle("Op. 9 No. 2"), "Op. 9 No. 2");
assert.equal(formatFileSize(300), "1 КБ");
assert.equal(formatFileSize(4.2 * 1024 * 1024), "4,2 МБ");
assert.equal(readableTitle("---"), "---");
assert.equal(readableTitle(null), "");

// Learned: the whole piece, clean (that is what a best tempo means), as written.
const two = [{ id: "chunk-1" }, { id: "chunk-2" }];
assert.equal(isLearned({ chunks: { __full__: { bestTempoPercent: 100 } } }, two), true);
assert.equal(isLearned({ chunks: { __full__: { bestTempoPercent: 95 } } }, two), false);
assert.equal(isLearned({ chunks: { "chunk-1": { bestTempoPercent: 110 }, "chunk-2": { bestTempoPercent: 110 } } }, two), false);
assert.equal(isLearned({ chunks: { "chunk-1": { bestTempoPercent: 100 } } }, two.slice(0, 1)), true, "one fragment is the piece");
assert.equal(isLearned(null, []), false);

console.log("UX format tests passed.");
