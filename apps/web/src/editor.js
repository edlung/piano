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
  const minPitch = note.hand === "left" ? 24 : 36;
  const maxPitch = note.hand === "left" ? 72 : 96;
  return updateArrangementNote(arrangement, noteId, {
    pitch: clamp(note.pitch + semitones, minPitch, maxPitch),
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

export function cloneArrangement(arrangement) {
  return structuredClone(arrangement);
}

function updateNoteList(notes, noteId, patch) {
  return notes
    .map((note) => (note.id === noteId ? { ...note, ...patch } : note))
    .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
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

