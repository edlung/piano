import assert from "node:assert/strict";
import {
  PROJECT_DOCUMENT_VERSION,
  arrangementTransposeSemitones,
  buildProjectSnapshot,
  restoreProjectState,
} from "../apps/web/src/project-store.js";
import { transposeArrangementNote } from "../apps/web/src/editor.js";
import { transposeArrangement } from "../apps/web/src/transpose.js";

// ---------------------------------------------------------------------------
// buildProjectSnapshot — versioned canonical document
// ---------------------------------------------------------------------------

const fullState = {
  documentId: "doc-123",
  revision: 2,
  provenance: { sourceType: "midi", createdAt: "2026-01-01T00:00:00Z" },
  song: {
    title: "Test Song",
    sourceType: "midi",
    format: "mid",
    ticksPerBeat: 480,
    durationBeats: 64,
    timeSignature: { numerator: 4, denominator: 4 },
    tempoEvents: [{ beat: 0, bpm: 120 }],
    notes: [
      { id: "n1", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80, source: "midi" },
      { id: "n2", pitch: 64, startBeat: 1, durationBeats: 1, velocity: 80, source: "midi" },
    ],
    tracks: [
      { id: "track-1", name: "Track 1", role: "melody", notes: [{ id: "n1", pitch: 60 }] },
      { id: "track-2", name: "Track 2", role: "bass", notes: [{ id: "n2", pitch: 64 }] },
    ],
  },
  baseArrangement: {
    rightHand: [{ id: "r1", pitch: 60, startBeat: 0, durationBeats: 1, source: "manual" }],
    leftHand: [],
    practiceChunks: [{ id: "chunk-0", startBeat: 0, endBeat: 8 }],
    summary: { estimatedDifficulty: 42 },
  },
  arrangement: {
    rightHand: [{ id: "r1", pitch: 62, startBeat: 0, durationBeats: 1, source: "manual" }],
    leftHand: [],
    practiceChunks: [{ id: "chunk-0", startBeat: 0, endBeat: 8 }],
    summary: { estimatedDifficulty: 42, transposeSemitones: 2 },
  },
  harmony: {
    key: { tonic: "C", mode: "major" },
    chords: [{ root: "C", quality: "maj", startBeat: 0, durationBeats: 4, confidence: 0.9 }],
  },
  progress: { version: 1, chunks: { "chunk-0": { bestAccuracy: 85 } } },
  audioJob: {
    source: { fileName: "test.wav", mimeType: "audio/wav" },
    artifacts: { wav: "storage/normalized/test.wav" },
    status: "ready_for_review",
  },
};

{
  const snapshot = buildProjectSnapshot(fullState);

  assert.equal(snapshot.version, PROJECT_DOCUMENT_VERSION, "Snapshot uses the current document version");
  assert.equal(snapshot.documentId, "doc-123");
  assert.equal(snapshot.revision, 3, "Revision increments on save");
  assert.equal(snapshot.provenance.sourceType, "midi");

  // Source notes/tracks/tempo/meter are persisted in full.
  assert.equal(snapshot.song.notes.length, 2, "Source notes are persisted");
  assert.equal(snapshot.song.tracks.length, 2, "Source tracks are persisted");
  assert.equal(snapshot.song.tracks[1].role, "bass");
  assert.deepEqual(snapshot.song.tempoEvents, [{ beat: 0, bpm: 120 }]);
  assert.deepEqual(snapshot.song.timeSignature, { numerator: 4, denominator: 4 });

  // Editable arrangement and its untransposed base are both persisted.
  assert.equal(snapshot.arrangement.rightHand[0].pitch, 62, "Transposed view persisted");
  assert.equal(snapshot.baseArrangement.rightHand[0].pitch, 60, "Untransposed base persisted");
  assert.equal(snapshot.arrangement.rightHand[0].source, "manual", "Manual edit persisted");

  assert.deepEqual(snapshot.harmony, fullState.harmony);
  assert.deepEqual(snapshot.progress, fullState.progress);
  assert.equal(snapshot.audioJob.status, "ready_for_review");
}

