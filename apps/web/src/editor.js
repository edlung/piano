import { HIGHEST_PITCH, LOWEST_PITCH } from "./pitch-window.js";

export function findArrangementNote(arrangement, noteId) {
  return allNotes(arrangement).find((note) => note.id === noteId) ?? null;
}

export function updateArrangementNote(arrangement, noteId, patch) {
  return {
    ...arrangement,
    rightHand: updateNoteList(arrangement.rightHand, noteId, patch),
    leftHand: updateNoteList(arrangement.leftHand, noteId, patch),
  };
}

export function deleteArrangementNote(arrangement, noteId) {
  return {
    ...arrangement,
    rightHand: arrangement.rightHand.filter((note) => note.id !== noteId),
    leftHand: arrangement.leftHand.filter((note) => note.id !== noteId),
  };
}

export function transposeArrangementNote(arrangement, noteId, semitones) {
  const note = findArrangementNote(arrangement, noteId);
  if (!note) {
    return arrangement;
  }
  return updateArrangementNote(arrangement, noteId, {
    pitch: clamp(note.pitch + semitones, LOWEST_PITCH, HIGHEST_PITCH),
    source: "manual",
  });
}

export function moveArrangementNote(arrangement, noteId, beatDelta) {
  const note = findArrangementNote(arrangement, noteId);
  if (!note) {
    return arrangement;
  }
  return updateArrangementNote(arrangement, noteId, {
    startBeat: Math.max(0, roundBeat(note.startBeat + beatDelta)),
    source: "manual",
  });
}

export function resizeArrangementNote(arrangement, noteId, beatDelta) {
  const note = findArrangementNote(arrangement, noteId);
  if (!note) {
    return arrangement;
  }
  return updateArrangementNote(arrangement, noteId, {
    durationBeats: Math.max(0.125, roundBeat(note.durationBeats + beatDelta)),
    source: "manual",
  });
}

/**
 * Give a note to the other hand: recognition splits the hands by pitch, and
 * crossed or widely spread hands are beyond it.
 */
export function switchArrangementNoteHand(arrangement, noteId) {
  const note = findArrangementNote(arrangement, noteId);
  if (!note) {
    return arrangement;
  }
  const hand = note.hand === "left" ? "right" : "left";
  return insertNote(deleteArrangementNote(arrangement, noteId), { ...note, hand, source: "manual" });
}

/**
 * Add a note the recording had and recognition did not hear.
 * @param {object} arrangement
 * @param {{id: string, pitch: number, startBeat: number, durationBeats: number, hand: "left"|"right", velocity?: number}} note
 */
export function addArrangementNote(arrangement, note) {
  return insertNote(arrangement, {
    velocity: 76,
    ...note,
    pitch: clamp(Math.round(note.pitch), LOWEST_PITCH, HIGHEST_PITCH),
    startBeat: Math.max(0, note.startBeat),
    durationBeats: Math.max(0.125, note.durationBeats),
    source: "manual",
  });
}

/**
 * Where a press on the roll puts a new note.  Together with its neighbours if
 * it is close to them (a recording keeps no grid), otherwise on a quarter of a
 * beat; as long, as loud and in the same hand as the notes around it.
 *
 * @param {Array<{pitch: number, startBeat: number, durationBeats: number, velocity?: number, hand: "left"|"right"}>} notes
 * @param {{pitch: number, beat: number}} at
 */
export function placeNote(notes, { pitch, beat }) {
  const byTime = [...notes].sort((a, b) => Math.abs(a.startBeat - beat) - Math.abs(b.startBeat - beat));
  const together = byTime[0] && Math.abs(byTime[0].startBeat - beat) <= 0.2 ? byTime[0] : null;
  const around = notes.filter((note) => Math.abs(note.startBeat - beat) <= 4);
  const kin = around.sort((a, b) => Math.abs(a.pitch - pitch) - Math.abs(b.pitch - pitch))[0];
  return {
    pitch,
    startBeat: Math.max(0, together ? together.startBeat : Math.round(beat * 4) / 4),
    durationBeats: Math.min(2, (together ?? kin)?.durationBeats ?? 1),
    velocity: kin?.velocity ?? 76,
    hand: kin?.hand ?? (pitch < 60 ? /** @type {const} */ ("left") : /** @type {const} */ ("right")),
  };
}

function insertNote(arrangement, note) {
  const list = note.hand === "left" ? "leftHand" : "rightHand";
  return { ...arrangement, [list]: [...arrangement[list], note].sort(byPlace) };
}

function updateNoteList(notes, noteId, patch) {
  return notes
    .map((note) => (note.id === noteId ? { ...note, ...patch } : note))
    .sort(byPlace);
}

function byPlace(a, b) {
  return a.startBeat - b.startBeat || a.pitch - b.pitch;
}

function allNotes(arrangement) {
  return [...arrangement.rightHand, ...arrangement.leftHand];
}

function roundBeat(value) {
  return Math.round(value * 8) / 8;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function cloneArrangement(arrangement) {
  return structuredClone(arrangement);
}
