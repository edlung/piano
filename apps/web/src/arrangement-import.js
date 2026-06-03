export function parseArrangementFile(text) {
  const payload = JSON.parse(text);
  if (!payload?.arrangement || !payload?.song) {
    throw new Error("JSON не похож на exported arrangement.");
  }

  const arrangement = normalizeArrangement(payload.arrangement);
  const song = normalizeSong(payload.song, arrangement);
  const harmony = {
    key: payload.song.key ?? null,
    chords: normalizeChords(payload.song.chords ?? []),
  };

  return { version: payload.version ?? 1, song, arrangement, harmony, review: payload.review ?? null };
}

function normalizeSong(song, arrangement) {
  const notes = [...arrangement.rightHand, ...arrangement.leftHand];
  return {
    title: song.title ?? "Imported arrangement",
    sourceType: song.sourceType ?? "arrangement",
    format: song.format ?? "arrangement-json",
    ticksPerBeat: song.ticksPerBeat ?? 480,
    timeSignature: song.timeSignature ?? { numerator: 4, denominator: 4 },
    tempoEvents: song.tempoEvents?.length ? song.tempoEvents : [{ beat: 0, bpm: 120 }],
    tracks: [
      { id: "right-hand", name: "Right Hand", role: "melody", notes: arrangement.rightHand },
      { id: "left-hand", name: "Left Hand", role: "bass", notes: arrangement.leftHand },
    ],
    notes,
    durationBeats: song.durationBeats ?? Math.max(0, ...notes.map((note) => note.startBeat + note.durationBeats)),
  };
}

function normalizeArrangement(arrangement) {
  return {
    ...arrangement,
    level: arrangement.level ?? "beginner",
    options: arrangement.options ?? {},
    rightHand: normalizeNotes(arrangement.rightHand ?? [], "right"),
    leftHand: normalizeNotes(arrangement.leftHand ?? [], "left"),
    practiceChunks: arrangement.practiceChunks ?? [],
    summary: arrangement.summary ?? {},
  };
}

function normalizeNotes(notes, hand) {
  return notes.map((note, index) => ({
    id: note.id ?? `${hand}-${index + 1}`,
    pitch: note.pitch,
    startBeat: note.startBeat ?? 0,
    durationBeats: note.durationBeats ?? 0.25,
    velocity: note.velocity ?? 70,
    confidence: note.confidence,
    hand,
    source: note.source ?? "manual",
  })).filter((note) => Number.isFinite(note.pitch));
}

function normalizeChords(chords) {
  return chords
    .map((chord) => ({
      root: chord.root ?? "N",
      quality: chord.quality ?? "unknown",
      startBeat: chord.startBeat ?? 0,
      durationBeats: chord.durationBeats ?? 4,
      confidence: chord.confidence,
      source: chord.source,
    }))
    .filter((chord) => Number.isFinite(chord.startBeat) && Number.isFinite(chord.durationBeats));
}
