/**
 * Built-in example pieces for the start screen (UX pass, 2026-12).
 *
 * A first visit used to land on an empty roll with nothing to play unless the
 * user already had a MIDI file.  These are short public-domain pieces written
 * out note by note and turned into MIDI with the app's own writer, so they go
 * through exactly the same load path as a user's file.
 *
 * @module examples
 */

import { nocturne } from "./motion/nocturne.js";
import { writeArrangementMidi } from "./midi-writer.js";

const NOTE_OFFSETS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/**
 * "C4" → 60, "D#5" → 75, "Bb3" → 58.
 * @param {string} name
 */
export function noteNameToPitch(name) {
  const match = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!match) {
    throw new Error(`examples: bad note name ${name}`);
  }
  const [, letter, accidental, octave] = match;
  const shift = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  return 12 * (Number(octave) + 1) + NOTE_OFFSETS[letter] + shift;
}

/**
 * A line of [note, beats] pairs ("r" is a rest; "C4+E4" is a chord) laid out
 * one after another from `startBeat`.
 *
 * @param {string} prefix id prefix
 * @param {Array<[string, number]>} line
 * @param {number} [startBeat]
 */
function voice(prefix, line, startBeat = 0) {
  const notes = [];
  let beat = startBeat;
  for (const [name, beats] of line) {
    if (name !== "r") {
      for (const part of name.split("+")) {
        notes.push({
          id: `${prefix}-${notes.length + 1}`,
          pitch: noteNameToPitch(part),
          startBeat: beat,
          durationBeats: beats,
          velocity: 78,
          source: "example",
        });
      }
    }
    beat += beats;
  }
  return notes;
}

/** @param {...Array<[string, number]>} lines */
/** @returns {[string, number][]} */
const join = (...lines) => lines.flat();

// --- Гамма до мажор ----------------------------------------------------
const scaleRight = join(
  [["C4", 1], ["D4", 1], ["E4", 1], ["F4", 1], ["G4", 1], ["A4", 1], ["B4", 1], ["C5", 1]],
  [["C5", 1], ["B4", 1], ["A4", 1], ["G4", 1], ["F4", 1], ["E4", 1], ["D4", 1], ["C4", 1]],
);
const scaleLeft = [["C3", 4], ["G2", 4], ["G2", 4], ["C3", 4]];

// --- Ах, скажу я вам, мама (французская народная) ----------------------
const twinklePhraseA = [["C4", 1], ["C4", 1], ["G4", 1], ["G4", 1], ["A4", 1], ["A4", 1], ["G4", 2],
  ["F4", 1], ["F4", 1], ["E4", 1], ["E4", 1], ["D4", 1], ["D4", 1], ["C4", 2]];
const twinklePhraseB = [["G4", 1], ["G4", 1], ["F4", 1], ["F4", 1], ["E4", 1], ["E4", 1], ["D4", 2]];
const twinkleRight = join(twinklePhraseA, twinklePhraseB, twinklePhraseB, twinklePhraseA);
const twinkleLeftA = [["C3", 4], ["F2", 2], ["C3", 2], ["F2", 2], ["C3", 2], ["G2", 2], ["C3", 2]];
const twinkleLeftB = [["C3", 2], ["F2", 2], ["C3", 2], ["G2", 2]];
const twinkleLeft = join(twinkleLeftA, twinkleLeftB, twinkleLeftB, twinkleLeftA);

// --- Братец Яков (французская народная) ---------------------------------
const jacquesRight = join(
  [["C4", 1], ["D4", 1], ["E4", 1], ["C4", 1]],
  [["C4", 1], ["D4", 1], ["E4", 1], ["C4", 1]],
  [["E4", 1], ["F4", 1], ["G4", 2]],
  [["E4", 1], ["F4", 1], ["G4", 2]],
  [["G4", 0.5], ["A4", 0.5], ["G4", 0.5], ["F4", 0.5], ["E4", 1], ["C4", 1]],
  [["G4", 0.5], ["A4", 0.5], ["G4", 0.5], ["F4", 0.5], ["E4", 1], ["C4", 1]],
  [["C4", 1], ["G3", 1], ["C4", 2]],
  [["C4", 1], ["G3", 1], ["C4", 2]],
);
const jacquesLeft = [["C3", 4], ["C3", 4], ["C3", 4], ["C3", 4], ["C3", 4], ["C3", 4], ["C3", 2], ["G2", 2], ["C3", 2], ["G2", 2]];

