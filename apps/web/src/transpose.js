import { HIGHEST_PITCH, LOWEST_PITCH } from "./pitch-window.js";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTE_TO_PC = {
  C: 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  F: 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
};
const FRIENDLY_KEYS = new Set(["C:major", "G:major", "F:major", "D:major", "A:minor", "E:minor", "D:minor"]);

export function recommendTranspose(key) {
  if (!key?.tonic || !key?.mode) {
    return 0;
  }
  const tonic = NOTE_TO_PC[key.tonic];
  if (tonic === undefined || FRIENDLY_KEYS.has(`${key.tonic}:${key.mode}`)) {
    return 0;
  }

  let best = { semitones: 0, distance: Infinity };
  for (let semitones = -6; semitones <= 6; semitones += 1) {
    const transposed = `${NOTE_NAMES[mod(tonic + semitones, 12)]}:${key.mode}`;
    const distance = Math.abs(semitones);
    if (FRIENDLY_KEYS.has(transposed) && distance < best.distance) {
      best = { semitones, distance };
    }
  }
  return best.semitones;
}

export function transposeArrangement(arrangement, semitones) {
  if (!arrangement || semitones === 0) {
    return arrangement;
  }
  return {
    ...arrangement,
    options: { ...arrangement.options, transposeSemitones: semitones },
    rightHand: arrangement.rightHand.map((note) => transposeNote(note, semitones)),
    leftHand: arrangement.leftHand.map((note) => transposeNote(note, semitones)),
    summary: {
      ...arrangement.summary,
      transposeSemitones: semitones,
    },
  };
}

export function transposeHarmony(harmony, semitones) {
  if (!harmony || semitones === 0) {
    return harmony;
  }
  return {
    key: harmony.key ? { ...harmony.key, tonic: transposeRoot(harmony.key.tonic, semitones) } : harmony.key,
    chords: (harmony.chords ?? []).map((chord) => ({
      ...chord,
      root: transposeRoot(chord.root, semitones),
    })),
  };
}

export function transposeRoot(root, semitones) {
  const pitchClass = NOTE_TO_PC[root];
  if (pitchClass === undefined) {
    return root;
  }
  return NOTE_NAMES[mod(pitchClass + semitones, 12)];
}

/** Only the ends of the keyboard stop a note: a hand may well cross middle C. */
function transposeNote(note, semitones) {
  return {
    ...note,
    pitch: clamp(note.pitch + semitones, LOWEST_PITCH, HIGHEST_PITCH),
  };
}

function mod(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

