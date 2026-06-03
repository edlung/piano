import {
  arrangementConfidence,
  harmonyConfidence,
  lowConfidenceChords,
  lowConfidenceNotes,
} from "./review.js?v=review-complete-1";

export function createPracticeReport(song, arrangement, progress, harmony) {
  const chunks = arrangement?.practiceChunks ?? [];
  const progressChunks = progress?.chunks ?? {};
  const chunkReports = chunks.map((chunk) => {
    const saved = progressChunks[chunk.id] ?? {};
    return {
      id: chunk.id,
      name: chunk.name,
      startBeat: chunk.startBeat,
      endBeat: chunk.endBeat,
      attempts: saved.attempts ?? 0,
      bestAccuracy: saved.bestAccuracy ?? 0,
      bestTempoPercent: saved.bestTempoPercent ?? 0,
      mastered: Boolean(saved.mastered),
      lastAttempt: saved.lastAttempt ?? null,
      history: saved.history ?? [],
    };
  });

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    song: {
      title: song?.title ?? "Untitled",
      sourceType: song?.sourceType ?? "midi",
      durationBeats: song?.durationBeats ?? 0,
      tempoEvents: song?.tempoEvents ?? [],
      timeSignature: song?.timeSignature ?? null,
    },
    harmony: {
      key: harmony?.key ?? null,
      chords: harmony?.chords ?? [],
    },
    arrangement: {
      level: arrangement?.level ?? null,
      options: arrangement?.options ?? {},
      summary: arrangement?.summary ?? {},
      rightHandNotes: arrangement?.rightHand?.length ?? 0,
      leftHandNotes: arrangement?.leftHand?.length ?? 0,
    },
    review: {
      lowConfidenceNotes: lowConfidenceNotes(arrangement).map(noteReviewItem),
      lowConfidenceChords: lowConfidenceChords(harmony).map(chordReviewItem),
      noteAverageConfidence: arrangementConfidence(arrangement),
      chordAverageConfidence: harmonyConfidence(harmony),
    },
    progress: {
      totalChunks: chunks.length,
      masteredChunks: chunkReports.filter((chunk) => chunk.mastered).length,
      totalAttempts: chunkReports.reduce((sum, chunk) => sum + chunk.attempts, 0),
      chunks: chunkReports,
    },
  };
}

function noteReviewItem(note) {
  return {
    id: note.id,
    hand: note.hand,
    pitch: note.pitch,
    startBeat: note.startBeat,
    durationBeats: note.durationBeats,
    confidence: note.confidence,
  };
}

function chordReviewItem(chord) {
  return {
    root: chord.root,
    quality: chord.quality,
    startBeat: chord.startBeat,
    durationBeats: chord.durationBeats,
    confidence: chord.confidence,
  };
}