// --- Ода к радости (Л. ван Бетховен) -----------------------------------
const odeLineA = [["E4", 1], ["E4", 1], ["F4", 1], ["G4", 1], ["G4", 1], ["F4", 1], ["E4", 1], ["D4", 1],
  ["C4", 1], ["C4", 1], ["D4", 1], ["E4", 1]];
const odeRight = join(
  odeLineA, [["E4", 1.5], ["D4", 0.5], ["D4", 2]],
  odeLineA, [["D4", 1.5], ["C4", 0.5], ["C4", 2]],
);
const odeLeft = join(
  [["C3", 4], ["G2", 4], ["C3", 4], ["G2", 4]],
  [["C3", 4], ["G2", 4], ["C3", 4], ["G2", 2], ["C3", 2]],
);

// --- К Элизе, начало (Л. ван Бетховен), 3/8 ---------------------------
// A sixteenth is a quarter of a beat; the piece starts on its two-note upbeat.
const s = 0.25;
const eliseTurn = [["E5", s], ["D#5", s], ["E5", s], ["B4", s], ["D5", s], ["C5", s]];
const eliseRight = join(
  [["r", 1], ["E5", s], ["D#5", s]],
  eliseTurn,
  [["A4", 0.5], ["r", s], ["C4", s], ["E4", s], ["A4", s]],
  [["B4", 0.5], ["r", s], ["E4", s], ["G#4", s], ["B4", s]],
  [["C5", 0.5], ["r", s], ["E4", s], ["E5", s], ["D#5", s]],
  eliseTurn,
  [["A4", 0.5], ["r", s], ["C4", s], ["E4", s], ["A4", s]],
  [["B4", 0.5], ["r", s], ["E4", s], ["C5", s], ["B4", s]],
  [["A4", 1.5]],
);
const eliseLeftA = [["A2", s], ["E3", s], ["A3", s], ["r", 0.75]];
const eliseLeftE = [["E2", s], ["E3", s], ["G#3", s], ["r", 0.75]];
const eliseLeft = join(
  [["r", 1.5]],
  [["r", 1.5]],
  eliseLeftA, eliseLeftE, eliseLeftA,
  [["r", 1.5]],
  eliseLeftA, eliseLeftE,
  [["A2", s], ["E3", s], ["A3", 1]],
);

/**
 * @typedef {object} ExamplePiece
 * @property {string} id
 * @property {string} title
 * @property {string} author
 * @property {1|2|3} level
 * @property {string} hint
 * @property {() => Uint8Array} createMidi
 */

function piece(id, title, author, level, hint, { bpm, meter = [4, 4], right, left }) {
  return {
    id,
    title,
    author,
    level,
    hint,
    createMidi: () => writeArrangementMidi(
      {
        title,
        ticksPerBeat: 480,
        timeSignature: { numerator: meter[0], denominator: meter[1] },
        tempoEvents: [{ beat: 0, bpm }],
      },
      { rightHand: voice("rh", right), leftHand: voice("lh", left) },
    ),
  };
}

/** @type {ExamplePiece[]} */
export const EXAMPLES = [
  piece("scale-c", "Гамма до мажор", "Упражнение", 1, "Вверх и вниз правой рукой, бас — целыми нотами.", {
    bpm: 80, right: scaleRight, left: scaleLeft,
  }),
  nocturne,
  piece("twinkle", "Ах, скажу я вам, мама", "Французская народная", 1, "Мелодия на пяти нотах и простой бас.", {
    bpm: 90, right: twinkleRight, left: twinkleLeft,
  }),
  piece("jacques", "Братец Яков", "Французская народная", 1, "Восьмые в середине — хорошая тренировка ритма.", {
    bpm: 96, right: jacquesRight, left: jacquesLeft,
  }),
  piece("ode", "Ода к радости", "Л. ван Бетховен", 2, "Знакомая мелодия, левая рука держит гармонию.", {
    bpm: 92, right: odeRight, left: odeLeft,
  }),
  piece("elise", "К Элизе (начало)", "Л. ван Бетховен", 3, "Шестнадцатые и перекличка рук. Начните с 50 % темпа.", {
    bpm: 72, meter: [3, 8], right: eliseRight, left: eliseLeft,
  }),
];

/** @param {string} id */
export function findExample(id) {
  return EXAMPLES.find((example) => example.id === id) ?? null;
}
