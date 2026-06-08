import { createFaithfulArrangement } from "./arrangement.js?v=hand-split-4";
import {
  cloneArrangement,
  deleteArrangementNote,
  findArrangementNote,
  moveArrangementNote,
  resizeArrangementNote,
  transposeArrangementNote,
  updateArrangementNote,
} from "./editor.js";
import { parseMidi } from "./midi.js?v=hand-split-4";
import { writeArrangementMidi } from "./midi-writer.js";
import { summarizePractice } from "./practice-engine.js";
import {
  chunkLabel,
  loadProgress,
  makeProgressKey,
  recordAttempt,
  saveProgress,
  summarizeProgress,
} from "./progress-store.js";
import { analyzeHarmony, formatChord } from "./harmonic-analysis.js";
import { audioJobIsArrangable, audioJobStageSummary, parseAudioJob } from "./audio-job.js";
import {
  arrangementConfidence,
  chordKey,
  confidenceClass,
  confidenceLabel,
  harmonyConfidence,
  lowConfidenceChords,
  lowConfidenceNotes,
  nextLowConfidenceChord,
  nextLowConfidenceNote,
  reviewStatus,
} from "./review.js?v=review-complete-1";
import { recommendTranspose, transposeArrangement, transposeHarmony } from "./transpose.js";
import { parseArrangementFile } from "./arrangement-import.js";
import { createPracticeReport } from "./report.js?v=review-complete-1";
import { nextTutorChunk, tutorExercises, tutorMessage } from "./tutor.js";
import { keyboardKeyToPitch } from "./keyboard-input.js";
import { loopStatus, normalizeRepeatCount, shouldContinueLoop } from "./loop-practice.js";
import { handModeLabel, notesForHandMode } from "./hand-mode.js";
import { allExpectedAtBeatJudged, expectedNotesAtBeat, nextExpectedBeat } from "./wait-mode.js";
import { createDemoMidi } from "./demo-song.js";
import { createMockAudioJob } from "./mock-audio-job.js?v=edit-chord-1";
import { createAudioPipelineCommand } from "./audio-command.js";
import { createEvaluationSession, evaluationStats, judgeMisses, judgeNoteOn } from "./live-evaluator.js";
import {
  applyLatencyCorrection,
  cancelLatencyCalibration,
  createLatencyProfile,
  formatLatencyMs,
  latencyProgress,
  recordLatencyTap,
  startLatencyCalibration,
} from "./latency-calibration.js";
import {
  audioImportStageLabel,
  cancelAudioImportJob,
  createAudioImportJob,
  getAudioImportResult,
  getAudioImportStatus,
  timelineTrackToSong,
  validateAudioImportInput,
} from "./audio-import.js";
import {
  buildProjectSnapshot,
  deleteProject,
  listProjects,
  loadProject,
  restoreProjectState,
  saveProject,
} from "./project-store.js";
import { notesDueSince } from "./playback-scheduler.js";
import { openMidiInNeothesia } from "./neothesia.js";
import {
  barSelectionLabel,
  beatToRollY,
  canvasPoint,
  clampBeat,
  colorWithAlpha,
  formatBeat,
  formatSemitones,
  isBlackPitch,
  isFormControl,
  isTypingControl,
  makeAudioUrl,
  noteVisualHeight,
  notesInBeatRange,
  patchChordAtPosition,
  pitchName,
  playheadY,
  reviewedNote,
  safeFileName,
  sameChordPosition,
  themeRgbFromValue,
  timelineStep,
  velocityAlpha,
} from "./piano-utils.js";

const LOW_NOTE = 21;
const HIGH_NOTE = 108;
const VISIBLE_BEATS = 16;
const PLAYHEAD_BOTTOM_OFFSET = 1;

const elements = {
  shell: document.querySelector(".shell"),
  toggleSidebar: document.querySelector("#toggleSidebarButton"),
  file: document.querySelector("#midiFile"),
  audioJobFile: document.querySelector("#audioJobFile"),
  audioImportButton: document.querySelector("#audioImportButton"),
  audioImportDialog: document.querySelector("#audioImportDialog"),
  audioImportClose: document.querySelector("#audioImportCloseButton"),
  audioImportCancel: document.querySelector("#audioImportCancelButton"),
  audioImportGenerate: document.querySelector("#audioImportGenerateButton"),
  audioImportYoutubeTab: document.querySelector("#audioImportYoutubeTab"),
  audioImportFileTab: document.querySelector("#audioImportFileTab"),
  youtubeImportPanel: document.querySelector("#youtubeImportPanel"),
  youtubeUrlInput: document.querySelector("#youtubeUrlInput"),
  audioDropzone: document.querySelector("#audioDropzone"),
  audioUploadInput: document.querySelector("#audioUploadInput"),
  audioDropzoneText: document.querySelector("#audioDropzoneText"),
  audioImportProgress: document.querySelector("#audioImportProgress"),
  audioImportProgressBar: document.querySelector("#audioImportProgressBar"),
  audioImportStatus: document.querySelector("#audioImportStatus"),
  audioImportError: document.querySelector("#audioImportError"),
  audioImportSuccess: document.querySelector("#audioImportSuccess"),
  mockAudioJob: document.querySelector("#mockAudioJobButton"),
  arrangementFile: document.querySelector("#arrangementFile"),
  demoSong: document.querySelector("#demoSongButton"),
  songMeta: document.querySelector("#songMeta"),
  play: document.querySelector("#playButton"),
  stop: document.querySelector("#stopButton"),
  modeSelect: document.querySelector("#modeSelect"),
  tempoSlider: document.querySelector("#tempoSlider"),
  tempoValue: document.querySelector("#tempoValue"),
  transposeSelect: document.querySelector("#transposeSelect"),
  chunkSelect: document.querySelector("#chunkSelect"),
  loopSelect: document.querySelector("#loopSelect"),
  handModeSelect: document.querySelector("#handModeSelect"),
  countInToggle: document.querySelector("#countInToggle"),
  metronomeToggle: document.querySelector("#metronomeToggle"),
  midiButton: document.querySelector("#midiButton"),
  exportMidi: document.querySelector("#exportMidiButton"),
  openNeothesia: document.querySelector("#openNeothesiaButton"),
  exportJson: document.querySelector("#exportJsonButton"),
  exportReport: document.querySelector("#exportReportButton"),
  canvas: document.querySelector("#rollCanvas"),
  timelineBar: document.querySelector(".timelineBar"),
  timelineTrack: document.querySelector("#timelineTrack"),
  timelineBars: document.querySelector("#timelineBars"),
  timelineSelection: document.querySelector("#timelineSelection"),
  timelineSlider: document.querySelector("#timelineSlider"),
  timelineValue: document.querySelector("#timelineValue"),
  keyboard: document.querySelector("#keyboard"),
  rightCount: document.querySelector("#rightCount"),
  leftCount: document.querySelector("#leftCount"),
  chunkCount: document.querySelector("#chunkCount"),
  difficultyScore: document.querySelector("#difficultyScore"),
  transposeValue: document.querySelector("#transposeValue"),
  keyValue: document.querySelector("#keyValue"),
  chunkChordValue: document.querySelector("#chunkChordValue"),
  chordStrip: document.querySelector("#chordStrip"),
  audioJobStatus: document.querySelector("#audioJobStatus"),
  audioCommandPanel: document.querySelector("#audioCommandPanel"),
  audioCommandStatus: document.querySelector("#audioCommandStatus"),
  audioCommandText: document.querySelector("#audioCommandText"),
  mockAudioUpload: document.querySelector("#mockAudioUploadToggle"),
  realAudioUpload: document.querySelector("#realAudioUploadToggle"),
  runAudioUpload: document.querySelector("#runAudioUploadButton"),
  copyAudioCommand: document.querySelector("#copyAudioCommandButton"),
  audioJobStages: document.querySelector("#audioJobStages"),
  hitCount: document.querySelector("#hitCount"),
  missCount: document.querySelector("#missCount"),
  extraCount: document.querySelector("#extraCount"),
  accuracyValue: document.querySelector("#accuracyValue"),
  practiceSummary: document.querySelector("#practiceSummary"),
  masteredCount: document.querySelector("#masteredCount"),
  attemptCount: document.querySelector("#attemptCount"),
  bestChunkValue: document.querySelector("#bestChunkValue"),
  lastTempoValue: document.querySelector("#lastTempoValue"),
  resetProgress: document.querySelector("#resetProgressButton"),
  tutorMessage: document.querySelector("#tutorMessage"),
  focusChunk: document.querySelector("#focusChunkButton"),
  exerciseList: document.querySelector("#exerciseList"),
  exerciseItems: document.querySelector("#exerciseItems"),
  inputStatus: document.querySelector("#inputStatus"),
  latencyValue: document.querySelector("#latencyValue"),
  latencyButton: document.querySelector("#latencyButton"),
  editorStatus: document.querySelector("#editorStatus"),
  pitchDown: document.querySelector("#pitchDownButton"),
  pitchUp: document.querySelector("#pitchUpButton"),
  timeBack: document.querySelector("#timeBackButton"),
  timeForward: document.querySelector("#timeForwardButton"),
  shorter: document.querySelector("#shorterButton"),
  longer: document.querySelector("#longerButton"),
  undo: document.querySelector("#undoButton"),
  deleteNote: document.querySelector("#deleteNoteButton"),
  lowConfidenceCount: document.querySelector("#lowConfidenceCount"),
  lowChordCount: document.querySelector("#lowChordCount"),
  noteConfidenceAvg: document.querySelector("#noteConfidenceAvg"),
  chordConfidenceAvg: document.querySelector("#chordConfidenceAvg"),
  reviewStatusValue: document.querySelector("#reviewStatusValue"),
  selectedConfidence: document.querySelector("#selectedConfidence"),
  selectedChordConfidence: document.querySelector("#selectedChordConfidence"),
  nextLowConfidence: document.querySelector("#nextLowConfidenceButton"),
  nextLowChord: document.querySelector("#nextLowChordButton"),
  acceptNote: document.querySelector("#acceptNoteButton"),
  acceptChord: document.querySelector("#acceptChordButton"),
  acceptAllNotes: document.querySelector("#acceptAllNotesButton"),
  acceptAllChords: document.querySelector("#acceptAllChordsButton"),
  muteChord: document.querySelector("#muteChordButton"),
  chordRootSelect: document.querySelector("#chordRootSelect"),
  chordQualitySelect: document.querySelector("#chordQualitySelect"),
  applyChord: document.querySelector("#applyChordButton"),
  audioPreviewPanel: document.querySelector("#audioPreviewPanel"),
  audioPreviewList: document.querySelector("#audioPreviewList"),
  saveProject: document.querySelector("#saveProjectButton"),
  loadProject: document.querySelector("#loadProjectButton"),
  projectDialog: document.querySelector("#projectDialog"),
  projectList: document.querySelector("#projectList"),
  projectDialogClose: document.querySelector("#projectDialogClose"),
};

const ctx = elements.canvas.getContext("2d");

const state = {
  song: null,
  arrangement: null,
  playing: false,
  paused: false,
  pausedBeat: 0,
  barSelection: null,
  barDrag: null,
  previousChunkSelection: null,
  startedAt: 0,
  countInUntil: 0,
  lastMetronomeBeat: null,
  currentRepeat: 1,
  repeatCount: 1,
  beatAtStart: 0,
  tempoPercent: Number(elements.tempoSlider.value),
  animation: null,
  pendingDraw: null,
  canvasSize: { width: 0, height: 0, ratio: 0 },
  scheduledNotes: new Set(),
  lastPlaybackBeat: null,
  judgedNotes: new Set(),
  activePitches: new Set(),
  activeComputerKeys: new Set(),
  waitBeat: 0,
  selectedNoteId: null,
  selectedChordKey: null,
  undoStack: [],
  progressKey: null,
  progress: { version: 1, chunks: {} },
  harmony: null,
  baseHarmony: null,
  audioJob: null,
  audioImportFile: null,
  audioImportSource: "youtube",
  audioImportJobId: null,
  audioImportPollTimer: null,
  evaluation: createEvaluationSession(),
  latency: createLatencyProfile(),
  stats: { hits: 0, misses: 0, extras: 0 },
};

buildKeyboard();
drawEmpty();
elements.countInToggle.checked = false;
elements.metronomeToggle.checked = false;

