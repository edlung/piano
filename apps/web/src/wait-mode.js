export function expectedNotesAtBeat(notes, beat, tolerance = 0.001) {
  return notes.filter((note) => Math.abs(note.startBeat - beat) <= tolerance);
}

/**
 * Shortest gap that counts as a rest to be played out rather than skipped.
 * Measure silence after the last sounding note of the chord.
 */
export const MIN_REST_BEATS = 0.5;

/**
 * The rest between `beat` and the next expected onset, or null when the notes
 * follow each other closely enough to advance the playhead at once (D2).
 *
 * @param {Array<{startBeat: number, durationBeats?: number}>} notes
 * @param {number} beat
 * @param {{minRestBeats?: number, nextBeat?: number|null}} options
 * @returns {{fromBeat: number, toBeat: number, restBeats: number}|null}
 */
export function restBetween(notes, beat, { minRestBeats = MIN_REST_BEATS, nextBeat = null } = {}) {
  const target = nextBeat ?? nextExpectedBeat(notes, beat);
  if (target === null || !Number.isFinite(target)) {
    return null;
  }
  let end = beat;
  for (const note of notes) {
    if (note.startBeat <= beat + 0.001 && Number.isFinite(note.durationBeats)) {
      end = Math.max(end, note.startBeat + note.durationBeats);
    }
  }
  const restBeats = target - end;
  if (!(restBeats >= minRestBeats)) {
    return null;
  }
  return { fromBeat: end, toBeat: target, restBeats };
}

export function nextExpectedBeat(notes, beat) {
  const next = notes
    .map((note) => note.startBeat)
    .filter((startBeat) => startBeat > beat)
    .sort((a, b) => a - b)[0];
  return next ?? null;
}

export function allExpectedAtBeatJudged(notes, judgedIds) {
  return notes.length > 0 && notes.every((note) => judgedIds.has(note.id));
}