// --- Null song / minimal state ---

{
  const snapshot = buildProjectSnapshot({ song: null, arrangement: null, harmony: null, progress: null, audioJob: null });
  assert.equal(snapshot.song, null);
  assert.equal(snapshot.arrangement, null);
  assert.equal(snapshot.baseArrangement, null);
  assert.ok(snapshot.documentId, "A new document id is allocated");
  assert.equal(snapshot.revision, 1);
}

// ---------------------------------------------------------------------------
// restoreProjectState — current documents restore verbatim
// ---------------------------------------------------------------------------

{
  const snapshot = buildProjectSnapshot(fullState);
  const restored = restoreProjectState(snapshot);

  assert.equal(restored.song.notes.length, 2, "Round-trip: source notes");
  assert.equal(restored.song.tracks.length, 2, "Round-trip: source tracks");
  assert.equal(restored.arrangement.rightHand[0].pitch, 62, "Round-trip: transposed view");
  assert.equal(restored.baseArrangement.rightHand[0].pitch, 60, "Round-trip: untransposed base");
  assert.equal(restored.documentId, "doc-123");
  assert.equal(restored.revision, 3);
}

// ---------------------------------------------------------------------------
// Legacy migration — song without notes/tracks reconstructs from arrangement
// ---------------------------------------------------------------------------

{
  const legacy = {
    version: 2,
    savedAt: "2025-06-01T12:00:00Z",
    id: "legacy-1",
    song: {
      title: "Legacy Song",
      sourceType: "midi",
      format: "mid",
      ticksPerBeat: 480,
      timeSignature: { numerator: 4, denominator: 4 },
      tempoEvents: [{ beat: 0, bpm: 100 }],
    },
    arrangement: {
      rightHand: [{ id: "r1", pitch: 62, startBeat: 0, durationBeats: 1, hand: "right", source: "manual" }],
      leftHand: [{ id: "l1", pitch: 50, startBeat: 0, durationBeats: 2, hand: "left", source: "manual" }],
      practiceChunks: [{ id: "chunk-0", startBeat: 0, endBeat: 8 }],
    },
    harmony: null,
    progress: { version: 1, chunks: {} },
    audioJob: null,
  };

  const restored = restoreProjectState(legacy);

  assert.equal(restored.song.sourceUnavailable, true, "Legacy source is marked unavailable");
  assert.equal(restored.song.notes.length, 2, "Notes reconstructed from arrangement");
  assert.equal(restored.song.tracks.length, 2, "Tracks reconstructed from arrangement");
  assert.equal(restored.song.tracks[0].role, "melody");
  assert.equal(restored.song.tracks[1].role, "bass");
  assert.equal(restored.song.durationBeats, 2, "Duration derived from notes");
  assert.deepEqual(restored.song.timeSignature, { numerator: 4, denominator: 4 }, "Meter preserved");
  assert.deepEqual(restored.song.tempoEvents, [{ beat: 0, bpm: 100 }], "Tempo preserved");
  assert.equal(restored.arrangement.rightHand.length, 1);
}

// --- Legacy with missing notes but no arrangement does not throw ---

{
  const legacy = { song: { title: "Empty" }, arrangement: null };
  const restored = restoreProjectState(legacy);
  assert.equal(restored.song.notes.length, 0);
  assert.equal(restored.song.tracks.length, 0);
}

// ---------------------------------------------------------------------------
// Save-load-edit roundtrip preserves source and manual edits
// ---------------------------------------------------------------------------