elements.toggleSidebar.addEventListener("click", toggleSidebar);
elements.file.addEventListener("change", handleFile);
elements.audioJobFile.addEventListener("change", handleAudioJobFile);
elements.audioImportButton.addEventListener("click", openAudioImportDialog);
elements.audioImportClose.addEventListener("click", closeAudioImportDialog);
elements.audioImportCancel.addEventListener("click", cancelAudioImport);
elements.audioImportGenerate.addEventListener("click", generateAudioImport);
elements.audioImportYoutubeTab.addEventListener("click", () => setAudioImportSource("youtube"));
elements.audioImportFileTab.addEventListener("click", () => setAudioImportSource("file"));
elements.youtubeUrlInput.addEventListener("input", updateAudioImportForm);
elements.audioUploadInput.addEventListener("change", handleAudioImportFile);
elements.audioDropzone.addEventListener("dragover", handleAudioDropOver);
elements.audioDropzone.addEventListener("drop", handleAudioDrop);
elements.mockAudioJob.addEventListener("click", loadMockAudioJob);
elements.arrangementFile.addEventListener("change", handleArrangementFile);
elements.demoSong.addEventListener("click", loadDemoSong);
elements.play.addEventListener("click", togglePlayback);
elements.stop.addEventListener("click", stopPlayback);
elements.loopSelect.addEventListener("click", toggleLoop);
elements.tempoSlider.addEventListener("input", handleTempoInput);
elements.chunkSelect.addEventListener("change", () => {
  if (state._seekInProgress) {
    return;  // beatAtStart is set by seekToBeat
  }
  state.beatAtStart = selectedChunk().startBeat;
  updateHarmonyUi();
  updateProgressUi();
  draw();
});
elements.handModeSelect.addEventListener("change", () => {
  updateStats();
  draw();
});
elements.midiButton.addEventListener("click", connectMidi);
elements.transposeSelect.addEventListener("change", rebuildArrangement);
elements.exportMidi.addEventListener("click", exportMidi);
elements.openNeothesia.addEventListener("click", openInNeothesia);
elements.exportJson.addEventListener("click", exportJson);
elements.exportReport.addEventListener("click", exportReport);
elements.timelineTrack.addEventListener("pointerdown", handleTimelinePointerDown);
window.addEventListener("pointermove", handleTimelinePointerMove);
window.addEventListener("pointerup", handleRangePointerUp);
elements.canvas.addEventListener("click", selectNoteAtPointer);
elements.canvas.addEventListener("pointerdown", handleRollPointerDown);
elements.canvas.addEventListener("pointermove", handleRollPointerMove);
elements.canvas.addEventListener("wheel", handleRollWheel, { passive: false });
elements.pitchDown.addEventListener("click", () => editSelected((arrangement, noteId) => transposeArrangementNote(arrangement, noteId, -1)));
elements.pitchUp.addEventListener("click", () => editSelected((arrangement, noteId) => transposeArrangementNote(arrangement, noteId, 1)));
elements.timeBack.addEventListener("click", () => editSelected((arrangement, noteId) => moveArrangementNote(arrangement, noteId, -0.25)));
elements.timeForward.addEventListener("click", () => editSelected((arrangement, noteId) => moveArrangementNote(arrangement, noteId, 0.25)));
elements.shorter.addEventListener("click", () => editSelected((arrangement, noteId) => resizeArrangementNote(arrangement, noteId, -0.25)));
elements.longer.addEventListener("click", () => editSelected((arrangement, noteId) => resizeArrangementNote(arrangement, noteId, 0.25)));
elements.deleteNote.addEventListener("click", deleteSelected);
elements.undo.addEventListener("click", undoEdit);
elements.resetProgress.addEventListener("click", resetProgress);
elements.latencyButton.addEventListener("click", toggleLatencyCalibration);
elements.nextLowConfidence.addEventListener("click", selectNextLowConfidence);
elements.nextLowChord.addEventListener("click", selectNextLowChord);
elements.acceptNote.addEventListener("click", acceptSelectedNote);
elements.acceptChord.addEventListener("click", acceptSelectedChord);
elements.acceptAllNotes.addEventListener("click", acceptAllNotes);
elements.acceptAllChords.addEventListener("click", acceptAllChords);
elements.muteChord.addEventListener("click", muteSelectedChord);
elements.applyChord.addEventListener("click", applySelectedChordEdit);
elements.runAudioUpload.addEventListener("click", runSelectedAudioFile);
elements.copyAudioCommand.addEventListener("click", copyAudioCommand);
elements.focusChunk.addEventListener("click", selectTutorFocus);
elements.saveProject.addEventListener("click", handleSaveProject);
elements.loadProject.addEventListener("click", handleOpenProjectDialog);
elements.projectDialogClose.addEventListener("click", () => elements.projectDialog.close());
window.addEventListener("keydown", handleComputerKeyDown);
window.addEventListener("keyup", handleComputerKeyUp);

async function handleFile(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  try {
    const buffer = await file.arrayBuffer();
    loadMidiBuffer(buffer, file.name);
  } catch (error) {
    elements.songMeta.textContent = error.message;
  }
}

function loadDemoSong() {
  try {
    elements.songMeta.textContent = "Загружаю demo song...";
    loadMidiBuffer(createDemoMidi().buffer, "beginner-demo.mid");
  } catch (error) {
    console.error(error);
    elements.songMeta.textContent = `Demo Song error: ${error.message}`;
  }
}

function loadMidiBuffer(buffer, fileName) {
  resetBarSelection();
  state.song = parseMidi(buffer, fileName);
  state.baseHarmony = analyzeHarmony(state.song);
  state.harmony = state.baseHarmony;
  state.audioJob = null;
  updateAudioJobUi();
  rebuildArrangement();
}

async function handleAudioJobFile(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  try {
    loadAudioJobText(await file.text());
  } catch (error) {
    elements.songMeta.textContent = error.message;
  }
}

function openAudioImportDialog() {
  resetAudioImportModal();
  elements.audioImportDialog.showModal();
  elements.youtubeUrlInput.focus();
}

function closeAudioImportDialog() {
  stopAudioImportPolling();
  elements.audioImportDialog.close();
}

async function cancelAudioImport() {
  if (state.audioImportJobId) {
    try {
      await cancelAudioImportJob(state.audioImportJobId);
    } catch {
      // The job may already be complete or the backend may be unavailable.
    }
  }
  closeAudioImportDialog();
}

function resetAudioImportModal() {
  stopAudioImportPolling();
  state.audioImportJobId = null;
  state.audioImportFile = null;
  state.audioImportSource = "youtube";
  elements.youtubeUrlInput.value = "";
  elements.audioUploadInput.value = "";
  elements.audioDropzoneText.textContent = "Drop audio here or choose a file";
  elements.audioImportProgress.hidden = true;
  elements.audioImportError.hidden = true;
  elements.audioImportSuccess.hidden = true;
  elements.audioImportProgressBar.style.width = "0%";
  elements.audioImportStatus.textContent = "Waiting for input";
  elements.audioImportGenerate.disabled = true;
  elements.audioImportGenerate.textContent = "Generate MIDI";
  setAudioImportSource("youtube");
}

function setAudioImportSource(source) {
  state.audioImportSource = source;
  const isYoutube = source === "youtube";
  elements.audioImportYoutubeTab.classList.toggle("active", isYoutube);
  elements.audioImportFileTab.classList.toggle("active", !isYoutube);
  elements.youtubeImportPanel.hidden = !isYoutube;
  elements.audioDropzone.hidden = isYoutube;
  if (isYoutube) {
    state.audioImportFile = null;
    elements.audioUploadInput.value = "";
    elements.audioDropzoneText.textContent = "Drop audio here or choose a file";
  } else {
    elements.youtubeUrlInput.value = "";
  }
  updateAudioImportForm();
}

function handleAudioImportFile(event) {
  const file = event.target.files?.[0] ?? null;
  setAudioImportFile(file);
}

function handleAudioDropOver(event) {
  event.preventDefault();
}

function handleAudioDrop(event) {
  event.preventDefault();
  const file = event.dataTransfer?.files?.[0] ?? null;
  if (file) {
    setAudioImportSource("file");
    setAudioImportFile(file);
  }
}

function setAudioImportFile(file) {
  state.audioImportFile = file;
  elements.audioDropzoneText.textContent = file ? file.name : "Drop audio here or choose a file";
  updateAudioImportForm();
}

function updateAudioImportForm() {
  const url = state.audioImportSource === "youtube" ? elements.youtubeUrlInput.value.trim() : "";
  const file = state.audioImportSource === "file" ? state.audioImportFile : null;
  const error = validateAudioImportInput({ url, file });
  elements.audioImportGenerate.disabled = Boolean(error);
  elements.audioImportError.hidden = true;
}

async function generateAudioImport() {
  const url = state.audioImportSource === "youtube" ? elements.youtubeUrlInput.value.trim() : "";
  const file = state.audioImportSource === "file" ? state.audioImportFile : null;
  const error = validateAudioImportInput({ url, file });
  if (error) {
    showAudioImportError(error);
    return;
  }

  elements.audioImportGenerate.disabled = true;
  elements.audioImportGenerate.textContent = "Generating...";
  setAudioImportProgress({ stage: "queued", progress: 0, message: "Waiting for input" });
  elements.audioImportProgress.hidden = false;
  elements.audioImportSuccess.hidden = true;
  elements.audioImportError.hidden = true;
  try {
    const created = await createAudioImportJob({ url, file });
    state.audioImportJobId = created.jobId;
    pollAudioImportJob(created.jobId);
  } catch (err) {
    showAudioImportError(err.message);
    elements.audioImportGenerate.textContent = "Generate MIDI";
    updateAudioImportForm();
  }
}

function pollAudioImportJob(jobId) {
  stopAudioImportPolling();
  checkAudioImportJob(jobId);
  state.audioImportPollTimer = setInterval(() => checkAudioImportJob(jobId), 1200);
}

async function checkAudioImportJob(jobId) {
  try {
    const status = await getAudioImportStatus(jobId);
    setAudioImportProgress(status);
    if (status.status === "completed") {
      stopAudioImportPolling();
      const result = await getAudioImportResult(jobId);
      loadAudioImportResult(result);
      elements.audioImportSuccess.hidden = false;
      elements.audioImportGenerate.textContent = "Generate MIDI";
      elements.audioImportDialog.close();
    } else if (status.status === "failed" || status.status === "cancelled") {
      stopAudioImportPolling();
      showAudioImportError(status.error || status.message || "Transcription failed.");
      elements.audioImportGenerate.textContent = "Generate MIDI";
      updateAudioImportForm();
    }
  } catch (err) {
    stopAudioImportPolling();
    showAudioImportError(err.message || "Backend timeout.");
    elements.audioImportGenerate.textContent = "Generate MIDI";
    updateAudioImportForm();
  }
}

function stopAudioImportPolling() {
  if (state.audioImportPollTimer) {
    clearInterval(state.audioImportPollTimer);
    state.audioImportPollTimer = null;
  }
}

function setAudioImportProgress(status) {
  const progress = Math.max(0, Math.min(100, Number(status.progress) || 0));
  elements.audioImportProgress.hidden = false;
  elements.audioImportProgressBar.style.width = `${progress}%`;
  elements.audioImportStatus.textContent = status.message || audioImportStageLabel(status.stage);
}

function showAudioImportError(message) {
  elements.audioImportError.textContent = message;
  elements.audioImportError.hidden = false;
  elements.audioImportProgress.hidden = true;
}

function loadAudioImportResult(result) {
  const song = timelineTrackToSong(result.timelineTrack);
  stopPlayback();
  resetBarSelection();
  state.song = song;
  state.baseHarmony = analyzeHarmony(song);
  state.harmony = state.baseHarmony;
  state.audioJob = null;
  state.audioImportJobId = result.jobId;
  updateAudioJobUi();
  rebuildArrangement();
  elements.songMeta.textContent = `${song.title} · MIDI track generated`;
  elements.inputStatus.textContent = "MIDI track generated from audio import.";
}

