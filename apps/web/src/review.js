export function lowConfidenceNotes(arrangement, threshold = 0.6) {
  if (!arrangement) {
    return [];
  }
  return [...arrangement.rightHand, ...arrangement.leftHand]
    .filter((note) => typeof note.confidence === "number" && note.confidence < threshold)
    .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

export function lowConfidenceChords(harmony, threshold = 0.6) {
  return (harmony?.chords ?? [])
    .filter((chord) => typeof chord.confidence === "number" && chord.confidence < threshold)
    .sort((a, b) => a.startBeat - b.startBeat);
}

export function averageConfidence(events) {
  const values = events
    .map((event) => event.confidence)
    .filter((confidence) => typeof confidence === "number");
  if (values.length === 0) {
    return null;
  }
  return values.reduce((sum, confidence) => sum + confidence, 0) / values.length;
}

export function arrangementConfidence(arrangement) {
  if (!arrangement) {
    return null;
  }
  return averageConfidence([...arrangement.rightHand, ...arrangement.leftHand]);
}

export function harmonyConfidence(harmony) {
  return averageConfidence(harmony?.chords ?? []);
}

/**
 * Whether the document has anything confidence-bearing at all (D7: review
 * is a separate, optional scenario, not a permanent fixture of every
 * session).  A faithfully-imported MIDI song never carries a confidence
 * value — every note stays `null`, the transcription-specific concept this
 * panel exists for — so there is nothing here to ever accept or doubt, as
 * opposed to a transcribed/reviewed document where every value is numeric
 * (accepting a note sets confidence to 1, it never goes back to null).
 */
export function hasReviewableContent(arrangement, harmony) {
  const notes = arrangement ? [...arrangement.rightHand, ...arrangement.leftHand] : [];
  const chords = harmony?.chords ?? [];
  return (
    notes.some((note) => typeof note.confidence === "number") ||
    chords.some((chord) => typeof chord.confidence === "number")
  );
}

export function reviewStatus(arrangement, harmony) {
  const notes = lowConfidenceNotes(arrangement);
  const chords = lowConfidenceChords(harmony);
  if (!arrangement) {
    return { state: "empty", message: "Нет аранжировки" };
  }
  if (notes.length === 0 && chords.length === 0) {
    return { state: "complete", message: "Проверка завершена" };
  }
  return {
    state: "needs_review",
    message: `${notes.length} нот · ${chords.length} аккордов — требуется проверка`,
  };
}

export function nextLowConfidenceNote(arrangement, selectedNoteId, threshold = 0.6) {
  const notes = lowConfidenceNotes(arrangement, threshold);
  if (notes.length === 0) {
    return null;
  }
  if (!selectedNoteId) {
    return notes[0];
  }
  const index = notes.findIndex((note) => note.id === selectedNoteId);
  return notes[index + 1] ?? notes[0];
}

export function nextLowConfidenceChord(harmony, selectedChordKey, threshold = 0.6) {
  const chords = lowConfidenceChords(harmony, threshold);
  if (chords.length === 0) {
    return null;
  }
  if (!selectedChordKey) {
    return chords[0];
  }
  const index = chords.findIndex((chord) => chordKey(chord) === selectedChordKey);
  return chords[index + 1] ?? chords[0];
}

export function chordKey(chord) {
  if (!chord) {
    return null;
  }
  return `${chord.root}:${chord.quality}:${chord.startBeat}:${chord.durationBeats}`;
}

export function confidenceLabel(confidence) {
  if (typeof confidence !== "number") {
    return "n/a";
  }
  return `${Math.round(confidence * 100)}%`;
}

export function confidenceClass(confidence) {
  if (typeof confidence !== "number") {
    return "unknown";
  }
  if (confidence < 0.45) {
    return "low";
  }
  if (confidence < 0.7) {
    return "medium";
  }
  return "high";
}
