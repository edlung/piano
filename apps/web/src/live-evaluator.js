// Live evaluation (D3: the evaluator is indexed by time and pitch).
//
// Both judgements used to filter the whole visible note list on every call —
// once per input event, and once per scheduler tick for misses.  Now a note of
// a given pitch is found through a per-list pitch index, and misses advance a
// cursor over the onset-sorted list, so each note is examined once per attempt.
//
// The note list is expected to be sorted by onset (every list in this app is).

/** notes array -> Map<pitch, notes[]>; keyed weakly so lists can be freed. */
const pitchIndexCache = new WeakMap();

function pitchIndexFor(notes) {
  if (!Array.isArray(notes)) {
    return new Map();
  }
  let index = pitchIndexCache.get(notes);
  if (!index) {
    index = new Map();
    for (const note of notes) {
      const list = index.get(note.pitch);
      if (list) {
        list.push(note);
      } else {
        index.set(note.pitch, [note]);
      }
    }
    pitchIndexCache.set(notes, index);
  }
  return index;
}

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
    // Miss cursor over the onset-sorted list it was last used with.
    missCursor: 0,
    missNotes: null,
    missBeat: Number.NEGATIVE_INFINITY,
  };
}

export function judgeNoteOn(session, notes, event) {
  const pitch = Number(event.pitch);
  const beat = Number(event.beat);
  const mode = event.mode ?? "practice";
  // A note given up a moment ago may still have been struck in time: the press
  // reached the page late, and its own beat says so.
  const candidates = pitchIndexFor(notes)
    .get(pitch)
    ?.filter((note) => !session.judgedNoteIds.has(note.id) || session.missedNoteIds.has(note.id)) ?? [];
  const expected = mode === "wait"
    ? candidates.find((note) => note.startBeat <= beat && beat < note.startBeat + Math.max(0.05, note.durationBeats))
    : nearestCandidate(candidates, beat, session.toleranceBeats);

  if (!expected) {
    session.extras += 1;
    return { type: "extra", pitch, beat };
  }

  if (session.missedNoteIds.delete(expected.id)) {
    session.misses -= 1;
  }
  const timingErrorBeats = beat - expected.startBeat;
  session.judgedNoteIds.add(expected.id);
  session.hits += 1;
  session.timingErrors.push(timingErrorBeats);
  session.timingErrorsByNote.set(expected.id, timingErrorBeats);
  return { type: "hit", note: expected, pitch, beat, timingErrorBeats };
}

export function judgeMisses(session, notes, beat) {
  const list = Array.isArray(notes) ? notes : [];
  const missed = [];

  // A new note list or a seek backwards rewinds the cursor to the start: it
  // must never skip a note that has not been decided yet.  Notes already
  // judged are skipped by id below, so the rewind costs one pass, not one per
  // tick, and the outcome is the same as scanning the whole list every time.
  if (session.missNotes !== list || beat < session.missBeat) {
    session.missCursor = 0;
    session.missNotes = list;
  }
  session.missBeat = beat;

  let cursor = session.missCursor ?? 0;
  while (cursor < list.length) {
    const note = list[cursor];
    if (beat - note.startBeat <= session.missAfterBeats) {
      // This note is not late yet, and neither is anything after it.
      break;
    }
    cursor += 1;
    if (session.judgedNoteIds.has(note.id)) {
      continue;
    }
    session.judgedNoteIds.add(note.id);
    session.missedNoteIds.add(note.id);
    session.misses += 1;
    missed.push(note);
  }
  session.missCursor = cursor;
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
