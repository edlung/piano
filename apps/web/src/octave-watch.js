/**
 * A hand an octave away from its place.
 *
 * On a real keyboard it is an easy slip to sit an octave too high or too low:
 * the tune comes out right and every note is counted as wrong.  This module
 * looks at the last few keys and says when they fit the music an octave (or
 * two) away.  One such key means nothing, a run of them does.
 *
 * @module octave-watch
 */

/** How many of the last keys are looked at, and how many must be off alike. */
const WINDOW = 5;
const ENOUGH = 3;

/** Right keys among them: with more than this the hand is in its place. */
const HITS_ALLOWED = 1;

const SHIFTS = [12, -12, 24, -24];

/**
 * @typedef {object} OctaveSlip
 * @property {number} octaves how far the hand is from its place; above 0 — too high
 * @property {"left"|"right"|null} hand null when both are off, or it is not known
 */

export function createOctaveWatch() {
  /** The attempt being watched; another one starts from nothing. */
  let attempt = null;
  let said = false;
  /** @type {{hit: boolean, slips: Map<number, string|undefined>}[]} */
  let keys = [];

  return {
    /**
     * @param {object} current identity of the attempt
     * @param {{pitch: number, hit: boolean, due: {pitch: number, hand?: string}[]}} key
     *   `due`: the notes that were waiting to be played when it went down
     * @returns {OctaveSlip|null} what to tell the player, once in an attempt
     */
    press(current, { pitch, hit, due }) {
      if (current !== attempt) {
        attempt = current;
        said = false;
        keys = [];
      }
      if (said) return null;
      const slips = new Map();
      if (!hit) {
        for (const shift of SHIFTS) {
          const meant = due.find((note) => note.pitch + shift === pitch);
          if (meant) slips.set(shift, meant.hand);
        }
      }
      keys = [...keys, { hit, slips }].slice(-WINDOW);
      if (!slips.size || keys.filter((key) => key.hit).length > HITS_ALLOWED) return null;
      const shift = SHIFTS.find((step) => slips.has(step)
        && keys.filter((key) => key.slips.has(step)).length >= ENOUGH);
      if (shift === undefined) return null;
      said = true;
      const hands = new Set(keys.filter((key) => key.slips.has(shift)).map((key) => key.slips.get(shift)));
      const [hand] = hands;
      return {
        octaves: shift / 12,
        hand: hands.size === 1 && (hand === "left" || hand === "right") ? hand : null,
      };
    },
  };
}

/** @param {OctaveSlip} slip */
export function octaveText({ octaves, hand }) {
  const which = hand === "left" ? "левая рука стоит" : hand === "right" ? "правая рука стоит" : "руки стоят";
  const far = Math.abs(octaves) === 2 ? "на две октавы" : "на октаву";
  const [where, back] = octaves > 0 ? ["выше", "левее"] : ["ниже", "правее"];
  return `Похоже, ${which} ${far} ${where}. Играйте ${back}: подсвеченные клавиши покажут место.`;
}
