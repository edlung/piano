import assert from "node:assert/strict";
import {
  buildProjectSnapshot,
  restoreProjectState,
} from "../apps/web/src/project-store.js";

// Because listProjects/saveProject/loadProject/deleteProject use fetch(),
// they can only be integration-tested against a running server.
// The pure functions buildProjectSnapshot / restoreProjectState are
// fully covered here.

// ---------------------------------------------------------------------------
// buildProjectSnapshot
// ---------------------------------------------------------------------------

{
  const state = {
    song: {
      title: "Test Song",
      sourceType: "midi",
      format: "mid",
      ticksPerBeat: 480,
      durationBeats: 64,
      timeSignature: { numerator: 4, denominator: 4 },
      tempoEvents: [{ beat: 0, bpm: 120 }],
    },
    arrangement: {
      rightHand: [{ id: "r1", pitch: 60, startBeat: 0, durationBeats: 1 }],
      leftHand: [],
      practiceChunks: [{ id: "chunk-0", startBeat: 0, endBeat: 8 }],
      summary: { estimatedDifficulty: 42, transposeSemitones: 0 },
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

  const snapshot = buildProjectSnapshot(state);

  assert.equal(snapshot.version, 2, "Snapshot version is 2");
  assert.equal(typeof snapshot.savedAt, "string", "savedAt is ISO string");
  assert.ok(snapshot.savedAt.endsWith("Z") || snapshot.savedAt.includes("+") || snapshot.savedAt.includes("T"), "savedAt looks like ISO timestamp");

  // Song
  assert.ok(snapshot.song, "Snapshot contains song");
  assert.equal(snapshot.song.title, "Test Song");
  assert.equal(snapshot.song.sourceType, "midi");
  assert.equal(snapshot.song.format, "mid");
  assert.equal(snapshot.song.ticksPerBeat, 480);
  assert.equal(snapshot.song.durationBeats, 64);
  assert.deepEqual(snapshot.song.timeSignature, { numerator: 4, denominator: 4 });
  assert.deepEqual(snapshot.song.tempoEvents, [{ beat: 0, bpm: 120 }]);

  // Arrangement
  assert.deepEqual(snapshot.arrangement, state.arrangement, "Arrangement stored as-is");

  // Harmony
  assert.deepEqual(snapshot.harmony, state.harmony, "Harmony stored as-is");

  // Progress
  assert.deepEqual(snapshot.progress, state.progress, "Progress stored as-is");

  // AudioJob
  assert.ok(snapshot.audioJob, "Snapshot contains audioJob");
  assert.equal(snapshot.audioJob.status, "ready_for_review");
  assert.equal(snapshot.audioJob.source.fileName, "test.wav");
}

// --- Null song ---

{
  const state = { song: null, arrangement: null, harmony: null, progress: null, audioJob: null };
  const snapshot = buildProjectSnapshot(state);

  assert.equal(snapshot.song, null, "Null song is null");
  assert.equal(snapshot.arrangement, null, "Null arrangement is null");
  assert.equal(snapshot.harmony, null, "Null harmony is null");
  assert.equal(snapshot.progress, null, "Null progress is null");
  assert.equal(snapshot.audioJob, null, "Null audioJob is null");
}

// --- Null audioJob only ---

{
  const state = {
    song: { title: "X", sourceType: "midi", format: "mid" },
    arrangement: { rightHand: [], leftHand: [], practiceChunks: [] },
    harmony: { key: null, chords: [] },
    progress: { version: 1, chunks: {} },
    audioJob: null,
  };
  const snapshot = buildProjectSnapshot(state);
  assert.equal(snapshot.audioJob, null, "Null audioJob in snapshot");
}

// --- Minimal state ---

{
  const state = {
    song: { title: "Minimal", sourceType: "audio", format: "wav" },
    arrangement: null,
    harmony: null,
    progress: null,
    audioJob: null,
  };
  const snapshot = buildProjectSnapshot(state);
  assert.equal(snapshot.version, 2);
  assert.equal(snapshot.song.title, "Minimal");
  assert.equal(snapshot.song.sourceType, "audio");
  assert.equal(snapshot.song.format, "wav");
}

// ---------------------------------------------------------------------------
// restoreProjectState
// ---------------------------------------------------------------------------

{
  const project = {
    version: 2,
    savedAt: "2025-06-01T12:00:00Z",
    id: "test-song-250601-120000",
    song: {
      title: "Restored Song",
      sourceType: "midi",
      format: "mid",
      ticksPerBeat: 480,
      durationBeats: 32,
      timeSignature: { numerator: 4, denominator: 4 },
      tempoEvents: [{ beat: 0, bpm: 100 }],
    },
    arrangement: {
      rightHand: [{ id: "r1", pitch: 62, startBeat: 0, durationBeats: 1 }],
      leftHand: [{ id: "l1", pitch: 50, startBeat: 0, durationBeats: 2 }],
      practiceChunks: [{ id: "chunk-0", startBeat: 0, endBeat: 8 }],
    },
    harmony: {
      key: { tonic: "D", mode: "minor" },
      chords: [{ root: "D", quality: "min", startBeat: 0, durationBeats: 4, confidence: 0.88 }],
    },
    progress: { version: 1, chunks: { "chunk-0": { bestAccuracy: 90, attempts: 3 } } },
    audioJob: {
      source: { fileName: "restored.wav" },
      artifacts: {},
      status: "complete",
    },
  };

  const state = restoreProjectState(project);

  assert.deepEqual(state.song, project.song, "Song restored");
  assert.deepEqual(state.arrangement, project.arrangement, "Arrangement restored");
  assert.deepEqual(state.harmony, project.harmony, "Harmony restored");
  assert.deepEqual(state.progress, project.progress, "Progress restored");
  assert.deepEqual(state.audioJob, project.audioJob, "AudioJob restored");
}

// --- Missing progress field ---

{
  const project = {
    song: null,
    arrangement: null,
    harmony: null,
    audioJob: null,
  };
  const state = restoreProjectState(project);
  assert.deepEqual(state.progress, { version: 1, chunks: {} }, "Default progress when missing");
}

// --- Missing audioJob ---

{
  const project = {
    song: null,
    arrangement: null,
    harmony: null,
    progress: null,
  };
  const state = restoreProjectState(project);
  assert.equal(state.audioJob, undefined, "audioJob is undefined when missing from project");
}

// --- Round-trip: snapshot → restore ---

{
  const originalState = {
    song: {
      title: "Round Trip",
      sourceType: "midi",
      format: "mid",
      ticksPerBeat: 480,
      durationBeats: 32,
      timeSignature: { numerator: 4, denominator: 4 },
      tempoEvents: [{ beat: 0, bpm: 120 }],
    },
    arrangement: { rightHand: [], leftHand: [], practiceChunks: [] },
    harmony: { key: null, chords: [] },
    progress: { version: 1, chunks: {} },
    audioJob: null,
  };
  const snapshot = buildProjectSnapshot(originalState);
  const restored = restoreProjectState(snapshot);

  assert.deepEqual(restored.song, originalState.song, "Round-trip: song");
  assert.deepEqual(restored.arrangement, originalState.arrangement, "Round-trip: arrangement");
  assert.deepEqual(restored.harmony, originalState.harmony, "Round-trip: harmony");
  assert.deepEqual(restored.progress, originalState.progress, "Round-trip: progress");
  assert.deepEqual(restored.audioJob, originalState.audioJob, "Round-trip: audioJob");
}

console.log("Project store tests passed.");
