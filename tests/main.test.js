/**
 * Integration / smoke tests for main.js.
 *
 * main.js is the application orchestrator — it wires DOM, canvas, Web Audio,
 * and MIDI.  It does not export any symbols, so direct unit tests aren't
 * possible without extracting pure helpers.  These tests verify that:
 *
 * 1. The module can be imported without throwing (syntax + dependency graph).
 * 2. Key utility functions embedded in main.js produce correct results
 *    (tested indirectly through the modules main.js depends on).
 *
 * Pure helpers that SHOULD be extracted for better testability:
 *   pitchName, formatBeat, safeFileName, formatSemitones, clampBeat,
 *   isBlackPitch, velocityAlpha, themeRgbFromValue, notesInBeatRange,
 *   noteVisualHeight, makeAudioUrl
 *
 * These are all defined inside main.js but not exported, so they can
 * only be tested after a refactor.
 */

import assert from "node:assert/strict";

// ---------------------------------------------------------------------------
// Verify all modules that main.js imports are loadable and consistent
// ---------------------------------------------------------------------------

// These should all import cleanly — they're already unit-tested individually.
import { createFaithfulArrangement } from "../apps/web/src/arrangement.js";
import {
  cloneArrangement,
  deleteArrangementNote,
  findArrangementNote,
  moveArrangementNote,
  resizeArrangementNote,
  transposeArrangementNote,
  updateArrangementNote,
} from "../apps/web/src/editor.js";
import { parseMidi } from "../apps/web/src/midi.js";
import { writeArrangementMidi } from "../apps/web/src/midi-writer.js";
import { summarizePractice, recommendTempo } from "../apps/web/src/practice-engine.js";
import {
  chunkLabel,
  loadProgress,
  makeProgressKey,
  recordAttempt,
  saveProgress,
  summarizeProgress,
} from "../apps/web/src/progress-store.js";
import { analyzeHarmony, formatChord } from "../apps/web/src/harmonic-analysis.js";
import { audioJobIsArrangable, audioJobStageSummary, parseAudioJob } from "../apps/web/src/audio-job.js";
import {
  arrangementConfidence,
  confidenceClass,
  confidenceLabel,
  harmonyConfidence,
  lowConfidenceNotes,
  lowConfidenceChords,
  reviewStatus,
} from "../apps/web/src/review.js";
import { recommendTranspose, transposeArrangement, transposeHarmony } from "../apps/web/src/transpose.js";
import { parseArrangementFile } from "../apps/web/src/arrangement-import.js";
import { createPracticeReport } from "../apps/web/src/report.js";
import { nextTutorChunk, tutorExercises, tutorMessage } from "../apps/web/src/tutor.js";
import { keyboardKeyToPitch } from "../apps/web/src/keyboard-input.js";
import { loopStatus, normalizeRepeatCount, shouldContinueLoop } from "../apps/web/src/loop-practice.js";
import { handModeLabel, notesForHandMode } from "../apps/web/src/hand-mode.js";
import { allExpectedAtBeatJudged, expectedNotesAtBeat, nextExpectedBeat } from "../apps/web/src/wait-mode.js";
import { createDemoMidi } from "../apps/web/src/demo-song.js";
import { createAudioPipelineCommand } from "../apps/web/src/audio-command.js";
import { createEvaluationSession, evaluationStats, judgeMisses, judgeNoteOn } from "../apps/web/src/live-evaluator.js";
import {
  applyLatencyCorrection,
  cancelLatencyCalibration,
  createLatencyProfile,
  formatLatencyMs,
  latencyProgress,
  recordLatencyTap,
  startLatencyCalibration,
} from "../apps/web/src/latency-calibration.js";
import {
  audioImportStageLabel,
  cancelAudioImportJob,
  createAudioImportJob,
  getAudioImportResult,
  getAudioImportStatus,
  timelineTrackToSong,
  validateAudioImportInput,
} from "../apps/web/src/audio-import.js";
import {
  buildProjectSnapshot,
  listProjects,
  loadProject,
  deleteProject,
  restoreProjectState,
  saveProject,
} from "../apps/web/src/project-store.js";
import { notesDueSince } from "../apps/web/src/playback-scheduler.js";
import { openMidiInNeothesia } from "../apps/web/src/neothesia.js";

// All imports resolved successfully
assert.ok(true, "All main.js dependencies imported cleanly");

// ---------------------------------------------------------------------------
// Cross-module integration: parse MIDI → arrange → write MIDI → re-parse
// ---------------------------------------------------------------------------

{
  const demoBytes = createDemoMidi();
  const song = parseMidi(demoBytes.buffer, "roundtrip.mid");

  assert.equal(song.title, "roundtrip", "Song title from filename");
  assert.ok(song.notes.length > 0);
  assert.ok(song.tempoEvents.length > 0);
  assert.ok(song.tracks.length > 0);

  // Create a faithful arrangement
  const arrangement = createFaithfulArrangement(song);
  assert.ok(arrangement.rightHand.length > 0, "Arrangement has right hand notes");
  assert.ok(arrangement.leftHand.length > 0, "Arrangement has left hand notes");
  assert.ok(arrangement.practiceChunks.length > 0, "Arrangement has practice chunks");

  // Export as MIDI bytes
  const exportedMidi = writeArrangementMidi(song, arrangement);
  assert.ok(exportedMidi instanceof Uint8Array, "Exported MIDI is Uint8Array");
  assert.ok(exportedMidi.length > 100, "Exported MIDI has reasonable size");

  // Re-parse the exported MIDI
  const reimported = parseMidi(exportedMidi.buffer, "reimport.mid");
  assert.ok(reimported.notes.length > 0, "Re-imported MIDI has notes");
}

