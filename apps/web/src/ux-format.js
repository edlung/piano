/**
 * Words and numbers the interface shows (UX pass, 2026-12).
 *
 * One place for the user-facing wording of counts, time, bars and practice
 * fragments, so the header, the timeline, the fragment list and the result
 * card say the same thing the same way: Russian plurals, "м:сс" instead of
 * fractional beats, bars instead of beats, "Фрагмент 2 · такты 9–16"
 * instead of "2: 32-64".
 *
 * Pure functions only — no DOM — so every rule is unit-tested.
 *
 * @module ux-format
 */

/**
 * Russian plural form for a count: 1 такт, 2 такта, 5 тактов, 21 такт.
 * @param {number} count
 * @param {[string, string, string]} forms one / few / many
 * @returns {string} the form alone, without the number
 */
export function pluralForm(count, [one, few, many]) {
  const n = Math.abs(Math.trunc(Number(count) || 0));
  const lastTwo = n % 100;
  const last = n % 10;
  if (lastTwo >= 11 && lastTwo <= 14) {
    return many;
  }
  if (last === 1) {
    return one;
  }
  if (last >= 2 && last <= 4) {
    return few;
  }
  return many;
}

/**
 * "3 дорожки", "1 такт", "12 нот".
 * @param {number} count
 * @param {[string, string, string]} forms
 */
export function plural(count, forms) {
  return `${count} ${pluralForm(count, forms)}`;
}

export const WORDS = {
  bar: /** @type {[string, string, string]} */ (["такт", "такта", "тактов"]),
  piece: /** @type {[string, string, string]} */ (["пьеса", "пьесы", "пьес"]),
  track: /** @type {[string, string, string]} */ (["дорожка", "дорожки", "дорожек"]),
  note: /** @type {[string, string, string]} */ (["нота", "ноты", "нот"]),
  fragment: /** @type {[string, string, string]} */ (["фрагмент", "фрагмента", "фрагментов"]),
  attempt: /** @type {[string, string, string]} */ (["попытка", "попытки", "попыток"]),
  day: /** @type {[string, string, string]} */ (["день", "дня", "дней"]),
  minute: /** @type {[string, string, string]} */ (["минута", "минуты", "минут"]),
  second: /** @type {[string, string, string]} */ (["секунда", "секунды", "секунд"]),
  octave: /** @type {[string, string, string]} */ (["октава", "октавы", "октав"]),
};

/**
 * "0:07", "3:45", "1:02:03".  Negative and non-finite values read as 0:00.
 * @param {number} seconds
 */
