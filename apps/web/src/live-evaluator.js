export function createEvaluationSession(options = {}) {
  return {
    hits: 0,
    misses: 0,
    extras: 0,
    timingErrors: [],
    judgedNoteIds: new Set(),
    missedNoteIds: new Set(),
    timingErrorsByNote: new Map(),
    toleranceBeats: options.toleranceBeats ?? 0.45,
    missAfterBeats: options.missAfterBeats ?? options.toleranceBeats ?? 0.45,
  };
}

export function judgeNoteOn(session, notes, event) {
  const pitch = Number(event.pitch);
  const beat = Number(event.beat);
  const mode = event.mode ?? "practice";
  const candidates = unjudgedNotes(session, notes).filter((note) => note.pitch === pitch);
  const expected = mode === "wait"
    ? candidates.find((note) => note.startBeat <= beat && beat < note.startBeat + Math.max(0.05, note.durationBeats))
    : nearestCandidate(candidates, beat, session.toleranceBeats);

  if (!expected) {
    session.extras += 1;
    return { type: "extra", pitch, beat };
  }

  const timingErrorBeats = beat - expected.startBeat;
  session.judgedNoteIds.add(expected.id);
  session.hits += 1;
  session.timingErrors.push(timingErrorBeats);
  session.timingErrorsByNote.set(expected.id, timingErrorBeats);
  return { type: "hit", note: expected, pitch, beat, timingErrorBeats };
}

export function judgeMisses(session, notes, beat) {
  const missed = [];
  for (const note of unjudgedNotes(session, notes)) {
    if (beat - note.startBeat > session.missAfterBeats) {
      session.judgedNoteIds.add(note.id);
      session.missedNoteIds.add(note.id);
      session.misses += 1;
      missed.push(note);
    }
  }
  return missed;
}

export function evaluationStats(session) {
  return {
    hits: session.hits,
    misses: session.misses,
    extras: session.extras,
    averageTimingErrorBeats: average(session.timingErrors),
    missedNoteIds: [...session.missedNoteIds],
    timingErrorsByNote: new Map(session.timingErrorsByNote),
  };
}

function unjudgedNotes(session, notes) {
  return notes.filter((note) => !session.judgedNoteIds.has(note.id));
}

function nearestCandidate(notes, beat, toleranceBeats) {
  let best = null;
  let bestDistance = Infinity;
  for (const note of notes) {
    const distance = Math.abs(note.startBeat - beat);
    if (distance <= toleranceBeats && distance < bestDistance) {
      best = note;
      bestDistance = distance;
    }
  }
  return best;
}

function average(values) {
  if (values.length === 0) {
    return 0;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