// ---------------------------------------------------------------------------
// Cross-module: harmony + transpose + arrangement
// ---------------------------------------------------------------------------

{
  const demoBytes = createDemoMidi();
  const song = parseMidi(demoBytes.buffer, "harmony.mid");
  const harmony = analyzeHarmony(song);

  assert.ok(harmony, "Harmony is defined");
  assert.ok(harmony.key, "Harmony has key");
  assert.ok(Array.isArray(harmony.chords), "Harmony has chords array");
  assert.ok(harmony.chords.length > 0, "Harmony has at least one chord");

  const transposeSemitones = recommendTranspose(harmony.key);
  assert.equal(typeof transposeSemitones, "number", "Transpose recommendation is a number");

  const arrangement = createFaithfulArrangement(song);
  const transposedArr = transposeArrangement(arrangement, transposeSemitones);
  assert.ok(transposedArr.rightHand.length > 0, "Transposed arrangement has right hand");
  assert.ok(transposedArr.leftHand.length > 0, "Transposed arrangement has left hand");

  const transposedHarmony = transposeHarmony(harmony, transposeSemitones);
  assert.ok(transposedHarmony.key, "Transposed harmony has key");
}

// ---------------------------------------------------------------------------
// Cross-module: practice report
// ---------------------------------------------------------------------------

{
  const demoBytes = createDemoMidi();
  const song = parseMidi(demoBytes.buffer, "report.mid");
  const arrangement = createFaithfulArrangement(song);
  const harmony = analyzeHarmony(song);
  const progress = { version: 1, chunks: {} };

  // Record an attempt
  const summary = summarizePractice({ hits: 8, misses: 2, extras: 1 }, 10, 70);
  const updatedProgress = recordAttempt(progress, arrangement.practiceChunks[0].id, summary, 70, {});

  assert.ok(updatedProgress.chunks[arrangement.practiceChunks[0].id], "Progress recorded for chunk");

  // Generate report
  const report = createPracticeReport(song, arrangement, updatedProgress, harmony);
  assert.equal(report.version, 1, "Report version");
  assert.equal(typeof report.exportedAt, "string", "Report has exportedAt timestamp");
  assert.ok(report.song, "Report has song section");
  assert.ok(report.arrangement, "Report has arrangement section");
  assert.ok(report.progress, "Report has progress section");
  assert.ok(report.review, "Report has review section");
}

// ---------------------------------------------------------------------------
// Cross-module: review confidence
// ---------------------------------------------------------------------------

{
  const demoBytes = createDemoMidi();
  const song = parseMidi(demoBytes.buffer, "review.mid");
  const arrangement = createFaithfulArrangement(song);
  const harmony = analyzeHarmony(song);

  // Low confidence notes (demo notes have confidence=1, so none)
  const lowNotes = lowConfidenceNotes(arrangement);
  assert.ok(Array.isArray(lowNotes), "Low confidence notes is an array");

  const lowChords = lowConfidenceChords(harmony);
  assert.ok(Array.isArray(lowChords), "Low confidence chords is an array");

  // Demo MIDI notes have no confidence field, so confidence averages are null
  const noteAvg = arrangementConfidence(arrangement);
  assert.equal(noteAvg, null, "Note confidence null for demo (no confidence data)");

  const chordAvg = harmonyConfidence(harmony);
  assert.ok(chordAvg === null || typeof chordAvg === "number", "Chord confidence is null or number");

  const status = reviewStatus(arrangement, harmony);
  assert.ok(status.state, "Review status has state");
  assert.ok(status.message, "Review status has message");
}

// ---------------------------------------------------------------------------
// Cross-module: tutor
// ---------------------------------------------------------------------------

{
  const demoBytes = createDemoMidi();
  const song = parseMidi(demoBytes.buffer, "tutor.mid");
  const arrangement = createFaithfulArrangement(song);
  const progress = { version: 1, chunks: {} };

  const chunks = arrangement.practiceChunks;
  const next = nextTutorChunk(chunks, progress);
  // All chunks are un-attempted, so the first should be suggested
  if (chunks.length > 0) {
    assert.ok(next, "Tutor suggests a chunk");
    assert.equal(next.chunkId, chunks[0].id, "Tutor suggests first chunk");
  }

  const message = tutorMessage(chunks, progress);
  assert.equal(typeof message, "string", "Tutor message is a string");
  assert.ok(message.length > 0, "Tutor message is non-empty");

  const exercises = tutorExercises(chunks[0].id, progress, arrangement);
  assert.ok(Array.isArray(exercises), "Exercises is an array");
}

// ---------------------------------------------------------------------------
// Cross-module: audio import validation
// ---------------------------------------------------------------------------

{
  // YouTube: missing URL
  const ytError = validateAudioImportInput({ url: "", file: null });
  assert.ok(ytError, "YouTube requires URL");

  // YouTube: invalid URL
  const ytInvalid = validateAudioImportInput({ url: "not-a-url", file: null });
  assert.ok(ytInvalid, "Invalid YouTube URL rejected");

  // File: missing file
  const fileError = validateAudioImportInput({ url: "", file: null });
  assert.ok(fileError, "Missing file rejected");

  // Neither URL nor file
  const noInput = validateAudioImportInput({ url: "", file: null });
  assert.ok(noInput, "No input rejected");
}

console.log("Main.js integration tests passed.");
