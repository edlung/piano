const KEYBOARD_MAP = new Map([
  ["a", 60],
  ["w", 61],
  ["s", 62],
  ["e", 63],
  ["d", 64],
  ["f", 65],
  ["t", 66],
  ["g", 67],
  ["y", 68],
  ["h", 69],
  ["u", 70],
  ["j", 71],
  ["k", 72],
  ["o", 73],
  ["l", 74],
  ["p", 75],
  [";", 76],
]);

/** The letters start on middle C and may move three octaves either way. */
export const MAX_OCTAVE_SHIFT = 3;

/**
 * @param {string} key the letter of the physical key
 * @param {number} [octave] how far Z / X moved the letters, in octaves
 */
export function keyboardKeyToPitch(key, octave = 0) {
  const pitch = KEYBOARD_MAP.get(key.toLowerCase());
  return pitch === undefined ? null : pitch + octave * 12;
}

/** Z moves the letters an octave down, X up; null for any other key. */
export function octaveShiftForKey(key, octave) {
  const step = { z: -1, x: 1 }[key.toLowerCase()];
  if (!step) {
    return null;
  }
  return Math.max(-MAX_OCTAVE_SHIFT, Math.min(MAX_OCTAVE_SHIFT, octave + step));
}

export function keyboardLegend(octave = 0) {
  return [...KEYBOARD_MAP.entries()].map(([key, pitch]) => ({ key, pitch: pitch + octave * 12 }));
}