{
  let state = fullState;
  let snapshot = buildProjectSnapshot(state);

  // Simulate the app persisting document identity across saves.
  state = { ...state, documentId: snapshot.documentId, revision: snapshot.revision };
  const editedState = {
    ...state,
    baseArrangement: {
      ...state.baseArrangement,
      rightHand: [{ id: "r1", pitch: 65, startBeat: 1, durationBeats: 1.5, source: "manual" }],
    },
    arrangement: {
      ...state.arrangement,
      rightHand: [{ id: "r1", pitch: 67, startBeat: 1, durationBeats: 1.5, source: "manual" }],
    },
  };
  snapshot = buildProjectSnapshot(editedState);
  const restored = restoreProjectState(snapshot);

  assert.equal(restored.song.notes.length, 2, "Source notes survive save-load-edit");
  assert.equal(restored.baseArrangement.rightHand[0].pitch, 65, "Manual base edit survives");
  assert.equal(restored.arrangement.rightHand[0].pitch, 67, "Transposed view survives");
  assert.equal(restored.baseArrangement.rightHand[0].source, "manual");
}

// ---------------------------------------------------------------------------
// Legacy transposed arrangement: no double transposition (Sol runtime cases)
// ---------------------------------------------------------------------------

const legacyTransposed = {
  version: 2,
  song: { title: "Legacy +2", sourceType: "midi", timeSignature: { numerator: 4, denominator: 4 } },
  arrangement: {
    rightHand: [{ id: "r1", pitch: 62, startBeat: 0, durationBeats: 1, hand: "right" }],
    leftHand: [{ id: "l1", pitch: 50, startBeat: 0, durationBeats: 2, hand: "left" }],
    practiceChunks: [],
    options: { transposeSemitones: 2 },
    summary: { transposeSemitones: 2 },
  },
};

{
  const restored = restoreProjectState(structuredClone(legacyTransposed));
  assert.equal(arrangementTransposeSemitones(restored.arrangement), 2, "saved view keeps its transposition");
  assert.equal(restored.arrangement.rightHand[0].pitch, 62, "saved view is unchanged");
  assert.equal(restored.baseArrangement.rightHand[0].pitch, 60, "base is the untransposed arrangement");
  assert.equal(arrangementTransposeSemitones(restored.baseArrangement), 0);
  assert.equal(restored.song.notes.find((note) => note.id === "r1").pitch, 60, "reconstructed source is untransposed");

  // Re-deriving the view with the saved transposition reproduces it exactly.
  assert.equal(transposeArrangement(restored.baseArrangement, 2).rightHand[0].pitch, 62);
  // Editing +1 at transposition 2 yields 63, not 65.
  const edited = transposeArrangementNote(restored.baseArrangement, "r1", 1);
  assert.equal(transposeArrangement(edited, 2).rightHand[0].pitch, 63);
  // Switching the transposition to 3 yields 63 (60 + 3), not 65 (62 + 3).
  assert.equal(transposeArrangement(restored.baseArrangement, 3).rightHand[0].pitch, 63);
}

// ---------------------------------------------------------------------------
// sourceUnavailable and provenance survive repeated save/load cycles
// ---------------------------------------------------------------------------

{
  const first = restoreProjectState(structuredClone(legacyTransposed));
  assert.equal(first.song.sourceUnavailable, true);
  assert.equal(first.provenance.sourceUnavailable, true);
  assert.equal(first.provenance.reconstructedFrom, "arrangement");

  let current = first;
  for (let cycle = 0; cycle < 3; cycle += 1) {
    const snapshot = JSON.parse(JSON.stringify(buildProjectSnapshot(current)));
    assert.equal(snapshot.provenance.sourceUnavailable, true, `cycle ${cycle}: snapshot provenance`);
    current = restoreProjectState(snapshot);
    assert.equal(current.song.sourceUnavailable, true, `cycle ${cycle}: reconstructed notes stay marked`);
    assert.equal(current.provenance.reconstructedFrom, "arrangement");
    assert.equal(current.baseArrangement.rightHand[0].pitch, 60, `cycle ${cycle}: no drift of the base`);
    assert.equal(current.arrangement.rightHand[0].pitch, 62, `cycle ${cycle}: no drift of the view`);
  }
}

// Documents with a genuine source are not marked unavailable.
{
  const restored = restoreProjectState(JSON.parse(JSON.stringify(buildProjectSnapshot(fullState))));
  assert.equal(restored.song.sourceUnavailable, false);
  assert.equal(restored.provenance.sourceUnavailable, false);
}

console.log("Project store tests passed.");
