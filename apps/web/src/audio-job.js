export function parseAudioJob(text) {
  const job = JSON.parse(text);
  if (!job || typeof job !== "object" || !job.symbolicDraft) {
    throw new Error("JSON не похож на audio-analysis job.");
  }

  const draft = job.symbolicDraft;
  const tracks = collectTracks(job, draft).map((track, trackIndex) => ({
    id: track.id ?? `audio-track-${trackIndex + 1}`,
    name: track.name ?? `Audio track ${trackIndex + 1}`,
    role: track.role ?? "unknown",
    confidence: track.confidence ?? 0,
    notes: normalizeNotes(track.notes ?? [], track.role ?? "unknown"),
  }));
  const chords = collectChords(job, draft);
  const notes = tracks.flatMap((track) => track.notes);
  const durationBeats = Math.max(
    0,
    ...notes.map((note) => note.startBeat + note.durationBeats),
    ...chords.map((chord) => chord.startBeat + chord.durationBeats),
  );

  return {
    job,
    song: {
      title: draft.title ?? job.source?.fileName ?? "Audio draft",
      sourceType: "audio",
      format: "audio-job",
      ticksPerBeat: 480,
      timeSignature: draft.timeSignature ?? { numerator: 4, denominator: 4 },
      tempoEvents: normalizeTempo(draft.tempoMap),
      tracks,
      notes,
      durationBeats,
      requiresManualReview: Boolean(draft.requiresManualReview),
    },
    harmony: {
      key: draft.keyMap?.[0] ?? null,
      chords,
    },
  };
}

export function audioJobStageSummary(job) {
  return (job.stages ?? []).map((stage) => ({
    id: stage.id,
    name: stage.name,
    status: stage.status,
  }));
}

export function audioJobIsArrangable(parsed) {
  return parsed.song.notes.length > 0 || parsed.harmony.chords.length > 0;
}

function collectTracks(job, draft) {
  const draftTracks = draft.tracks ?? [];
  const stageTracks = (job.stages ?? [])
    .map((stage) => stage.output)
    .filter(Boolean)
    .flatMap((output) => {
      if (Array.isArray(output.tracks)) {
        return output.tracks;
      }
      const notes = output.events ?? output.notes;
      if (!Array.isArray(notes)) {
        return [];
      }
      const role = output.trackRole ?? output.role ?? "unknown";
      return [{
        id: output.trackId ?? role,
        name: output.trackName ?? titleCase(`${role} extraction`),
        role,
        confidence: output.confidence ?? averageConfidence(notes),
        notes,
      }];
    });

  return mergeTracksByRole([...draftTracks, ...stageTracks]);
}

function collectChords(job, draft) {
  const stageChords = (job.stages ?? [])
    .map((stage) => stage.output?.chords)
    .filter(Array.isArray)
    .flat();
  return normalizeChords([...(draft.chords ?? []), ...stageChords]);
}

function normalizeNotes(notes, role) {
  return notes.map((note, index) => ({
    id: note.id ?? `${role}-${index + 1}`,
    pitch: note.pitch,
    startBeat: note.startBeat ?? 0,
    durationBeats: Math.max(0.125, note.durationBeats ?? 0.25),
    velocity: note.velocity ?? 70,
    // D2: an absent transcription confidence is unknown, not zero.
    confidence: Number.isFinite(Number(note.confidence)) ? Number(note.confidence) : null,
    source: note.source ?? "audio",
  })).filter((note) => Number.isFinite(note.pitch));
}

function normalizeChords(chords) {
  const seen = new Set();
  return chords
    .map((chord, index) => ({
      root: chord.root ?? "N",
      quality: chord.quality ?? "unknown",
      startBeat: chord.startBeat ?? chord.beat ?? 0,
      durationBeats: Math.max(0.5, chord.durationBeats ?? chord.duration ?? 4),
      confidence: chord.confidence ?? 0,
      id: chord.id ?? `chord-${index + 1}`,
    }))
    .filter((chord) => Number.isFinite(chord.startBeat) && Number.isFinite(chord.durationBeats))
    .filter((chord) => {
      const key = `${chord.root}:${chord.quality}:${chord.startBeat}:${chord.durationBeats}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.startBeat - b.startBeat);
}

function normalizeTempo(tempoMap = []) {
  if (tempoMap.length === 0) {
    return [{ beat: 0, bpm: 120 }];
  }
  return tempoMap.map((event) => ({
    beat: event.beat ?? event.startBeat ?? 0,
    bpm: event.bpm ?? 120,
  }));
}

function mergeTracksByRole(tracks) {
  const merged = new Map();
  for (const track of tracks) {
    const role = track.role ?? "unknown";
    const key = track.id ?? role;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...track, role, notes: track.notes ?? [] });
      continue;
    }
    existing.notes = [...(existing.notes ?? []), ...(track.notes ?? [])];
    existing.confidence = Math.max(existing.confidence ?? 0, track.confidence ?? 0);
  }
  return [...merged.values()];
}

function averageConfidence(events) {
  if (events.length === 0) {
    return 0;
  }
  return events.reduce((sum, event) => sum + (event.confidence ?? 0), 0) / events.length;
}

function titleCase(value) {
  return value.replace(/\b\w/g, (letter) => letter.toUpperCase());
}
