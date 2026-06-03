export function expectedNotesAtBeat(notes, beat, tolerance = 0.001) {
  return notes.filter((note) => Math.abs(note.startBeat - beat) <= tolerance);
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

