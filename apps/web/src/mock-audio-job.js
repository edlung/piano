export function createMockAudioJob() {
  const melody = [
    note(64, 0, 1, 0.74),
    note(67, 1, 1, 0.78),
    note(69, 2, 1, 0.71),
    note(72, 3, 1, 0.8),
    note(71, 4, 1, 0.52),
    note(69, 5, 1, 0.72),
    note(67, 6, 1, 0.69),
    note(64, 7, 1, 0.76),
    note(67, 8, 1, 0.73),
    note(69, 9, 1, 0.7),
    note(71, 10, 1, 0.58),
    note(72, 11, 1, 0.75),
    note(72, 12, 1, 0.72),
    note(71, 13, 1, 0.69),
    note(69, 14, 1, 0.73),
    note(67, 15, 1, 0.77),
  ];
  const bass = [
    note(40, 0, 2, 0.81),
    note(45, 4, 2, 0.78),
    note(47, 8, 2, 0.76),
    note(40, 12, 2, 0.83),
  ];
  const chords = [
    chord("E", "min", 0, 4, 0.78),
    chord("A", "min", 4, 4, 0.74),
    chord("B", "maj", 8, 4, 0.56),
    chord("E", "min", 12, 4, 0.79),
  ];

  return {
    version: 1,
    status: "ready_for_review",
    source: { fileName: "mock-audio.mp3", mimeType: "audio/mpeg" },
    stages: [
      stage("normalize_audio", "Normalize audio", "complete", { target: "wav 44.1kHz", mock: true }),
      stage("source_separation", "Demucs source separation", "mocked", { stems: ["vocals", "bass", "other"], mock: true }),
      stage("melody_extraction", "Vocal melody extraction", "complete", { trackRole: "melody", events: melody, mock: true }),
      stage("bass_extraction", "Bass note extraction", "complete", { trackRole: "bass", events: bass, mock: true }),
      stage("chord_recognition", "Harmony / chord recognition", "complete", { chords, mock: true }),
      stage("symbolic_draft", "Music representation draft", "ready_for_review", { mock: true }),
    ],
    symbolicDraft: {
      id: "mock-audio",
      title: "Mock Audio Draft",
      sourceType: "audio",
      tempoMap: [{ beat: 0, bpm: 96 }],
      keyMap: [{ tonic: "E", mode: "minor", confidence: 0.72 }],
      sections: [],
      tracks: [],
      chords: [],
      requiresManualReview: true,
    },
  };
}

function note(pitch, startBeat, durationBeats, confidence) {
  return {
    pitch,
    startBeat,
    durationBeats,
    velocity: 74,
    confidence,
    source: "audio",
  };
}

function chord(root, quality, startBeat, durationBeats, confidence) {
  return {
    root,
    quality,
    startBeat,
    durationBeats,
    confidence,
  };
}

function stage(id, name, status, output) {
  return {
    id,
    name,
    status,
    output,
    notes: output.mock ? ["Mock data for end-to-end UI testing."] : [],
  };
}