async function runSelectedAudioFile() {
  if (!state.audioImportFile) {
    return;
  }
  const plan = createAudioPipelineCommand(state.audioImportFile.name, {
    realTranscription: elements.realAudioUpload.checked && !elements.mockAudioUpload.checked,
    mockTranscription: elements.mockAudioUpload.checked,
  });
  elements.audioCommandPanel.hidden = false;
  elements.audioCommandText.textContent = plan.command;
  elements.runAudioUpload.disabled = true;
  elements.audioJobStatus.textContent = "Audio upload: запускаю local worker...";
  elements.audioCommandStatus.textContent = `Uploading ${state.audioImportFile.name} to local audio API.`;
  try {
    const response = await uploadAudioJob(state.audioImportFile, {
      realTranscription: elements.realAudioUpload.checked && !elements.mockAudioUpload.checked,
      mockTranscription: elements.mockAudioUpload.checked,
    });
    if (response.job?.jobId && response.job?.status === "pending") {
      // Async job — start polling
      pollAudioJob(response.job.jobId);
    } else if (response.job) {
      // Sync job — load immediately
      loadAudioJob(response.job);
      elements.audioCommandStatus.textContent = `Audio job создан: ${response.jobPath}.`;
    }
  } catch (error) {
    elements.audioJobStatus.textContent = "Local audio API недоступен. Используй команду ниже.";
    elements.audioCommandStatus.textContent = `${error.message}. Run this from project root, then load ${plan.output} via Audio Job.`;
  } finally {
    elements.runAudioUpload.disabled = false;
  }
}