export function formatClock(seconds) {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const ss = String(secs).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

/**
 * A rough, human duration: "около 40 секунд", "около 3 минут".
 * @param {number} seconds
 */
export function formatApproxDuration(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  // "около" takes the genitive: около 1 минуты, около 3 минут, около 21 минуты.
  const genitive = (n, singular, pluralForm) => (n % 10 === 1 && n % 100 !== 11 ? singular : pluralForm);
  if (value < 60) {
    const rounded = Math.max(10, Math.round(value / 10) * 10);
    return `около ${rounded} ${genitive(rounded, "секунды", "секунд")}`;
  }
  const minutes = Math.max(1, Math.round(value / 60));
  return `около ${minutes} ${genitive(minutes, "минуты", "минут")}`;
}

/**
 * "такт 3", "такты 1–4" for zero-based bar indexes (inclusive).
 * @param {number} firstBar zero-based
 * @param {number} lastBar zero-based, inclusive
 */
export function barRangeLabel(firstBar, lastBar) {
  const first = Math.max(0, Math.trunc(firstBar)) + 1;
  const last = Math.max(first, Math.trunc(lastBar) + 1);
  return first === last ? `такт ${first}` : `такты ${first}–${last}`;
}

/**
 * The name a practice fragment is shown under.
 * @param {number} index zero-based fragment index
 * @param {number} firstBar zero-based
 * @param {number} lastBar zero-based, inclusive
 */
export function fragmentName(index, firstBar, lastBar) {
  return `Фрагмент ${index + 1} · ${barRangeLabel(firstBar, lastBar)}`;
}

/**
 * The fragment option text with its progress: "✓ Фрагмент 1 · такты 1–8",
 * "Фрагмент 2 · такты 9–16 · 82 %".
 * @param {string} name
 * @param {{attempts?: number, bestAccuracy?: number, mastered?: boolean}|undefined|null} progress
 */
export function fragmentOptionLabel(name, progress) {
  if (progress?.mastered) {
    return `✓ ${name}`;
  }
  if ((progress?.attempts ?? 0) > 0) {
    return `${name} · ${progress?.bestAccuracy ?? 0} %`;
  }
  return name;
}

/**
 * Header line under the song title: "0:24 · 4 такта · ★★☆".
 * @param {{seconds: number, bars: number, difficulty?: number|null,
 *   label?: ReturnType<typeof difficultyLabel>}} info
 */
export function songSummaryLine({ seconds, bars, difficulty = null, label = difficultyLabel(difficulty) }) {
  const parts = [formatClock(seconds), plural(Math.max(0, Math.round(bars)), WORDS.bar)];
  if (label) {
    parts.push(label.text);
  }
  return parts.join(" · ");
}

/**
 * The arrangement's 1–100 difficulty as words and stars.
 * @param {number|null|undefined} score
 * @returns {{stars: number, text: string, description: string}|null}
 */
export function difficultyLabel(score) {
  const value = Number(score);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  if (value < 35) {
    return { stars: 1, text: "лёгкая", description: "Немного нот, спокойный темп, небольшие скачки." };
  }
  if (value < 65) {
    return { stars: 2, text: "средняя", description: "Обе руки, умеренный темп — начните с 60–70 % темпа." };
  }
  return { stars: 3, text: "сложная", description: "Плотная фактура или быстрый темп — учите по фрагментам и медленно." };
}

/** The hand-picked level (1–3) of a built-in piece, in the same words. */
export function levelLabel(level) {
  return difficultyLabel([0, 20, 50, 80][level]);
}

/**
 * How much of the keyboard is on screen: "5 октав", "4 октавы".
 * @param {number} semitones
 */
export function octaveSpan(semitones) {
  return plural(Math.max(1, Math.round(semitones / 12)), WORDS.octave);
}

/**
 * Stars for one attempt's accuracy: 0–3.
 * @param {number} accuracy percent
 */
export function accuracyStars(accuracy) {
  const value = Number(accuracy) || 0;
  if (value >= 90) return 3;
  if (value >= 75) return 2;
  if (value >= 50) return 1;
  return 0;
}

/**
 * Everything the result card shows for one attempt, in words.
 *
 * @param {object} input
 * @param {{accuracy: number, hits: number, misses: number, extras: number,
 *          expected?: number, nextTempoPercent?: number, insight?: {mode?:string}}} input.summary
 * @param {number} input.tempoPercent the tempo the attempt was played at
 * @param {boolean} [input.partial] the attempt was stopped before the end
 * @param {Array<{firstBar: number, lastBar: number, misses: number}>} [input.weakSpots]
 * @returns {{
 *   stars: number, title: string, accuracyText: string, countsText: string,
 *   tempoChange: null | {from: number, to: number, text: string},
 *   weakText: string|null, partial: boolean, nextAction: 'repeat'|'slower'|'next'
 * }}
 */
export function attemptResultModel({ summary, tempoPercent, partial = false, weakSpots = [] }) {
  const accuracy = Math.max(0, Math.min(100, Math.round(Number(summary.accuracy) || 0)));
  const extra = Number(summary.extras) || 0;
  const found = Number(summary.hits) || 0;
  const hasExtras = extra > 0;
  const stars = hasExtras ? Math.min(2, accuracyStars(100 * found / (found + extra + (summary.misses || 0)))) : accuracyStars(accuracy);
  const titles = ["Попробуйте ещё раз — медленнее", "Неплохое начало", "Хорошо!", "Отлично!"];
  const title = partial ? "Попытка остановлена" : hasExtras ? "Повторите без лишних нот" : titles[stars];
  const countsText = [
    `Верно ${summary.hits ?? 0}`,
    `Пропущено ${summary.misses ?? 0}`,
    `Лишние ${summary.extras ?? 0}`,
  ].join(" · ");
  const next = Number(summary.nextTempoPercent);
  const from = Math.round(Number(tempoPercent) || 0);
  let tempoChange = null;
  if (!partial && Number.isFinite(next) && next !== from) {
    tempoChange = {
      from,
      to: next,
      text: next > from ? `Темп повышен до ${next} %` : `Темп снижен до ${next} %`,
    };
  }
  const worst = weakSpots.filter((spot) => spot.misses > 0).slice(0, 2);
  const weakText = worst.length > 0
    ? `Слабые места: ${worst.map((spot) => barRangeLabel(spot.firstBar, spot.lastBar)).join(", ")}`
    : null;
  const nextAction = hasExtras ? "repeat" : accuracy >= 90 ? "next" : accuracy < 65 ? "slower" : "repeat";
  return {
    stars,
    title,
    accuracyText: hasExtras && summary.insight?.mode === "wait" ? `${found} из ${found + (summary.misses || 0)}` : `${accuracy} %`,
    countsText,
    tempoChange,
    weakText,
    partial,
    nextAction,
  };
}

/**
 * What to say when a whole attempt went by without a single key: most often
 * the app simply does not hear the instrument, and "0 %" would blame the player.
 *
 * @param {{midi?: boolean, microphone?: boolean, touch?: boolean, letters?: boolean}} input
 *   what the player can play: a connected MIDI keyboard, a piano the microphone
 *   listens to, a touch screen, and whether the letters are printed on the
 *   on-screen keys
 */
export function silentAttemptModel({ midi = false, microphone = false, touch = false, letters = false } = {}) {
  const help = microphone
    ? "Микрофон включён, но пианино до него не доносится. Положите устройство поближе к инструменту."
    : midi
      ? "Клавиатура подключена, но нот от неё не было. Проверьте, что она включена."
      : touch
        ? "Включите микрофон, чтобы играть на своём пианино, или нажимайте клавиши на экране."
        : letters
          ? "Подключите своё пианино или играйте на компьютерной клавиатуре: буквы подписаны на клавишах."
          : "Подключите своё пианино или играйте буквами A S D F… на компьютерной клавиатуре.";
  return {
    title: "Не слышно ни одной ноты",
    help: `${help} Попытка не записана.`,
    offerMidi: !midi && !microphone,
    /** What the button about the microphone says; null when it is of no use. */
    microphoneLabel: microphone ? "Проверить микрофон" : midi ? null : "Обычное пианино",
    /** A phone lies on the piano; a computer rather has a cable to it. */
    leading: microphone || (touch && !midi) ? "microphone" : midi ? "retry" : "midi",
  };
}

/**
 * Learned is the end of the road: the whole piece, clean, at the written
 * tempo.  A piece of a single fragment is that fragment.
 * @param {{chunks?: Record<string, {bestTempoPercent?: number}>}|null|undefined} progress
 * @param {{id: string}[]} chunks
 */
export function isLearned(progress, chunks) {
  const whole = chunks.length === 1 ? ["__full__", chunks[0].id] : ["__full__"];
  return whole.some((id) => (progress?.chunks?.[id]?.bestTempoPercent ?? 0) >= 100);
}

const MAJOR_KEYS = ["до", "ре-бемоль", "ре", "ми-бемоль", "ми", "фа", "фа-диез", "соль", "ля-бемоль", "ля", "си-бемоль", "си"];
const MINOR_KEYS = ["до", "до-диез", "ре", "ми-бемоль", "ми", "фа", "фа-диез", "соль", "соль-диез", "ля", "си-бемоль", "си"];
const TONICS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/**
 * A key the way it is said in Russian, with the chord sign beginners meet in
 * the chord list: "до мажор · C", "ля минор · Am".
 * @param {{tonic: string, mode: string}|null|undefined} key
 */
export function keyLabel(key) {
  const index = TONICS.indexOf(key?.tonic ?? "");
  if (index < 0) {
    return "—";
  }
  return key.mode === "minor"
    ? `${MINOR_KEYS[index]} минор · ${key.tonic}m`
    : `${MAJOR_KEYS[index]} мажор · ${key.tonic}`;
}

/**
 * A file name the way a person would write it: "o-holy-night" → "O holy
 * night".  For showing only: progress and exports go by the original.
 * @param {string} title
 */
export function readableTitle(title) {
  const name = String(title ?? "").trim();
  // Recordings opened before they had names of their own.
  if (name === "Generated MIDI") return UNNAMED_RECORDING;
  const words = (/\s/.test(name) ? name.replace(/_+/g, " ") : name.replace(/[-_]+/g, " ")).replace(/\s+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : name;
}

export const UNNAMED_RECORDING = "Ноты из записи";

/** "Песня (live).mp3" is called "Песня (live)". */
export function fileTitle(fileName) {
  return String(fileName ?? "").replace(/\.[a-z0-9]{2,4}$/i, "").trim();
}

/** "4,2 МБ", "310 КБ". */
export function formatFileSize(bytes) {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return kb < 1000 ? `${kb} КБ` : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} МБ`;
}

/**
 * Group missed notes into bars and return the bars with the most misses,
 * merged into runs of neighbouring bars.
 *
 * @param {Array<{startBeat: number}>} missedNotes
 * @param {(beat: number) => number} barIndexAtBeat zero-based
 * @param {number} [limit]
 * @returns {Array<{firstBar: number, lastBar: number, misses: number}>}
 */
export function weakSpotsFromMisses(missedNotes, barIndexAtBeat, limit = 2) {
  const perBar = new Map();
  for (const note of missedNotes) {
    const bar = barIndexAtBeat(note.startBeat);
    perBar.set(bar, (perBar.get(bar) ?? 0) + 1);
  }
  const bars = [...perBar.keys()].sort((a, b) => a - b);
  /** @type {Array<{firstBar: number, lastBar: number, misses: number}>} */
  const runs = [];
  for (const bar of bars) {
    const last = runs.at(-1);
    if (last && bar === last.lastBar + 1) {
      last.lastBar = bar;
      last.misses += perBar.get(bar);
    } else {
      runs.push({ firstBar: bar, lastBar: bar, misses: perBar.get(bar) });
    }
  }
  return runs.sort((a, b) => b.misses - a.misses || a.firstBar - b.firstBar).slice(0, limit);
}

/**
 * Note names a beginner reads in the wait-mode prompt: "C4 + E4".
 * @param {number[]} pitches
 * @param {(pitch: number) => string} pitchName
 */
export function chordPrompt(pitches, pitchName) {
  const unique = [...new Set(pitches)].sort((a, b) => a - b);
  return unique.map(pitchName).join(" + ");
}

/**
 * The hand chips' state mapped to the hand mode the app plays.
 * Both hands can never be off: switching off the last one switches the other on.
 *
 * @param {'both'|'left'|'right'} current
 * @param {'left'|'right'} toggled
 * @returns {'both'|'left'|'right'}
 */
export function toggleHand(current, toggled) {
  const left = current === "both" || current === "left";
  const right = current === "both" || current === "right";
  let nextLeft = toggled === "left" ? !left : left;
  let nextRight = toggled === "right" ? !right : right;
  if (!nextLeft && !nextRight) {
    // Turning off the only hand that was on: play the other one instead.
    nextLeft = toggled === "right";
    nextRight = toggled === "left";
  }
  if (nextLeft && nextRight) return "both";
  return nextLeft ? "left" : "right";
}

/**
 * Clamp and snap a tempo step.
 * @param {number} value
 * @param {number} [min]
 * @param {number} [max]
 * @param {number} [step]
 */
export function snapTempo(value, min = 40, max = 120, step = 5) {
  const number = Number(value);
  const snapped = Math.round((Number.isFinite(number) ? number : 100) / step) * step;
  return Math.max(min, Math.min(max, snapped));
}