async function uploadAudioJob(file, options = {}) {
  const body = new FormData();
  body.append("audio", file);
  body.append("realTranscription", options.realTranscription ? "1" : "0");
  body.append("mockTranscription", options.mockTranscription ? "1" : "0");
  const response = await fetch("/api/audio-jobs", {
    method: "POST",
    body,
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Local audio API returned HTTP ${response.status}`);
  }
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error ?? `Local audio API returned HTTP ${response.status}`);
  }
  return payload;
}

// ---------------------------------------------------------------------------
// Async audio job polling
// ---------------------------------------------------------------------------

async function pollAudioJob(jobId) {
  elements.audioJobStatus.textContent = `Audio job: ${jobId} — pending...`;
  elements.audioCommandStatus.textContent = "Transcription running in background. Polling...";
  state._pollTimer = setInterval(async () => {
    try {
      const res = await fetch(`/api/audio-jobs/${encodeURIComponent(jobId)}`);
      const data = await res.json();
      if (!data.ok) return;

      if (data.status === "complete" && data.job) {
        clearInterval(state._pollTimer);
        state._pollTimer = null;
        loadAudioJob(data.job);
        elements.audioCommandStatus.textContent = `Transcription complete: ${data.jobPath || jobId}`;
        elements.audioJobStatus.textContent = `Audio job: ${jobId} — complete ✓`;
      } else if (data.status === "failed") {
        clearInterval(state._pollTimer);
        state._pollTimer = null;
        elements.audioJobStatus.textContent = `Audio job failed: ${data.error || "unknown error"}`;
        elements.audioCommandStatus.textContent = "Transcription failed. Check server logs.";
        elements.runAudioUpload.disabled = false;
      } else {
        // pending or processing
        elements.audioJobStatus.textContent = `Audio job: ${jobId} — ${data.status}...`;
      }
    } catch {
      // Keep polling
    }
  }, 2000);
}

async function copyAudioCommand() {
  const command = elements.audioCommandText.textContent;
  if (!command) {
    return;
  }
  try {
    await navigator.clipboard.writeText(command);
    elements.audioCommandStatus.textContent = "Command copied. Запусти ее в терминале проекта и загрузи созданный JSON через Audio Job.";
  } catch {
    elements.audioCommandStatus.textContent = "Не удалось скопировать автоматически. Выдели команду вручную.";
  }
}

function loadMockAudioJob() {
  try {
    elements.songMeta.textContent = "Загружаю mock audio job...";
    loadAudioJob(createMockAudioJob());
  } catch (error) {
    console.error(error);
    elements.songMeta.textContent = `Mock Audio error: ${error.message}`;
  }
}

function loadAudioJob(job) {
  loadAudioJobText(JSON.stringify(job));
}

function loadAudioJobText(text) {
  const parsed = parseAudioJob(text);
  resetBarSelection();
  state.audioJob = parsed.job;
  state.song = parsed.song;
  state.baseHarmony = parsed.harmony.chords.length > 0 ? parsed.harmony : analyzeHarmony(parsed.song);
  state.harmony = state.baseHarmony;
  updateAudioJobUi();
  if (!audioJobIsArrangable(parsed)) {
    stopPlayback();
    state.arrangement = null;
    state.song = null;
    elements.songMeta.textContent = "Audio job загружен, но draft пустой: нужны Demucs/transcription модели.";
    disableSongControls();
    drawEmpty();
    return;
  }
  rebuildArrangement();
}

async function handleArrangementFile(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  try {
    const parsed = parseArrangementFile(await file.text());
    stopPlayback();
    resetBarSelection();
    state.song = parsed.song;
    state.baseHarmony = parsed.harmony;
    state.harmony = parsed.harmony;
    state.audioJob = null;
    state.arrangement = parsed.arrangement;
    state.beatAtStart = 0;
    state.selectedNoteId = null;
    state.selectedChordKey = null;
    state.undoStack = [];
    state.progressKey = makeProgressKey(state.song, state.arrangement);
    state.progress = loadProgress(localStorage, state.progressKey);
    state.evaluation = createEvaluationSession();
    state.stats = { hits: 0, misses: 0, extras: 0 };
    updateAudioJobUi();
    updateUi();
    draw();
  } catch (error) {
    elements.songMeta.textContent = error.message;
  }
}

function rebuildArrangement(options = {}) {
  if (!state.song) {
    return;
  }
  const transposeSemitones = selectedTransposeSemitones();
  state.harmony = transposeHarmony(state.baseHarmony, transposeSemitones);
  stopPlayback();
  const baseArrangement = createFaithfulArrangement(state.song);
  state.arrangement = transposeArrangement(baseArrangement, transposeSemitones);
  state.beatAtStart = 0;
  state.selectedNoteId = null;
  if (!options.keepSelectedChord) {
    state.selectedChordKey = null;
  }
  state.undoStack = [];
  state.progressKey = makeProgressKey(state.song, state.arrangement);
  state.progress = loadProgress(localStorage, state.progressKey);
  state.evaluation = createEvaluationSession();
  state.stats = { hits: 0, misses: 0, extras: 0 };
  updateUi();
  draw();
}

function resetBarSelection() {
  const restoreChunk = state.previousChunkSelection;
  state.barSelection = null;
  state.barDrag = null;
  state.previousChunkSelection = null;
  elements.timelineSelection?.classList.remove("active");
  const barOption = elements.chunkSelect.querySelector('option[value="__bars__"]');
  barOption?.remove();
  if (elements.chunkSelect.value === "__bars__") {
    const restoreOption = restoreChunk
      ? elements.chunkSelect.querySelector(`option[value="${restoreChunk}"]`)
      : null;
    const nextValue =
      restoreOption?.value ??
      elements.chunkSelect.querySelector('option[value="__full__"]')?.value ??
      elements.chunkSelect.querySelector('option[value^="chunk-"]')?.value ??
      "";
    if (nextValue) {
      elements.chunkSelect.value = nextValue;
    }
  }
  if (elements.timelineBars) {
    elements.timelineBars.dataset.barCount = "";
    elements.timelineBars.dataset.endBeat = "";
  }
}

function updateUi() {
  const { song, arrangement } = state;
  elements.songMeta.textContent = `${song.title} · ${Math.round(song.durationBeats)} beats · ${song.tracks.length} tracks`;
  elements.play.disabled = false;
  elements.stop.disabled = false;
  elements.chunkSelect.disabled = false;
  elements.exportMidi.disabled = false;
  elements.openNeothesia.disabled = false;
  elements.exportJson.disabled = false;
  elements.exportReport.disabled = false;
  elements.saveProject.disabled = false;
  updateTimelineUi();
  const currentChunkId = elements.chunkSelect.value;
  elements.chunkSelect.innerHTML = "";
  // "Full song" option
  const fullOption = document.createElement("option");
  fullOption.value = "__full__";
  fullOption.textContent = `Full song · ${Math.round(state.song.durationBeats)} beats`;
  elements.chunkSelect.append(fullOption);
  if (state.barSelection) {
    const barOption = document.createElement("option");
    barOption.value = "__bars__";
    barOption.textContent = barSelectionLabel(state.barSelection, songBeatsPerBar());
    elements.chunkSelect.append(barOption);
  }
  for (const chunk of arrangement.practiceChunks) {
    const option = document.createElement("option");
    option.value = chunk.id;
    option.textContent = chunkLabel(chunk, state.progress);
    elements.chunkSelect.append(option);
  }
  if (currentChunkId && (
    currentChunkId === "__full__" ||
    currentChunkId === "__bars__" && state.barSelection ||
    arrangement.practiceChunks.some((chunk) => chunk.id === currentChunkId)
  )) {
    elements.chunkSelect.value = currentChunkId;
  } else if (state.barSelection) {
    elements.chunkSelect.value = "__bars__";
  }
  elements.rightCount.textContent = arrangement.rightHand.length;
  elements.leftCount.textContent = arrangement.leftHand.length;
  elements.chunkCount.textContent = arrangement.practiceChunks.length;
  elements.difficultyScore.textContent = `${arrangement.summary?.estimatedDifficulty ?? 0}/100`;
  elements.transposeValue.textContent = formatSemitones(arrangement.summary?.transposeSemitones ?? 0);
  updateHarmonyUi();
  updateStats();
  updateEditor();
  updateProgressUi();
  updateReviewUi();
  updateTutorUi();
  updateAudioPreview();
}

function disableSongControls() {
  elements.play.disabled = true;
  elements.stop.disabled = true;
  elements.chunkSelect.disabled = true;
  elements.exportMidi.disabled = true;
  elements.openNeothesia.disabled = true;
  elements.exportJson.disabled = true;
  elements.exportReport.disabled = true;
  elements.saveProject.disabled = true;
  elements.timelineSlider.disabled = true;
  elements.timelineSlider.value = "0";
  elements.timelineSlider.max = "0";
  elements.timelineValue.textContent = "0 / 0 beat";
  elements.timelineTrack.classList.add("disabled");
  elements.timelineBars.innerHTML = "";
  elements.timelineSelection.classList.remove("active");
  elements.rightCount.textContent = "0";
  elements.leftCount.textContent = "0";
  elements.chunkCount.textContent = "0";
  elements.difficultyScore.textContent = "0";
}

async function startPlayback() {
  if (!state.arrangement || state.playing) {
    return;
  }
  if (state.paused) {
    resumePlayback();
    return;
  }
  state.currentRepeat = 1;
  state.repeatCount = normalizeRepeatCount(loopEnabled() ? "infinite" : 1);
  await beginChunkAttempt();
}

function togglePlayback() {
  if (state.playing) {
    togglePause();
    return;
  }
  startPlayback();
}

function toggleLoop() {
  setLoopEnabled(!loopEnabled());
}

function loopEnabled() {
  return elements.loopSelect.getAttribute("aria-pressed") === "true";
}

function setLoopEnabled(enabled) {
  elements.loopSelect.setAttribute("aria-pressed", enabled ? "true" : "false");
}

function handleTempoInput() {
  setTempoPercent(Number(elements.tempoSlider.value), { preservePlaybackPosition: true });
}

function setTempoPercent(value, options = {}) {
  const wasPlaying = state.playing && !state.paused;
  const now = performance.now();
  const isCountingIn = wasPlaying && now < state.countInUntil;
  const beatBeforeTempoChange = options.preservePlaybackPosition && wasPlaying && !isCountingIn
    ? currentBeat()
    : state.beatAtStart;
  const min = Number(elements.tempoSlider.min);
  const max = Number(elements.tempoSlider.max);
  state.tempoPercent = Math.min(max, Math.max(min, Number(value) || min));
  elements.tempoSlider.value = String(state.tempoPercent);
  elements.tempoValue.textContent = `${state.tempoPercent}%`;

  if (options.preservePlaybackPosition && wasPlaying) {
    state.beatAtStart = beatBeforeTempoChange;
    if (now < state.countInUntil) {
      state.startedAt = state.countInUntil;
    } else {
      state.startedAt = now;
      state.countInUntil = now;
    }
  }

  updateTimelineUi();
  scheduleDraw();
}

async function beginChunkAttempt() {
  const chunk = selectedChunk();
  const startBeat = elements.chunkSelect.value === "__full__" ? clampBeat(state.beatAtStart, songEndBeat()) : chunk.startBeat;
  audio.resume().catch(() => {
    elements.inputStatus.textContent = "Audio: нажми Play еще раз, если браузер заблокировал звук.";
  });
  state.playing = true;
  state.paused = false;
  state.pausedBeat = 0;
  state.scheduledNotes.clear();
  state.lastPlaybackBeat = startBeat - 0.001;
  state.judgedNotes.clear();
  state.evaluation = createEvaluationSession();
  state.lastMetronomeBeat = null;
  state.stats = { hits: 0, misses: 0, extras: 0 };
  state.beatAtStart = startBeat;
  state.waitBeat = startBeat;
  const countInMs = elements.countInToggle.checked ? secondsPerBeat() * 4 * 1000 : 0;
  state.countInUntil = performance.now() + countInMs;
  state.startedAt = state.countInUntil;
  const status = loopStatus(state.currentRepeat, state.repeatCount);
  const hands = handModeLabel(elements.handModeSelect.value);
  elements.practiceSummary.textContent = countInMs > 0 ? `${status} · ${hands} · Count-in...` : `${status} · ${hands} · Играем.`;
  updatePlaybackButtons();
  scheduleLoop();
}

function handleTimelinePointerDown(event) {
  if (!state.arrangement || event.button !== 0) {
    return;
  }
  event.preventDefault();
  const barIndex = barIndexFromTimelineX(event.clientX);
  state.barDrag = { source: "timeline", anchorBar: barIndex };
  selectBarRange(barIndex, barIndex);
  elements.timelineTrack.setPointerCapture?.(event.pointerId);
}

function handleTimelinePointerMove(event) {
  if (!state.barDrag || state.barDrag.source !== "timeline") {
    return;
  }
  selectBarRange(state.barDrag.anchorBar, barIndexFromTimelineX(event.clientX));
}

function handleRangePointerUp() {
  if (!state.barDrag) {
    return;
  }
  state.barDrag = null;
}

function handleRollWheel(event) {
  if (!state.arrangement) {
    return;
  }
  event.preventDefault();
  const step = event.shiftKey ? 4 : 1;
  seekToBeat(state.beatAtStart + Math.sign(event.deltaY) * step, { selectFullSong: true });
}

function seekToBeat(beat, options = {}) {
  if (!state.arrangement) {
    return;
  }
  const nextBeat = clampBeat(beat, songEndBeat());
  state.beatAtStart = nextBeat;
  state.waitBeat = nextBeat;
  state.pausedBeat = state.paused ? nextBeat : 0;
  state.selectedNoteId = null;

  // Suppress the chunkSelect change handler so it doesn't reset beatAtStart
  state._seekInProgress = true;
  try {
    if (options.selectFullSong && elements.chunkSelect.value !== "__full__") {
      elements.chunkSelect.value = "__full__";
    }
  } finally {
    state._seekInProgress = false;
  }

  if (state.playing) {
    state.startedAt = performance.now();
    state.countInUntil = performance.now();
    state.scheduledNotes.clear();
    state.lastPlaybackBeat = nextBeat - 0.001;
    state.judgedNotes.clear();
    state.lastMetronomeBeat = null;
  }
  updateHarmonyUi();
  updateProgressUi();
  updateTimelineUi();
  updateEditor();
  scheduleDraw();
}

function stopPlayback() {
  state.playing = false;
  state.paused = false;
  state.pausedBeat = 0;
  state.beatAtStart = 0;
  state.waitBeat = 0;
  cancelAnimationFrame(state.animation);
  state.activePitches.clear();
  state.activeComputerKeys.clear();
  state.scheduledNotes.clear();
  state.lastPlaybackBeat = null;
  state.judgedNotes.clear();
  state.evaluation = createEvaluationSession();
  state.lastMetronomeBeat = null;
  state.currentRepeat = 1;
  state.repeatCount = 1;
  if (state.latency.active) {
    state.latency = cancelLatencyCalibration(state.latency);
    updateLatencyUi();
  }
  resetBarSelection();
  updateTimelineUi(0);
  updatePlaybackButtons();
  updateKeyboard();
  draw();
}

function togglePause() {
  if (!state.playing || state.paused) {
    return;
  }
  state.paused = true;
  state.pausedBeat = currentBeat();
  state.playing = false;
  cancelAnimationFrame(state.animation);
  state.activePitches.clear();
  state.activeComputerKeys.clear();
  elements.practiceSummary.textContent = "⏸ Пауза. Нажми Play, чтобы продолжить.";
  updatePlaybackButtons();
  updateKeyboard();
  draw();
}

function resumePlayback() {
  state.playing = true;
  state.startedAt = performance.now();
  state.beatAtStart = state.pausedBeat;
  state.countInUntil = performance.now();
  state.lastPlaybackBeat = state.beatAtStart - 0.001;
  state.paused = false;
  state.pausedBeat = 0;
  const status = loopStatus(state.currentRepeat, state.repeatCount);
  const hands = handModeLabel(elements.handModeSelect.value);
  elements.practiceSummary.textContent = `${status} · ${hands} · Играем.`;
  updatePlaybackButtons();
  scheduleLoop();
}

function updatePlaybackButtons() {
  elements.play.disabled = !state.arrangement;
  const pausedOrStopped = !state.playing;
  const icon = elements.play.querySelector(".transportIcon");
  icon.className = `transportIcon ${pausedOrStopped ? "playIcon" : "pauseIcon"}`;
  elements.play.setAttribute("aria-label", pausedOrStopped ? "Play" : "Pause");
  elements.play.title = pausedOrStopped ? "Play" : "Pause";
}

function scheduleLoop() {
  draw();
  if (!state.playing) {
    return;
  }
  const beat = currentBeat();
  updateTimelineUi(beat);
  const chunk = selectedChunk();
  playMetronome(beat);
  playDueNotes(beat);
  if (elements.modeSelect.value === "practice") {
    markMisses(beat);
  }
  if (beat >= chunk.endBeat) {
    state.playing = false;
    const continueLoop = finishPractice();
    draw();
    if (continueLoop) {
      state.currentRepeat += 1;
      beginChunkAttempt();  // fire-and-forget async: ok, sets state.playing=true
    } else {
      updatePlaybackButtons();
    }
    return;
  }
  state.animation = requestAnimationFrame(scheduleLoop);
}

function playDueNotes(beat) {
  if (elements.modeSelect.value !== "demo" || performance.now() < state.countInUntil) {
    return;
  }
  const dueNotes = notesDueSince(visibleNotes(), state.lastPlaybackBeat, beat, state.scheduledNotes);
  for (const note of dueNotes) {
    state.scheduledNotes.add(note.id);
    audio.playNote(note.pitch, note.durationBeats * secondsPerBeat(), note.velocity);
    flashKey(note.pitch);
  }
  state.lastPlaybackBeat = beat;
}

function markMisses(beat) {
  if (performance.now() < state.countInUntil) {
    return;
  }
  const missed = judgeMisses(state.evaluation, visibleNotes(), beat);
  if (missed.length > 0) {
    syncEvaluationState();
    updateStats();
  }
}

function currentBeat() {
  if (!state.playing) {
    return state.beatAtStart;
  }
  if (elements.modeSelect.value === "wait") {
    return state.waitBeat;
  }
  const now = performance.now();
  if (now < state.countInUntil) {
    return state.beatAtStart - (state.countInUntil - now) / 1000 / secondsPerBeat();
  }
  const elapsedSec = (now - state.startedAt) / 1000;
  return state.beatAtStart + elapsedSec / secondsPerBeat();
}

function secondsPerBeat() {
  const bpm = state.song?.tempoEvents?.[0]?.bpm || 120;
  const scale = state.tempoPercent / 100;
  return 60 / (bpm * scale);
}

function selectedChunk() {
  if (elements.chunkSelect.value === "__bars__" && state.barSelection) {
    return state.barSelection;
  }
  if (elements.chunkSelect.value === "__full__") {
    const dur = songEndBeat() || 16;
    return { id: "__full__", startBeat: 0, endBeat: dur };
  }
  const chunks = state.arrangement?.practiceChunks ?? [{ startBeat: 0, endBeat: 16 }];
  return chunks.find((chunk) => chunk.id === elements.chunkSelect.value) ?? chunks[0];
}

function selectBarRange(startBar, endBar) {
  if (!state.arrangement) {
    return;
  }
  if (elements.chunkSelect.value !== "__bars__") {
    state.previousChunkSelection = elements.chunkSelect.value;
  }
  const beatsPerBar = songBeatsPerBar();
  const maxBar = Math.max(0, Math.ceil(songEndBeat() / beatsPerBar) - 1);
  const firstBar = Math.max(0, Math.min(maxBar, Math.min(startBar, endBar)));
  const lastBar = Math.max(0, Math.min(maxBar, Math.max(startBar, endBar)));
  const startBeat = firstBar * beatsPerBar;
  const endBeat = Math.min(songEndBeat(), (lastBar + 1) * beatsPerBar);
  state.barSelection = {
    id: "__bars__",
    name: barSelectionLabel({ startBeat, endBeat }, beatsPerBar),
    startBeat,
    endBeat,
    startBar: firstBar,
    endBar: lastBar,
  };
  state.beatAtStart = startBeat;
  state.waitBeat = startBeat;
  state.selectedNoteId = null;
  ensureBarOption();
  elements.chunkSelect.value = "__bars__";
  if (state.playing) {
    state.startedAt = performance.now();
    state.countInUntil = performance.now();
    state.scheduledNotes.clear();
    state.lastPlaybackBeat = startBeat - 0.001;
    state.judgedNotes.clear();
    state.lastMetronomeBeat = null;
  }
  updateHarmonyUi();
  updateProgressUi();
  updateTimelineUi();
  updateEditor();
  scheduleDraw();
}

function ensureBarOption() {
  if (!state.barSelection || elements.chunkSelect.querySelector('option[value="__bars__"]')) {
    const option = elements.chunkSelect.querySelector('option[value="__bars__"]');
    if (option) {
      option.textContent = barSelectionLabel(state.barSelection, songBeatsPerBar());
    }
    return;
  }
  const option = document.createElement("option");
  option.value = "__bars__";
  option.textContent = barSelectionLabel(state.barSelection, songBeatsPerBar());
  const firstChunk = elements.chunkSelect.querySelector('option[value^="chunk-"]');
  elements.chunkSelect.insertBefore(option, firstChunk);
}

function songBeatsPerBar() {
  return state.song?.timeSignature?.numerator || 4;
}

function barIndexFromTimelineX(clientX) {
  const rect = elements.timelineTrack.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  const beatsPerBar = songBeatsPerBar();
  const barCount = Math.max(1, Math.ceil(songEndBeat() / beatsPerBar));
  return Math.min(barCount - 1, Math.floor(ratio * barCount));
}

function songEndBeat() {
  return Math.max(0, state.song?.durationBeats ?? state.arrangement?.summary?.durationBeats ?? 0);
}

function updateTimelineUi(beatOverride = null) {
  if (!state.arrangement) {
    elements.timelineSlider.disabled = true;
    elements.timelineSlider.max = "0";
    elements.timelineSlider.value = "0";
    elements.timelineValue.textContent = "0 / 0 beat";
    return;
  }
  const endBeat = songEndBeat();
  const beat = clampBeat(beatOverride ?? currentBeat(), endBeat);
  elements.timelineSlider.disabled = false;
  elements.timelineTrack.classList.remove("disabled");
  elements.timelineSlider.max = String(Math.max(0, endBeat));
  elements.timelineSlider.step = String(timelineStep(endBeat));
  elements.timelineSlider.value = String(beat);
  elements.timelineValue.textContent = `${formatBeat(beat)} / ${formatBeat(endBeat)} beat`;
  renderTimelineBars();
  renderTimelineSelection();
}

function renderTimelineBars() {
  const endBeat = songEndBeat();
  const beatsPerBar = songBeatsPerBar();
  const barCount = Math.max(1, Math.ceil(endBeat / beatsPerBar));
  if (elements.timelineBars.dataset.barCount === String(barCount) && elements.timelineBars.dataset.endBeat === String(endBeat)) {
    return;
  }
  elements.timelineBars.dataset.barCount = String(barCount);
  elements.timelineBars.dataset.endBeat = String(endBeat);
  elements.timelineBars.innerHTML = "";
  for (let bar = 0; bar <= barCount; bar += 1) {
    const tick = document.createElement("span");
    tick.className = `timelineBarTick ${bar % 4 === 0 ? "strong" : ""}`;
    tick.style.left = `${(bar / barCount) * 100}%`;
    elements.timelineBars.append(tick);
  }
}

function renderTimelineSelection() {
  const selection = state.barSelection;
  const endBeat = songEndBeat();
  if (!selection || endBeat <= 0) {
    elements.timelineSelection.classList.remove("active");
    return;
  }
  const left = Math.max(0, Math.min(100, selection.startBeat / endBeat * 100));
  const right = Math.max(left, Math.min(100, selection.endBeat / endBeat * 100));
  elements.timelineSelection.style.left = `${left}%`;
  elements.timelineSelection.style.width = `${Math.max(0.4, right - left)}%`;
  elements.timelineSelection.classList.add("active");
}

function visibleNotes() {
  if (!state.arrangement) {
    return [];
  }
  const chunk = selectedChunk();
  return notesForHandMode(state.arrangement, elements.handModeSelect.value)
    .filter((note) => note.startBeat >= chunk.startBeat && note.startBeat < chunk.endBeat);
}

function visibleRollNotes(nowBeat = currentBeat()) {
  const fromBeat = Math.max(0, nowBeat - 1);
  const toBeat = nowBeat + VISIBLE_BEATS + 1;
  const chunk = selectedChunk();
  const rangeStart = Math.max(fromBeat, chunk.startBeat);
  const rangeEnd = Math.min(toBeat, chunk.endBeat);
  if (rangeEnd <= rangeStart) {
    return [];
  }
  if (elements.handModeSelect.value === "right") {
    return notesInBeatRange(state.arrangement.rightHand, rangeStart, rangeEnd);
  }
  if (elements.handModeSelect.value === "left") {
    return notesInBeatRange(state.arrangement.leftHand, rangeStart, rangeEnd);
  }
  return [
    ...notesInBeatRange(state.arrangement.rightHand, rangeStart, rangeEnd),
    ...notesInBeatRange(state.arrangement.leftHand, rangeStart, rangeEnd),
  ];
}

function exportMidi() {
  if (!state.song || !state.arrangement) {
    return;
  }
  const bytes = writeArrangementMidi(state.song, state.arrangement);
  downloadBlob(bytes, `${safeFileName(state.song.title)}-beginner.mid`, "audio/midi");
}

async function openInNeothesia() {
  if (!state.song || !state.arrangement) {
    return;
  }
  const fileName = `${safeFileName(state.song.title)}-beginner.mid`;
  const bytes = writeArrangementMidi(state.song, state.arrangement);
  elements.openNeothesia.disabled = true;
  elements.songMeta.textContent = `Opening ${state.song.title} in Neothesia...`;
  try {
    const result = await openMidiInNeothesia(bytes, fileName);
    elements.songMeta.textContent = result.opened
      ? `${state.song.title} · Opened in Neothesia`
      : `${state.song.title} · MIDI saved for Neothesia: ${result.midiPath}`;
  } catch (error) {
    elements.songMeta.textContent = `Neothesia unavailable: ${error.message}. Use Export MIDI as fallback.`;
  } finally {
    elements.openNeothesia.disabled = false;
  }
}

function exportJson() {
  if (!state.song || !state.arrangement) {
    return;
  }
  const payload = {
    version: 2,
    song: {
      title: state.song.title,
      sourceType: state.song.sourceType,
      format: state.song.format,
      ticksPerBeat: state.song.ticksPerBeat,
      durationBeats: state.song.durationBeats,
      timeSignature: state.song.timeSignature,
      tempoEvents: state.song.tempoEvents,
      key: state.harmony?.key,
      chords: state.harmony?.chords,
    },
    arrangement: state.arrangement,
    review: createPracticeReport(state.song, state.arrangement, state.progress, state.harmony).review,
  };
  downloadBlob(JSON.stringify(payload, null, 2), `${safeFileName(state.song.title)}-arrangement.json`, "application/json");
}

function exportReport() {
  if (!state.song || !state.arrangement) {
    return;
  }
  const report = createPracticeReport(state.song, state.arrangement, state.progress, state.harmony);
  downloadBlob(JSON.stringify(report, null, 2), `${safeFileName(state.song.title)}-practice-report.json`, "application/json");
}

function selectNoteAtPointer(event) {
  if (!state.arrangement) {
    return;
  }
  if (state.skipNextCanvasClick) {
    state.skipNextCanvasClick = false;
    return;
  }
  const rect = elements.canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  const hit = hitTestNote(x, y);
  state.selectedNoteId = hit?.id ?? null;
  if (hit) {
    state.selectedChordKey = null;
  }
  updateEditor();
  draw();
}

function handleRollPointerDown(event) {
  if (!state.arrangement || event.button !== 0) {
    return;
  }
  const point = canvasPoint(event);
  if (hitTestNote(point.x, point.y)) {
    return;
  }
  event.preventDefault();
  const barIndex = barIndexFromRollY(point.y);
  state.barDrag = { source: "roll", anchorBar: barIndex };
  state.skipNextCanvasClick = true;
  selectBarRange(barIndex, barIndex);
  elements.canvas.setPointerCapture?.(event.pointerId);
}

function handleRollPointerMove(event) {
  if (!state.barDrag || state.barDrag.source !== "roll") {
    return;
  }
  event.preventDefault();
  selectBarRange(state.barDrag.anchorBar, barIndexFromRollY(canvasPoint(event).y));
}

function hitTestNote(x, y) {
  const width = elements.canvas.clientWidth;
  const height = elements.canvas.clientHeight;
  const nowBeat = currentBeat();
  updateTimelineUi();
  const pxPerPitch = width / (HIGH_NOTE - LOW_NOTE + 1);
  const pxPerBeat = height / VISIBLE_BEATS;
  const candidates = [...visibleRollNotes(nowBeat)].reverse();

  return candidates.find((note) => {
    const noteY = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height);
    const noteHeight = noteVisualHeight(note, pxPerBeat);
    const noteX = (note.pitch - LOW_NOTE) * pxPerPitch;
    return x >= noteX && x <= noteX + pxPerPitch && y >= noteY - noteHeight && y <= noteY;
  });
}

function barIndexFromRollY(y) {
  const height = elements.canvas.clientHeight;
  const nowBeat = currentBeat();
  const pxPerBeat = height / VISIBLE_BEATS;
  const beat = nowBeat + (playheadY(height) - y) / pxPerBeat;
  const beatsPerBar = songBeatsPerBar();
  const maxBar = Math.max(0, Math.ceil(songEndBeat() / beatsPerBar) - 1);
  return Math.max(0, Math.min(maxBar, Math.floor(beat / beatsPerBar)));
}

function editSelected(operation) {
  if (!state.arrangement || !state.selectedNoteId) {
    return;
  }
  state.undoStack.push(cloneArrangement(state.arrangement));
  state.arrangement = operation(state.arrangement, state.selectedNoteId);
  updateUi();
  draw();
}

function deleteSelected() {
  if (!state.arrangement || !state.selectedNoteId) {
    return;
  }
  state.undoStack.push(cloneArrangement(state.arrangement));
  state.arrangement = deleteArrangementNote(state.arrangement, state.selectedNoteId);
  state.selectedNoteId = null;
  updateUi();
  draw();
}

function undoEdit() {
  const previous = state.undoStack.pop();
  if (!previous) {
    return;
  }
  state.arrangement = previous;
  if (state.selectedNoteId && !findArrangementNote(state.arrangement, state.selectedNoteId)) {
    state.selectedNoteId = null;
  }
  updateUi();
  draw();
}

function downloadBlob(data, fileName, type) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function selectedTransposeSemitones() {
  if (elements.transposeSelect.value === "auto") {
    return recommendTranspose(state.baseHarmony?.key);
  }
  return Number(elements.transposeSelect.value);
}

function toggleSidebar() {
  const collapsed = elements.shell.classList.toggle("sidebarCollapsed");
  elements.toggleSidebar.setAttribute("aria-expanded", String(!collapsed));
  elements.toggleSidebar.textContent = collapsed ? "Show Panel" : "Panel";
  scheduleDraw();
}

function drawEmpty() {
  resizeCanvas();
  const width = elements.canvas.clientWidth;
  const height = elements.canvas.clientHeight;
  ctx.fillStyle = themeColor("--roll-bg", "#15181b");
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = themeColor("--muted", "#a9b1ba");
  ctx.font = "18px system-ui";
  ctx.fillText("Загрузи MIDI-файл, чтобы увидеть падающие ноты.", 32, 48);
}

function scheduleDraw() {
  if (state.pendingDraw !== null) {
    return;
  }
  state.pendingDraw = requestAnimationFrame(() => {
    state.pendingDraw = null;
    draw();
  });
}

function draw() {
  if (!state.arrangement) {
    drawEmpty();
    return;
  }
  resizeCanvas();
  const width = elements.canvas.clientWidth;
  const height = elements.canvas.clientHeight;
  const nowBeat = currentBeat();
  updateTimelineUi(nowBeat);
  const pxPerPitch = width / (HIGH_NOTE - LOW_NOTE + 1);
  const pxPerBeat = height / VISIBLE_BEATS;

  drawRollBackground(width, height);
  ctx.fillRect(0, 0, width, height);
  drawGrid(width, height, pxPerPitch, pxPerBeat, nowBeat);
  drawBarSelection(width, height, pxPerBeat, nowBeat);
  drawCountIn(width, height);

  for (const note of visibleRollNotes(nowBeat)) {
    const y = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height);
    const noteHeight = noteVisualHeight(note, pxPerBeat);
    if (y + noteHeight < -40 || y > height + 80) {
      continue;
    }
    const x = (note.pitch - LOW_NOTE) * pxPerPitch;
    const noteWidth = Math.max(4, pxPerPitch - 2);
    ctx.fillStyle = noteFillStyle(note);
    ctx.shadowColor = note.hand === "left" ? themeColor("--left", "#ff9f1c") : themeColor("--right", "#58c7f3");
    ctx.shadowBlur = 12;
    fillRoundedRect(x + 1, y - noteHeight, noteWidth, noteHeight, 6);
    ctx.shadowBlur = 0;
    drawNoteLabel(note, x + 1, y - noteHeight, noteWidth, noteHeight);
    if (note.id === state.selectedNoteId) {
      ctx.strokeStyle = themeColor("--text", "#eef1f3");
      ctx.lineWidth = 2;
      strokeRoundedRect(x + 1, y - noteHeight, noteWidth, noteHeight, 6);
    }
  }

  ctx.strokeStyle = themeColor("--roll-playhead", "#70d47b");
  ctx.shadowColor = themeColor("--roll-playhead", "#70d47b");
  ctx.shadowBlur = 10;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, playheadY(height));
  ctx.lineTo(width, playheadY(height));
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function drawGrid(width, height, pxPerPitch, pxPerBeat, nowBeat) {
  ctx.strokeStyle = themeColor("--roll-grid", "#242a30");
  ctx.lineWidth = 1;
  for (let pitch = LOW_NOTE; pitch <= HIGH_NOTE; pitch += 1) {
    const x = (pitch - LOW_NOTE) * pxPerPitch;
    const isOctaveC = pitch % 12 === 0;
    ctx.strokeStyle = isOctaveC
      ? colorWithAlpha(themeColor("--text", "#eef1f3"), 0.16)
      : themeColor("--roll-grid", "#242a30");
    ctx.lineWidth = isOctaveC ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }

  ctx.strokeStyle = themeColor("--roll-line", "#343c44");
  const firstBeat = Math.floor(nowBeat);
  for (let beat = firstBeat; beat < firstBeat + VISIBLE_BEATS + 2; beat += 1) {
    const y = beatToRollY(beat, nowBeat, pxPerBeat, height);
    const isBar = beat % songBeatsPerBar() === 0;
    ctx.strokeStyle = isBar ? themeColor("--roll-bar", "#4a5661") : themeColor("--roll-line", "#343c44");
    ctx.lineWidth = isBar ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function drawBarSelection(width, height, pxPerBeat, nowBeat) {
  const selection = state.barSelection;
  if (!selection) {
    return;
  }
  const top = beatToRollY(selection.endBeat, nowBeat, pxPerBeat, height);
  const bottom = beatToRollY(selection.startBeat, nowBeat, pxPerBeat, height);
  const y = Math.max(0, Math.min(top, bottom));
  const h = Math.min(height, Math.max(top, bottom)) - y;
  if (h <= 0) {
    return;
  }
  ctx.fillStyle = themeColor("--roll-selection", "rgba(112, 212, 123, 0.1)");
  ctx.fillRect(0, y, width, h);
  ctx.strokeStyle = themeColor("--roll-selection-line", "rgba(112, 212, 123, 0.72)");
  ctx.lineWidth = 2;
  ctx.strokeRect(0, y, width, h);
}

function resizeCanvas() {
  const rect = elements.canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.floor(rect.width * ratio));
  const height = Math.max(1, Math.floor(rect.height * ratio));
  if (state.canvasSize.width !== width || state.canvasSize.height !== height || state.canvasSize.ratio !== ratio) {
    elements.canvas.width = width;
    elements.canvas.height = height;
    state.canvasSize = { width, height, ratio };
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function noteFillStyle(note) {
  const alpha = velocityAlpha(note.velocity);
  const color = note.hand === "left" ? themeRgb("--left", [255, 159, 28]) : themeRgb("--right", [88, 199, 243]);
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

function drawNoteLabel(note, x, y, width, height) {
  if (width < 8 || height < 20) {
    return;
  }
  const label = pitchName(note.pitch);
  const fontSize = Math.max(9, Math.min(12, width - 2));
  ctx.save();
  ctx.translate(x + width / 2, y + height - 4);
  ctx.font = `700 ${fontSize}px system-ui`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = "rgba(5, 7, 10, 0.52)";
  const labelWidth = Math.min(width - 4, ctx.measureText(label).width + 10);
  fillRoundedRect(-labelWidth / 2, -fontSize - 2, labelWidth, fontSize + 6, 5);
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
  ctx.fillText(label, 0, -2);
  ctx.restore();
}

function drawRollBackground(width, height) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, themeColor("--roll-bg", "#15181b"));
  gradient.addColorStop(1, themeColor("--bg", "#111315"));
  ctx.fillStyle = gradient;
}

function themeColor(name, fallback) {
  return getComputedStyle(document.body).getPropertyValue(name).trim() || fallback;
}

function themeRgb(name, fallback) {
  return themeRgbFromValue(themeColor(name, ""), fallback);
}

function buildKeyboard() {
  const whitePitches = [];
  for (let pitch = LOW_NOTE; pitch <= HIGH_NOTE; pitch += 1) {
    if (!isBlackPitch(pitch)) {
      whitePitches.push(pitch);
    }
  }

  for (let pitch = LOW_NOTE; pitch <= HIGH_NOTE; pitch += 1) {
    const key = document.createElement("div");
    key.dataset.pitch = String(pitch);
    key.title = pitchName(pitch);
    const black = isBlackPitch(pitch);
    key.className = `key playable ${black ? "black" : "white"}`;
    const whiteIndex = whitePitches.findIndex((candidate) => candidate >= pitch) - (black ? 0.35 : 0);
    const whiteWidth = 100 / whitePitches.length;
    key.style.left = `${whiteIndex * whiteWidth}%`;
    key.style.width = `${black ? whiteWidth * 0.6 : whiteWidth}%`;
    if (!black && pitch % 12 === 0) {
      const label = document.createElement("span");
      label.className = "keyLabel";
      label.textContent = pitchName(pitch);
      key.append(label);
    }
    key.addEventListener("pointerdown", handleVirtualKeyDown);
    key.addEventListener("pointerup", handleVirtualKeyUp);
    key.addEventListener("pointerleave", handleVirtualKeyUp);
    elements.keyboard.append(key);
  }
}

async function connectMidi() {
  if (!navigator.requestMIDIAccess) {
    elements.midiButton.textContent = "MIDI недоступен";
    return;
  }
  const midi = await navigator.requestMIDIAccess();
  for (const input of midi.inputs.values()) {
    input.onmidimessage = handleMidiMessage;
  }
  elements.midiButton.textContent = `MIDI: ${midi.inputs.size}`;
}

function handleMidiMessage(message) {
  const [status, pitch, velocity] = message.data;
  const command = status & 0xf0;
  if (command === 0x90 && velocity > 0) {
    triggerInputPitch(pitch, velocity);
    elements.inputStatus.textContent = `MIDI: ${pitchName(pitch)}`;
  } else if (command === 0x80 || (command === 0x90 && velocity === 0)) {
    state.activePitches.delete(pitch);
  }
  updateKeyboard();
}

function handleComputerKeyDown(event) {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }
  if (event.code === "Space" || event.key === " ") {
    if (isTypingControl(event.target)) {
      return;
    }
    event.preventDefault();
    togglePlayback();
    return;
  }
  if (isFormControl(event.target)) {
    return;
  }
  const pitch = keyboardKeyToPitch(event.key);
  if (pitch === null) {
    return;
  }
  event.preventDefault();
  state.activeComputerKeys.add(event.key.toLowerCase());
  triggerInputPitch(pitch, 84);
  elements.inputStatus.textContent = `Computer keyboard: ${pitchName(pitch)}`;
}

function handleComputerKeyUp(event) {
  if (isFormControl(event.target)) {
    return;
  }
  const pitch = keyboardKeyToPitch(event.key);
  if (pitch === null) {
    return;
  }
  state.activeComputerKeys.delete(event.key.toLowerCase());
  state.activePitches.delete(pitch);
  updateKeyboard();
}

function handleVirtualKeyDown(event) {
  const key = event.target.closest(".key");
  if (!key) {
    return;
  }
  const pitch = Number(key.dataset.pitch);
  triggerInputPitch(pitch, 84);
  elements.inputStatus.textContent = `Screen keyboard: ${pitchName(pitch)}`;
}

function handleVirtualKeyUp(event) {
  const key = event.target.closest(".key");
  if (!key) {
    return;
  }
  state.activePitches.delete(Number(key.dataset.pitch));
  updateKeyboard();
}

function triggerInputPitch(pitch, velocity) {
  state.activePitches.add(pitch);
  const calibrating = handleLatencyTap();
  if (calibrating) {
    audio.playNote(pitch, 0.22, velocity);
    updateKeyboard();
    return;
  }
  evaluatePitch(pitch);
  audio.playNote(pitch, 0.22, velocity);
  updateKeyboard();
}

function evaluatePitch(pitch) {
  if (!state.playing || !["practice", "wait"].includes(elements.modeSelect.value) || performance.now() < state.countInUntil) {
    return;
  }
  const beat = applyLatencyCorrection(currentBeat(), state.latency.latencyMs, secondsPerBeat());
  const result = judgeNoteOn(state.evaluation, visibleNotes(), {
    pitch,
    beat,
    mode: elements.modeSelect.value,
  });
  syncEvaluationState();
  if (result.type === "hit") {
    advanceWaitMode();
  }
  updateStats();
}

function toggleLatencyCalibration() {
  if (state.latency.active) {
    state.latency = cancelLatencyCalibration(state.latency);
    elements.inputStatus.textContent = `Latency calibration cancelled · ${formatLatencyMs(state.latency.latencyMs)}`;
    updateLatencyUi();
    return;
  }
  state.latency = startLatencyCalibration(state.latency);
  elements.inputStatus.textContent = "Latency: press Play and tap any key with the metronome 8 times.";
  updateLatencyUi();
}

function handleLatencyTap() {
  if (!state.latency.active) {
    return false;
  }
  if (!state.playing || performance.now() < state.countInUntil) {
    elements.inputStatus.textContent = "Latency: press Play first, then tap with the metronome.";
    return true;
  }
  const result = recordLatencyTap(state.latency, currentBeat(), secondsPerBeat());
  state.latency = result.profile;
  if (!result.accepted) {
    elements.inputStatus.textContent = "Latency: tap closer to the metronome click.";
    updateLatencyUi();
    return true;
  }
  if (result.done) {
    elements.inputStatus.textContent = `Latency calibrated: ${formatLatencyMs(state.latency.latencyMs)}`;
  } else {
    const progress = latencyProgress(state.latency);
    elements.inputStatus.textContent = `Latency: ${progress.collected}/${progress.required} taps`;
  }
  updateLatencyUi();
  return true;
}

function updateLatencyUi() {
  elements.latencyValue.textContent = formatLatencyMs(state.latency.latencyMs);
  elements.latencyButton.textContent = state.latency.active ? "Cancel calibration" : "Calibrate latency";
}

function syncEvaluationState() {
  state.stats = evaluationStats(state.evaluation);
  state.judgedNotes = state.evaluation.judgedNoteIds;
}

function flashKey(pitch) {
  state.activePitches.add(pitch);
  updateKeyboard();
  setTimeout(() => {
    state.activePitches.delete(pitch);
    updateKeyboard();
  }, 140);
}

function updateKeyboard() {
  for (const key of elements.keyboard.children) {
    key.classList.toggle("active", state.activePitches.has(Number(key.dataset.pitch)));
  }
}

function updateStats() {
  const expected = visibleNotes().length;
  const summary = summarizePractice(state.stats, expected, Number(elements.tempoSlider.value));
  elements.hitCount.textContent = state.stats.hits;
  elements.missCount.textContent = state.stats.misses;
  elements.extraCount.textContent = state.stats.extras;
  elements.accuracyValue.textContent = `${summary.accuracy}%`;
}

function finishPractice() {
  if (elements.modeSelect.value === "demo") {
    updateStats();
    elements.practiceSummary.textContent = shouldContinueLoop(state.currentRepeat, state.repeatCount)
      ? `${loopStatus(state.currentRepeat, state.repeatCount)} · Demo pass завершен.`
      : "Demo завершен. Переключись в Practice, когда будешь готов сыграть.";
    return shouldContinueLoop(state.currentRepeat, state.repeatCount);
  }
  const expected = visibleNotes().length;
  const summary = summarizePractice(state.stats, expected, Number(elements.tempoSlider.value));
  updateStats();
  const modeLabel = elements.modeSelect.value === "wait" ? "Wait" : loopStatus(state.currentRepeat, state.repeatCount);
  elements.practiceSummary.textContent = `${modeLabel} · ${summary.accuracy}% · ${summary.message}`;
  const evalStats = evaluationStats(state.evaluation);
  const noteErrors = {
    missedNoteIds: evalStats.missedNoteIds,
    timingErrorsByNote: evalStats.timingErrorsByNote,
  };
  state.progress = recordAttempt(
    state.progress, selectedChunk().id, summary, Number(elements.tempoSlider.value), noteErrors
  );
  saveProgress(localStorage, state.progressKey, state.progress);
  setTempoPercent(summary.nextTempoPercent);
  updateUi();
  return shouldContinueLoop(state.currentRepeat, state.repeatCount);
}

function advanceWaitMode() {
  if (elements.modeSelect.value !== "wait") {
    return;
  }
  const notesAtBeat = expectedNotesAtBeat(visibleNotes(), state.waitBeat);
  if (!allExpectedAtBeatJudged(notesAtBeat, state.judgedNotes)) {
    return;
  }
  const nextBeat = nextExpectedBeat(visibleNotes(), state.waitBeat);
  if (nextBeat === null || nextBeat >= selectedChunk().endBeat) {
    state.waitBeat = selectedChunk().endBeat;
    state.playing = false;
    updatePlaybackButtons();
    finishPractice();
    draw();
    return;
  }
  state.waitBeat = nextBeat;
  draw();
}

function playMetronome(beat) {
  if (!elements.metronomeToggle.checked) {
    return;
  }
  const now = performance.now();
  const metronomeBeat = now < state.countInUntil
    ? -Math.ceil((state.countInUntil - now) / (secondsPerBeat() * 1000))
    : Math.floor(beat);
  if (metronomeBeat === state.lastMetronomeBeat) {
    return;
  }
  state.lastMetronomeBeat = metronomeBeat;
  const accent = metronomeBeat % (state.song?.timeSignature?.numerator || 4) === 0;
  audio.playClick(accent);
}

function drawCountIn(width, height) {
  if (!state.playing || performance.now() >= state.countInUntil) {
    return;
  }
  const remaining = Math.ceil((state.countInUntil - performance.now()) / (secondsPerBeat() * 1000));
  ctx.fillStyle = "#eef1f3";
  ctx.font = "64px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(String(remaining), width / 2, height / 2);
  ctx.textAlign = "start";
}

function updateEditor() {
  const note = state.arrangement && state.selectedNoteId ? findArrangementNote(state.arrangement, state.selectedNoteId) : null;
  const hasNote = Boolean(note);
  for (const button of [
    elements.pitchDown,
    elements.pitchUp,
    elements.timeBack,
    elements.timeForward,
    elements.shorter,
    elements.longer,
    elements.deleteNote,
  ]) {
    button.disabled = !hasNote;
  }
  elements.undo.disabled = state.undoStack.length === 0;
  elements.editorStatus.textContent = note
    ? `${note.hand === "left" ? "Левая" : "Правая"} · ${pitchName(note.pitch)} · beat ${formatBeat(note.startBeat)} · ${formatBeat(note.durationBeats)} beats · conf ${confidenceLabel(note.confidence)}`
    : "Выбери ноту на piano roll.";
  updateReviewUi();
}

function updateProgressUi() {
  const chunks = state.arrangement?.practiceChunks ?? [];
  const summary = summarizeProgress(state.progress, chunks);
  const selected = selectedChunk();
  const selectedProgress = selected.id === "__full__" ? null : state.progress.chunks[selected.id];
  elements.masteredCount.textContent = `${summary.mastered}/${summary.total}`;
  elements.attemptCount.textContent = String(summary.attempts);
  elements.bestChunkValue.textContent = selectedProgress ? `${selectedProgress.bestAccuracy ?? 0}%` : "-";
  elements.lastTempoValue.textContent = selectedProgress ? `${selectedProgress.lastAttempt?.tempoPercent ?? 0}%` : "-";
  elements.resetProgress.disabled = !state.progressKey || summary.attempts === 0;
}

function updateHarmonyUi() {
  const harmony = state.harmony;
  if (!harmony) {
    elements.keyValue.textContent = "-";
    elements.chunkChordValue.textContent = "-";
    elements.chordStrip.textContent = "Аккорды появятся после загрузки MIDI.";
    return;
  }
  const key = harmony.key;
  const chunk = selectedChunk();
  const isFull = chunk.id === "__full__";
  const chunkChords = isFull
    ? harmony.chords
    : harmony.chords.filter((chord) => chord.startBeat < chunk.endBeat && chord.startBeat + chord.durationBeats > chunk.startBeat);
  elements.keyValue.textContent = key ? `${key.tonic} ${key.mode}` : "-";
  elements.chunkChordValue.textContent = chunkChords.length > 0 ? formatChord(chunkChords[0]) : "-";
  elements.chordStrip.textContent = chunkChords.slice(0, 16).map(formatChord).join("  |  ") || "N.C.";
}

function updateAudioJobUi() {
  if (!state.audioJob) {
    elements.audioJobStatus.textContent = "Загрузи job JSON из worker-а.";
    elements.audioJobStages.innerHTML = "";
    return;
  }
  elements.audioJobStatus.textContent = `Status: ${state.audioJob.status ?? "unknown"}`;
  elements.audioJobStages.innerHTML = "";
  for (const stage of audioJobStageSummary(state.audioJob)) {
    const item = document.createElement("li");
    item.className = stage.status === "complete" ? "done" : "";
    item.textContent = `${stage.name}: ${stage.status}`;
    elements.audioJobStages.append(item);
  }
}

function resetProgress() {
  if (!state.progressKey) {
    return;
  }
  state.progress = { version: 1, chunks: {} };
  saveProgress(localStorage, state.progressKey, state.progress);
  updateUi();
}

function updateTutorUi() {
  const chunks = state.arrangement?.practiceChunks ?? [];
  const next = nextTutorChunk(chunks, state.progress);
  elements.tutorMessage.textContent = tutorMessage(chunks, state.progress);
  elements.focusChunk.disabled = !next;
  updateExercisesUi();
}

function selectTutorFocus() {
  const next = nextTutorChunk(state.arrangement?.practiceChunks ?? [], state.progress);
  if (!next) {
    return;
  }
  elements.chunkSelect.value = next.chunkId;
  state.beatAtStart = selectedChunk().startBeat;
  updateHarmonyUi();
  updateProgressUi();
  updateTutorUi();
  draw();
}

function updateExercisesUi() {
  const chunk = selectedChunk();
  if (!chunk || !state.arrangement || chunk.id === "__full__") {
    elements.exerciseList.hidden = true;
    return;
  }
  const exercises = tutorExercises(chunk.id, state.progress, state.arrangement);
  if (exercises.length === 0) {
    elements.exerciseList.hidden = true;
    return;
  }
  elements.exerciseList.hidden = false;
  elements.exerciseItems.innerHTML = "";

  for (const ex of exercises) {
    const item = document.createElement("div");
    item.className = "exerciseItem";

    const icon = document.createElement("span");
    icon.className = "exerciseIcon";
    icon.textContent = exerciseIcon(ex.type);

    const info = document.createElement("div");
    info.className = "exerciseInfo";
    const label = document.createElement("div");
    label.className = "exerciseLabel";
    label.textContent = ex.label;
    const desc = document.createElement("div");
    desc.className = "exerciseDesc";
    desc.textContent = ex.description;
    info.append(label, desc);

    const startBtn = document.createElement("button");
    startBtn.textContent = "Start";
    startBtn.type = "button";
    startBtn.className = "exerciseStartBtn";
    startBtn.addEventListener("click", () => startExercise(ex));

    item.append(icon, info, startBtn);
    elements.exerciseItems.append(item);
  }
}

function exerciseIcon(type) {
  if (type === "isolation") return "🎯";
  if (type === "rhythm") return "🥁";
  if (type === "hands_separate") return "🖐";
  if (type === "tempo_ramp") return "📈";
  return "🎵";
}

function startExercise(exercise) {
  if (!state.arrangement) return;

  // If exercise targets a specific chunk, select it
  if (exercise.chunkId) {
    elements.chunkSelect.value = exercise.chunkId;
    state.beatAtStart = selectedChunk().startBeat;
  }

  // Apply exercise settings
  setTempoPercent(exercise.recommendedTempo);
  elements.handModeSelect.value = exercise.recommendedHandMode;
  setLoopEnabled(Number(exercise.recommendedLoops || 1) > 1);
  elements.modeSelect.value = "practice";

  updateHarmonyUi();
  updateProgressUi();
  updateTutorUi();
  draw();

  // Start playback
  startPlayback();
}

function updateReviewUi() {
  const doubtful = lowConfidenceNotes(state.arrangement);
  const doubtfulChords = lowConfidenceChords(state.harmony);
  const noteAverage = arrangementConfidence(state.arrangement);
  const chordAverage = harmonyConfidence(state.harmony);
  const status = reviewStatus(state.arrangement, state.harmony);
  const note = state.arrangement && state.selectedNoteId ? findArrangementNote(state.arrangement, state.selectedNoteId) : null;
  const selectedChord = selectedReviewChord();
  elements.lowConfidenceCount.textContent = String(doubtful.length);
  elements.lowChordCount.textContent = String(doubtfulChords.length);
  elements.noteConfidenceAvg.textContent = confidenceLabel(noteAverage);
  elements.noteConfidenceAvg.className = confidenceClass(noteAverage);
  elements.chordConfidenceAvg.textContent = confidenceLabel(chordAverage);
  elements.chordConfidenceAvg.className = confidenceClass(chordAverage);
  elements.reviewStatusValue.textContent = status.message;
  elements.reviewStatusValue.className = status.state === "complete" ? "high" : status.state === "needs_review" ? "medium" : "unknown";
  elements.selectedConfidence.textContent = confidenceLabel(note?.confidence);
  elements.selectedConfidence.className = confidenceClass(note?.confidence);
  elements.selectedChordConfidence.textContent = selectedChord ? `${formatChord(selectedChord)} · ${confidenceLabel(selectedChord.confidence)}` : "n/a";
  elements.selectedChordConfidence.className = confidenceClass(selectedChord?.confidence);
  elements.nextLowConfidence.disabled = doubtful.length === 0;
  elements.nextLowChord.disabled = doubtfulChords.length === 0;
  elements.acceptNote.disabled = !note;
  elements.acceptChord.disabled = !selectedChord;
  elements.acceptAllNotes.disabled = doubtful.length === 0;
  elements.acceptAllChords.disabled = doubtfulChords.length === 0;
  elements.muteChord.disabled = !selectedChord;
  elements.chordRootSelect.disabled = !selectedChord;
  elements.chordQualitySelect.disabled = !selectedChord;
  elements.applyChord.disabled = !selectedChord;
  if (selectedChord && selectedChord.root !== "N") {
    elements.chordRootSelect.value = selectedChord.root;
    elements.chordQualitySelect.value = selectedChord.quality ?? "maj";
  }
}

function selectNextLowConfidence() {
  const note = nextLowConfidenceNote(state.arrangement, state.selectedNoteId);
  if (!note) {
    return;
  }
  const chunk = state.arrangement.practiceChunks.find((chunk) => note.startBeat >= chunk.startBeat && note.startBeat < chunk.endBeat);
  if (chunk) {
    elements.chunkSelect.value = chunk.id;
    state.beatAtStart = chunk.startBeat;
  }
  state.selectedNoteId = note.id;
  updateEditor();
  updateHarmonyUi();
  updateProgressUi();
  draw();
}

function selectNextLowChord() {
  const chord = nextLowConfidenceChord(state.harmony, state.selectedChordKey);
  if (!chord || !state.arrangement) {
    return;
  }
  const chunk = state.arrangement.practiceChunks.find((chunk) => chord.startBeat < chunk.endBeat && chord.startBeat + chord.durationBeats > chunk.startBeat);
  if (chunk) {
    elements.chunkSelect.value = chunk.id;
    state.beatAtStart = chunk.startBeat;
  }
  state.selectedNoteId = null;
  state.selectedChordKey = chordKey(chord);
  updateEditor();
  updateHarmonyUi();
  updateProgressUi();
  draw();
}

function selectedReviewChord() {
  if (!state.selectedChordKey) {
    return null;
  }
  return (state.harmony?.chords ?? []).find((chord) => chordKey(chord) === state.selectedChordKey) ?? null;
}

function acceptSelectedNote() {
  if (!state.arrangement || !state.selectedNoteId) {
    return;
  }
  state.undoStack.push(cloneArrangement(state.arrangement));
  state.arrangement = updateArrangementNote(state.arrangement, state.selectedNoteId, {
    confidence: 1,
    source: "manual",
  });
  updateUi();
  draw();
}

function acceptSelectedChord() {
  const chord = selectedReviewChord();
  if (!chord || !state.harmony) {
    return;
  }
  patchChordEverywhere(chord, { confidence: 1, source: "manual" });
  updateHarmonyUi();
  updateReviewUi();
}

function acceptAllNotes() {
  const doubtful = lowConfidenceNotes(state.arrangement);
  if (!state.arrangement || doubtful.length === 0) {
    return;
  }
  state.undoStack.push(cloneArrangement(state.arrangement));
  const ids = new Set(doubtful.map((note) => note.id));
  state.arrangement = {
    ...state.arrangement,
    rightHand: state.arrangement.rightHand.map((note) => ids.has(note.id) ? reviewedNote(note) : note),
    leftHand: state.arrangement.leftHand.map((note) => ids.has(note.id) ? reviewedNote(note) : note),
  };
  updateUi();
  draw();
}

function acceptAllChords() {
  const doubtful = lowConfidenceChords(state.harmony);
  if (!state.harmony || doubtful.length === 0) {
    return;
  }
  for (const chord of doubtful) {
    patchChordEverywhere(chord, { confidence: 1, source: "manual" });
  }
  state.selectedChordKey = null;
  updateHarmonyUi();
  updateReviewUi();
}

function muteSelectedChord() {
  const chord = selectedReviewChord();
  if (!chord || !state.harmony) {
    return;
  }
  patchChordEverywhere(chord, {
    root: "N",
    quality: "unknown",
    confidence: 1,
    source: "manual",
  });
  state.selectedChordKey = null;
  rebuildArrangement();
}

function applySelectedChordEdit() {
  const chord = selectedReviewChord();
  if (!chord || !state.harmony) {
    return;
  }
  const patch = {
    root: elements.chordRootSelect.value,
    quality: elements.chordQualitySelect.value,
    confidence: 1,
    source: "manual",
  };
  patchChordEverywhere(chord, patch);
  state.selectedChordKey = chordKey({ ...chord, ...patch });
  rebuildArrangement({ keepSelectedChord: true });
}

function patchChordEverywhere(chord, patch) {
  state.harmony = patchChordAtPosition(state.harmony, chord, patch);
  state.baseHarmony = patchChordAtPosition(state.baseHarmony, chord, patch);
}

function fillRoundedRect(x, y, width, height, radius) {
  roundedRectPath(x, y, width, height, radius);
  ctx.fill();
}

function strokeRoundedRect(x, y, width, height, radius) {
  roundedRectPath(x, y, width, height, radius);
  ctx.stroke();
}

function roundedRectPath(x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, width, height, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const PIANO_SAMPLE_MANIFEST = new URL("../assets/piano/salamander-velocity4/manifest.json", import.meta.url).href;

class AudioEngine {
  constructor() {
    this.context = null;
    this.sampleManifestUrl = PIANO_SAMPLE_MANIFEST;
    this.samples = null;
    this.sampleLoadPromise = null;
  }

  resume() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!this.context) {
      this.context = new AudioContextClass();
    }
    if (this.context.state === "suspended") {
      return this.context.resume();
    }
    return Promise.resolve();
  }

  async playNote(pitch, durationSec, velocity = 72) {
    await this.resume();
    if (!this.context) return;
    const sample = await this.nearestSample(pitch);
    if (sample) {
      this.playSampleNote(sample, pitch, durationSec, velocity);
      return;
    }
    this.playSynthNote(pitch, durationSec, velocity);
  }

  async nearestSample(pitch) {
    const samples = await this.loadSamples();
    if (!samples?.length) {
      return null;
    }
    return samples.reduce((best, sample) => (
      Math.abs(sample.pitch - pitch) < Math.abs(best.pitch - pitch) ? sample : best
    ), samples[0]);
  }

  async loadSamples() {
    if (!this.context) {
      return null;
    }
    if (this.samples) {
      return this.samples;
    }
    if (!this.sampleLoadPromise) {
      this.sampleLoadPromise = this.fetchSamples().catch((error) => {
        console.warn("Piano samples unavailable; using synth fallback.", error);
        return null;
      });
    }
    this.samples = await this.sampleLoadPromise;
    return this.samples;
  }

  async fetchSamples() {
    const manifestResponse = await fetch(this.sampleManifestUrl);
    if (!manifestResponse.ok) {
      throw new Error(`Sample manifest HTTP ${manifestResponse.status}`);
    }
    const manifest = await manifestResponse.json();
    const baseUrl = new URL(".", new URL(this.sampleManifestUrl, window.location.href));
    const loaded = await Promise.all(manifest.notes.map(async (note) => {
      const response = await fetch(new URL(encodeURIComponent(note.file), baseUrl));
      if (!response.ok) {
        throw new Error(`${note.file} HTTP ${response.status}`);
      }
      const buffer = await response.arrayBuffer();
      return {
        pitch: note.pitch,
        name: note.name,
        buffer: await this.context.decodeAudioData(buffer),
      };
    }));
    return loaded.sort((a, b) => a.pitch - b.pitch);
  }

  playSampleNote(sample, pitch, durationSec, velocity) {
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    const noteLength = Math.max(0.12, durationSec);
    const releaseLength = Math.min(1.4, Math.max(0.35, noteLength * 0.7));
    const stopAt = now + noteLength + releaseLength;
    const velocityGain = this.velocityGain(velocity, 0.08, 0.98, 1.55);

    source.buffer = sample.buffer;
    source.playbackRate.setValueAtTime(2 ** ((pitch - sample.pitch) / 12), now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(velocityGain, now + 0.008);
    gain.gain.setValueAtTime(velocityGain, now + noteLength);
    gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);
    source.connect(gain).connect(this.context.destination);
    source.start(now);
    source.stop(stopAt + 0.05);
  }

  playSynthNote(pitch, durationSec, velocity = 72) {
    const now = this.context.currentTime;
    const frequency = 440 * 2 ** ((pitch - 69) / 12);
    const noteLength = Math.max(0.12, durationSec);
    const releaseLength = Math.min(1.8, Math.max(0.55, noteLength * 0.9));
    const totalLength = noteLength + releaseLength;
    const normalizedVelocity = this.normalizedVelocity(velocity);
    const velocityGain = this.velocityGain(velocity, 0.035, 0.38, 1.65);
    const output = this.context.createGain();
    const toneFilter = this.context.createBiquadFilter();

    toneFilter.type = "lowpass";
    toneFilter.frequency.setValueAtTime(Math.max(1400, 3600 + normalizedVelocity * 3200 - pitch * 18), now);
    toneFilter.Q.setValueAtTime(0.7, now);
    output.gain.setValueAtTime(0.85, now);
    output.connect(this.context.destination);
    toneFilter.connect(output);

    this.playHammerNoise(now, velocityGain, output);

    const partials = [
      { ratio: 1, type: "triangle", gain: 1, decay: 1 },
      { ratio: 2.01, type: "sine", gain: 0.34, decay: 0.72, detune: -2 },
      { ratio: 3.01, type: "sine", gain: 0.18, decay: 0.5, detune: 3 },
      { ratio: 4.02, type: "triangle", gain: 0.09, decay: 0.36 },
      { ratio: 5.04, type: "sine", gain: 0.045, decay: 0.28 },
    ];

    for (const partial of partials) {
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      const peak = velocityGain * partial.gain;
      const endTime = now + Math.max(0.12, totalLength * partial.decay);

      oscillator.type = partial.type;
      oscillator.frequency.setValueAtTime(frequency * partial.ratio, now);
      oscillator.detune.setValueAtTime(partial.detune ?? 0, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0008, peak * 0.28), now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, endTime);
      oscillator.connect(gain).connect(toneFilter);
      oscillator.start(now);
      oscillator.stop(endTime + 0.05);
    }
  }

  playHammerNoise(startTime, velocityGain, destination) {
    const length = Math.floor(this.context.sampleRate * 0.028);
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) {
      const fade = 1 - index / length;
      data[index] = (Math.random() * 2 - 1) * fade * fade;
    }

    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = buffer;
    filter.type = "highpass";
    filter.frequency.setValueAtTime(1600, startTime);
    gain.gain.setValueAtTime(velocityGain * 0.08, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.03);
    source.connect(filter).connect(gain).connect(destination);
    source.start(startTime);
  }

  normalizedVelocity(velocity = 72) {
    return Math.max(0, Math.min(1, ((Number(velocity) || 72) - 1) / 126));
  }

  velocityGain(velocity, minGain, maxGain, curve = 1.4) {
    const shaped = this.normalizedVelocity(velocity) ** curve;
    return minGain + (maxGain - minGain) * shaped;
  }

  playClick(accent = false) {
    this.resume();
    if (!this.context) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = "square";
    oscillator.frequency.value = accent ? 1320 : 880;
    gain.gain.setValueAtTime(accent ? 0.16 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    oscillator.connect(gain).connect(this.context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.05);
  }
}

const audio = new AudioEngine();

// -----------------------------------------------------------------------
// Audio preview
// -----------------------------------------------------------------------

function updateAudioPreview() {
  if (!state.audioJob) {
    elements.audioPreviewPanel.hidden = true;
    return;
  }
  const artifacts = state.audioJob.artifacts;
  if (!artifacts) {
    elements.audioPreviewPanel.hidden = true;
    return;
  }

  const sources = [];

  // Original audio
  if (artifacts.normalizedAudio) {
    sources.push({ label: "Normalized", path: artifacts.normalizedAudio });
  }
  if (state.audioJob.source?.path) {
    sources.push({ label: "Original", path: state.audioJob.source.path });
  }

  // Stems
  const stems = artifacts.stems;
  if (stems && typeof stems === "object") {
    for (const [name, path] of Object.entries(stems)) {
      if (path) {
        sources.push({ label: `Stem: ${name}`, path: String(path) });
      }
    }
  }

  if (sources.length === 0) {
    elements.audioPreviewPanel.hidden = true;
    return;
  }

  elements.audioPreviewPanel.hidden = false;
  elements.audioPreviewList.innerHTML = "";
  for (const source of sources) {
    const row = document.createElement("div");
    row.className = "audioPreviewItem";
    const label = document.createElement("span");
    label.textContent = source.label;
    const player = document.createElement("audio");
    player.controls = true;
    player.preload = "none";
    // Convert absolute path to relative URL the server can serve
    const url = makeAudioUrl(source.path);
    player.src = url;
    player.style.width = "100%";
    player.style.maxWidth = "220px";
    player.style.height = "28px";
    row.append(label, player);
    elements.audioPreviewList.append(row);
  }
}

// -----------------------------------------------------------------------
// Project persistence
// -----------------------------------------------------------------------

async function handleSaveProject() {
  if (!state.song || !state.arrangement) {
    return;
  }
  try {
    const snapshot = buildProjectSnapshot(state);
    const result = await saveProject(snapshot);
    elements.songMeta.textContent = `${state.song.title} · Saved: ${result.id}`;
  } catch (error) {
    elements.songMeta.textContent = `Save failed: ${error.message}`;
    // Fallback to JSON export
    exportJson();
  }
}

async function handleOpenProjectDialog() {
  elements.projectDialog.showModal();
  elements.projectList.textContent = "Loading...";
  try {
    const projects = await listProjects();
    renderProjectList(projects);
  } catch (error) {
    elements.projectList.textContent = `Failed: ${error.message}. Server may not support /api/projects.`;
  }
}

function renderProjectList(projects) {
  if (!projects || projects.length === 0) {
    elements.projectList.innerHTML = "<p>No saved projects. Save one first with 'Save Project'.</p>";
    return;
  }
  const list = document.createElement("div");
  list.className = "projectGrid";
  for (const entry of projects) {
    const item = document.createElement("div");
    item.className = "projectItem";

    const title = document.createElement("span");
    title.textContent = entry.title || entry.id;
    title.className = "projectTitle";

    const meta = document.createElement("span");
    meta.textContent = entry.savedAt
      ? new Date(entry.savedAt).toLocaleString()
      : "";
    meta.className = "projectMeta";

    const loadBtn = document.createElement("button");
    loadBtn.textContent = "Load";
    loadBtn.type = "button";
    loadBtn.addEventListener("click", async () => {
      elements.projectDialog.close();
      await handleLoadProject(entry.id);
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "Delete";
    deleteBtn.type = "button";
    deleteBtn.addEventListener("click", async () => {
      try {
        await deleteProject(entry.id);
        const updated = await listProjects();
        renderProjectList(updated);
      } catch (err) {
        elements.projectList.textContent = `Delete failed: ${err.message}`;
      }
    });

    item.append(title, meta, loadBtn, deleteBtn);
    list.append(item);
  }
  elements.projectList.innerHTML = "";
  elements.projectList.append(list);
}

async function handleLoadProject(projectId) {
  try {
    elements.songMeta.textContent = "Loading project...";
    const project = await loadProject(projectId);
    const restored = restoreProjectState(project);

    stopPlayback();
    state.song = restored.song;
    state.arrangement = restored.arrangement;
    state.harmony = restored.harmony;
    state.baseHarmony = restored.harmony;
    state.progress = restored.progress || { version: 1, chunks: {} };
    state.progressKey = makeProgressKey(state.song, state.arrangement);
    state.audioJob = restored.audioJob || null;
    state.beatAtStart = 0;
    state.selectedNoteId = null;
    state.selectedChordKey = null;
    state.undoStack = [];
    state.evaluation = createEvaluationSession();
    state.stats = { hits: 0, misses: 0, extras: 0 };

    updateAudioJobUi();
    updateUi();
    draw();
    elements.songMeta.textContent = `${state.song.title} · Loaded from project`;
  } catch (error) {
    elements.songMeta.textContent = `Load failed: ${error.message}`;
  }
}

window.addEventListener("resize", draw);
