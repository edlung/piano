import { createFaithfulArrangement } from "./arrangement.js";
import {
  cloneArrangement,
  deleteArrangementNote,
  findArrangementNote,
  moveArrangementNote,
  resizeArrangementNote,
  transposeArrangementNote,
  updateArrangementNote,
} from "./editor.js";
import { parseMidi } from "./midi.js";
import { writeArrangementMidi } from "./midi-writer.js";
import { summarizePractice } from "./practice-engine.js";
import {
  chunkLabel,
  chunkProgressMeta,
  chunkProgressState,
  loadProgress,
  makeProgressKey,
  recordAttempt,
  saveProgress,
  sessionRecommendation,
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
} from "./review.js";
import { recommendTranspose, transposeArrangement, transposeHarmony } from "./transpose.js";
import { parseArrangementFile } from "./arrangement-import.js";
import { createPracticeReport } from "./report.js";
import { nextTutorChunk, tutorExercises, tutorMessage } from "./tutor.js";
import { keyboardKeyToPitch } from "./keyboard-input.js";
import { loopStatus, normalizeRepeatCount, shouldContinueLoop } from "./loop-practice.js";
import { handModeLabel, notesForHandMode } from "./hand-mode.js";
import { allExpectedAtBeatJudged, expectedNotesAtBeat, nextExpectedBeat } from "./wait-mode.js";
import { createDemoMidi } from "./demo-song.js";
import { createMockAudioJob } from "./mock-audio-job.js";
import { createAudioPipelineCommand } from "./audio-command.js";
import {
  authFetch,
  getStoredUser,
  isAuthenticated,
  login,
  logout,
  onAuthChange,
  register,
} from "./auth-client.js";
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
  createAudioImportJob,
  getAudioImportResult,
  getAudioImportStatus,
  timelineTrackToSong,
  validateAudioImportInput,
} from "./audio-import.js";
import { createAudioImportUI } from "./audio-import-ui.js";
import { createState, updateState } from "./state-store.js";
import {
  buildProjectSnapshot,
  deleteProject,
  listProjects,
  loadProject,
  restoreProjectState,
  saveProject,
} from "./project-store.js";
import { notesDueSince } from "./playback-scheduler.js";
import { AudioEngine } from "./audio-engine.js";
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
import {
  MAX_VISIBLE_BEATS,
  visibleBeatsForSize,
  playheadBottomOffset,
} from "./piano-roll-view.js";

const LOW_NOTE = 21;
const HIGH_NOTE = 108;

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
  audioImportDemucsToggle: document.querySelector("#audioImportDemucsToggle"),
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
  timelineChunks: document.querySelector("#timelineChunks"),
  timelineBars: document.querySelector("#timelineBars"),
  timelineSelection: document.querySelector("#timelineSelection"),
  timelinePlayhead: document.querySelector("#timelinePlayhead"),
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
  // Auth
  authButton: document.querySelector("#authButton"),
  authStatus: document.querySelector("#authStatus"),
  authDialog: document.querySelector("#authDialog"),
  authLoginTab: document.querySelector("#authLoginTab"),
  authRegisterTab: document.querySelector("#authRegisterTab"),
  authUsername: document.querySelector("#authUsername"),
  authPassword: document.querySelector("#authPassword"),
  authEmail: document.querySelector("#authEmail"),
  authEmailLabel: document.querySelector("#authEmailLabel"),
  authError: document.querySelector("#authError"),
  authDialogClose: document.querySelector("#authDialogClose"),
  authSubmit: document.querySelector("#authSubmit"),
  modeHelp: document.querySelector("#modeHelp"),
  // Confirm dialog
  confirmDialog: document.querySelector("#confirmDialog"),
  confirmDialogTitle: document.querySelector("#confirmDialogTitle"),
  confirmDialogMessage: document.querySelector("#confirmDialogMessage"),
  confirmDialogCancel: document.querySelector("#confirmDialogCancel"),
  confirmDialogOk: document.querySelector("#confirmDialogOk"),
  // Accessibility live region
  practiceAnnouncement: document.querySelector("#practiceAnnouncement"),
  // P14: progress-first UX elements
  sessionSummaryBanner: document.querySelector("#sessionSummaryBanner"),
  sessionSummaryText: document.querySelector("#sessionSummaryText"),
  sessionSummaryDismiss: document.querySelector("#sessionSummaryDismiss"),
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
  flashTimers: new Set(),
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
  // P26: sidebar auto-expand removed; sidebar toggles only via manual button
  _firstLoadHandled: false,
};

const audioImport = createAudioImportUI({
  state,
  elements,
  loadAudioImportResult: (result) => loadAudioImportResultImpl(result),
});

// Re-export commonly used functions for event binding
const {
  openAudioImportDialog,
  closeAudioImportDialog,
  cancelAudioImport,
  handleAudioImportFile,
  handleAudioDropOver,
  handleAudioDrop,
  generateAudioImport,
  setAudioImportSource,
  updateAudioImportForm,
} = audioImport;

// ---------------------------------------------------------------------------
// Dialog keyboard & backdrop helpers
// ---------------------------------------------------------------------------

function closeDialogOnEscape(dialog) {
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    }
  });
}

function closeDialogOnBackdrop(dialog) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });
}

// Wire Escape + backdrop close for all dialogs
[elements.projectDialog, elements.authDialog, elements.audioImportDialog, elements.confirmDialog].forEach((dlg) => {
  if (!dlg) return;
  closeDialogOnEscape(dlg);
  closeDialogOnBackdrop(dlg);
});

// ---------------------------------------------------------------------------
// Accessibility: Announce helper for live regions
// ---------------------------------------------------------------------------

/**
 * Announce a message to screen readers via the dedicated live region.
 * Uses a double-write technique to ensure re-announcement of repeated messages.
 */
function announce(message) {
  if (!elements.practiceAnnouncement) return;
  // Clear then set to force re-announcement even for identical messages
  elements.practiceAnnouncement.textContent = "";
  requestAnimationFrame(() => {
    elements.practiceAnnouncement.textContent = message;
  });
}

// ---------------------------------------------------------------------------
// Accessibility: Canvas keyboard shortcuts
// ---------------------------------------------------------------------------

elements.canvas.addEventListener("keydown", (event) => {
  // Only handle when canvas is focused (not bubbling from children)
  if (event.target !== elements.canvas) return;

  if (event.key === " " || event.code === "Space") {
    event.preventDefault();
    event.stopPropagation(); // prevent window handler from double-firing
    if (state.arrangement) {
      togglePlayback();
    }
  } else if (event.key === "Escape") {
    event.preventDefault();
    stopPlayback();
    // Return focus to a logical place after stopping
    elements.canvas.focus();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    seekToBeat(state.beatAtStart - 1, { selectFullSong: true });
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    seekToBeat(state.beatAtStart + 1, { selectFullSong: true });
  }
});

// ---------------------------------------------------------------------------
// Confirm dialog helper — replaces window.confirm
// ---------------------------------------------------------------------------

function showConfirmDialog(title, message) {
  return new Promise((resolve) => {
    if (!elements.confirmDialog) {
      // Fallback to native confirm if dialog element is missing
      resolve(window.confirm(message));
      return;
    }
    elements.confirmDialogTitle.textContent = title;
    elements.confirmDialogMessage.textContent = message;
    elements.confirmDialogOk.focus();

    const cleanup = () => {
      elements.confirmDialog.removeEventListener("close", onClose);
      elements.confirmDialogCancel.removeEventListener("click", onCancel);
      elements.confirmDialogOk.removeEventListener("click", onOk);
    };

    const onOk = () => {
      cleanup();
      elements.confirmDialog.close();
      resolve(true);
    };
    const onCancel = () => {
      cleanup();
      elements.confirmDialog.close();
      resolve(false);
    };
    const onClose = () => {
      cleanup();
      resolve(false);
    };

    elements.confirmDialogCancel.addEventListener("click", onCancel);
    elements.confirmDialogOk.addEventListener("click", onOk);
    elements.confirmDialog.addEventListener("close", onClose, { once: true });
    elements.confirmDialog.showModal();
  });
}

buildKeyboard();
drawEmpty();
elements.countInToggle.checked = false;
elements.metronomeToggle.checked = false;
// P9: initialize mode help text
updateModeHelp();

elements.toggleSidebar.addEventListener("click", toggleSidebar);
// P13: Sidebar skip-link — expand sidebar when target is hidden
document.querySelector('.skipLink[href="#sidePanel"]')?.addEventListener("click", (event) => {
  event.preventDefault();
  const collapsed = elements.shell.classList.contains("sidebarCollapsed");
  if (collapsed) {
    elements.shell.classList.remove("sidebarCollapsed");
    elements.toggleSidebar.setAttribute("aria-expanded", "true");
    const icon = elements.toggleSidebar.querySelector(".sidebarToggleIcon");
    if (icon) {
      icon.textContent = "✕";
    }
    elements.toggleSidebar.title = "Закрыть панель";
    elements.toggleSidebar.setAttribute("aria-label", "Закрыть панель");
    scheduleDraw();
  }
  // Focus the side panel after layout update
  requestAnimationFrame(() => {
    document.querySelector("#sidePanel")?.focus({ preventScroll: false });
  });
});
elements.file.addEventListener("change", handleFile);
elements.audioJobFile.addEventListener("change", handleAudioJobFile);
elements.audioImportButton.addEventListener("click", openAudioImportDialog);
elements.audioImportClose.addEventListener("click", closeAudioImportDialog);
elements.audioImportCancel.addEventListener("click", cancelAudioImport);
elements.audioImportGenerate.addEventListener("click", generateAudioImport);
elements.audioImportYoutubeTab.addEventListener("click", () => setAudioImportSource("youtube"));
elements.audioImportFileTab.addEventListener("click", () => setAudioImportSource("file"));
elements.youtubeUrlInput.addEventListener("input", updateAudioImportForm);
elements.youtubeUrlInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !elements.audioImportGenerate.disabled) {
    event.preventDefault();
    generateAudioImport();
  }
});
elements.audioUploadInput.addEventListener("change", handleAudioImportFile);
elements.audioDropzone.addEventListener("dragover", handleAudioDropOver);
elements.audioDropzone.addEventListener("drop", handleAudioDrop);
elements.mockAudioJob.addEventListener("click", loadMockAudioJob);
elements.arrangementFile.addEventListener("change", handleArrangementFile);
if (elements.demoSong) {
  elements.demoSong.addEventListener("click", loadDemoSong);
}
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
elements.modeSelect.addEventListener("change", updateModeHelp);
// P14: progress-first UX listeners
elements.sessionSummaryDismiss.addEventListener("click", dismissSessionSummary);
// Auth events
elements.authButton.addEventListener("click", handleAuthButtonClick);
elements.authDialogClose.addEventListener("click", () => elements.authDialog.close());
elements.authLoginTab.addEventListener("click", () => setAuthMode("login"));
elements.authRegisterTab.addEventListener("click", () => setAuthMode("register"));
elements.authSubmit.addEventListener("click", handleAuthSubmit);
elements.authDialog.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    handleAuthSubmit();
  }
});
// Update auth UI on token changes
onAuthChange(() => updateAuthUi());
updateAuthUi();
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
    elements.songMeta.textContent = "Загружаю демо...";
    loadMidiBuffer(createDemoMidi().buffer, "beginner-demo.mid");
  } catch (error) {
    console.error(error);
    elements.songMeta.textContent = `Ошибка демо: ${error.message}`;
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
  // P31: Warm up audio samples after MIDI load so first Play is instant
  audio.warmupSamples().catch(() => {});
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

function loadAudioImportResultImpl(result) {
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
  elements.songMeta.textContent = `${song.title} · MIDI сгенерирован`;
  elements.inputStatus.textContent = "MIDI-трек создан из аудио-импорта.";
  // P31: Warm up audio samples after audio import so first Play is instant
  audio.warmupSamples().catch(() => {});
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
  elements.audioJobStatus.textContent = "Аудио: запускаю локальную обработку...";
  elements.audioCommandStatus.textContent = `Загружаю ${state.audioImportFile.name} в локальное API.`;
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
      elements.audioCommandStatus.textContent = `Аудио обработано: ${response.jobPath}.`;
    }
  } catch (error) {
    elements.audioJobStatus.textContent = "Локальное API недоступно. Используйте команду ниже.";
    elements.audioCommandStatus.textContent = `${error.message}. Запустите из корня проекта, затем загрузите ${plan.output} через Аудио.`;
  } finally {
    elements.runAudioUpload.disabled = false;
  }
}

async function uploadAudioJob(file, options = {}) {
  const body = new FormData();
  body.append("audio", file);
  body.append("realTranscription", options.realTranscription ? "1" : "0");
  body.append("mockTranscription", options.mockTranscription ? "1" : "0");
  const response = await authFetch("/api/audio-jobs", {
    method: "POST",
    body,
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Локальное API: HTTP ${response.status}`);
  }
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error ?? `Локальное API: HTTP ${response.status}`);
  }
  return payload;
}

// ---------------------------------------------------------------------------
// Async audio job polling
// ---------------------------------------------------------------------------

async function pollAudioJob(jobId) {
  elements.audioJobStatus.textContent = `Аудио: ${jobId} — обработка...`;
  elements.audioCommandStatus.textContent = "Транскрипция выполняется. Ожидание...";
  state._pollTimer = setInterval(async () => {
    try {
      const res = await fetch(`/api/audio-jobs/${encodeURIComponent(jobId)}`);
      const data = await res.json();
      if (!data.ok) return;

      if (data.status === "complete" && data.job) {
        clearInterval(state._pollTimer);
        state._pollTimer = null;
        loadAudioJob(data.job);
        elements.audioCommandStatus.textContent = `Транскрипция завершена: ${data.jobPath || jobId}`;
        elements.audioJobStatus.textContent = `Аудио: ${jobId} — готово ✓`;
      } else if (data.status === "failed") {
        clearInterval(state._pollTimer);
        state._pollTimer = null;
        elements.audioJobStatus.textContent = `Ошибка: ${data.error || "неизвестная ошибка"}`;
        elements.audioCommandStatus.textContent = "Транскрипция не удалась. Проверьте логи сервера.";
        elements.runAudioUpload.disabled = false;
      } else {
        // pending or processing
        elements.audioJobStatus.textContent = `Аудио: ${jobId} — ${data.status}...`;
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
    elements.audioCommandStatus.textContent = "Команда скопирована. Запустите её в терминале проекта и загрузите созданный JSON через Аудио.";
  } catch {
    elements.audioCommandStatus.textContent = "Не удалось скопировать автоматически. Выделите команду вручную.";
  }
}

function loadMockAudioJob() {
  try {
    elements.songMeta.textContent = "Загружаю тестовый audio job...";
    loadAudioJob(createMockAudioJob());
  } catch (error) {
    console.error(error);
    elements.songMeta.textContent = `Ошибка теста: ${error.message}`;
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
  // P31: Warm up audio samples after audio job load so first Play is instant
  audio.warmupSamples().catch(() => {});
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
    // P31: Warm up audio samples after arrangement load so first Play is instant
    audio.warmupSamples().catch(() => {});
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
  elements.songMeta.textContent = `${song.title} · ${Math.round(song.durationBeats)} долей · ${song.tracks.length} дорожек`;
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
  fullOption.textContent = `Вся песня · ${Math.round(state.song.durationBeats)} тактов`;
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
  updateModeHelp();
  handleFirstLoad();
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
  elements.timelinePlayhead.style.display = "none";
  elements.timelineValue.textContent = "0 / 0 долей";
  elements.timelineTrack.classList.add("disabled");
  if (elements.timelineChunks) elements.timelineChunks.innerHTML = "";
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
  const countInMs = elements.countInToggle.checked ? secondsPerBeat() * 4 * 1000 : 0;
  const countInUntil = performance.now() + countInMs;
  updateState(state, {
    playing: true,
    paused: false,
    pausedBeat: 0,
    beatAtStart: startBeat,
    waitBeat: startBeat,
    scheduledNotes: new Set(),
    lastPlaybackBeat: startBeat - 0.001,
    judgedNotes: new Set(),
    evaluation: createEvaluationSession(),
    lastMetronomeBeat: null,
    stats: { hits: 0, misses: 0, extras: 0 },
    countInUntil,
    startedAt: countInUntil,
  });
  const status = loopStatus(state.currentRepeat, state.repeatCount);
  const hands = handModeLabel(elements.handModeSelect.value);
  elements.practiceSummary.textContent = countInMs > 0 ? `${status} · ${hands} · Отсчёт...` : `${status} · ${hands} · Играем.`;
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
  cancelAnimationFrame(state.animation);
  for (const timerId of state.flashTimers) {
    clearTimeout(timerId);
  }
  state.flashTimers.clear();
  state.activePitches.clear();
  state.activeComputerKeys.clear();
  state.scheduledNotes.clear();
  state.judgedNotes.clear();
  updateState(state, {
    playing: false,
    paused: false,
    pausedBeat: 0,
    beatAtStart: 0,
    waitBeat: 0,
    evaluation: createEvaluationSession(),
    lastMetronomeBeat: null,
    currentRepeat: 1,
    repeatCount: 1,
  });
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
  state.beatAtStart = state.pausedBeat;
  state.playing = false;
  cancelAnimationFrame(state.animation);
  // Cancel any pending flash-key timers so the highlighted key
  // stays lit while the user inspects the paused position.
  for (const timerId of state.flashTimers) {
    clearTimeout(timerId);
  }
  state.flashTimers.clear();
  state.activeComputerKeys.clear();
  elements.practiceSummary.textContent = "⏸ Пауза. Нажмите Воспроизвести, чтобы продолжить.";
  updatePlaybackButtons();
  updateKeyboard();
  draw();
}

function resumePlayback() {
  const startBeat = state.pausedBeat;
  // Clear any highlights held over from the paused state
  for (const timerId of state.flashTimers) {
    clearTimeout(timerId);
  }
  state.flashTimers.clear();
  state.activePitches.clear();
  updateState(state, {
    playing: true,
    startedAt: performance.now(),
    beatAtStart: startBeat,
    countInUntil: performance.now(),
    lastPlaybackBeat: startBeat - 0.001,
    paused: false,
    pausedBeat: 0,
  });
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
  elements.play.setAttribute("aria-label", pausedOrStopped ? "Воспроизвести" : "Пауза");
  elements.play.title = pausedOrStopped ? "Воспроизвести" : "Пауза";
}

function scheduleLoop() {
  draw();
  if (!state.playing) {
    return;
  }
  const beat = currentBeat();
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

function selectBarRange(startBar, endBar, { seek = true } = {}) {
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
  if (seek) {
    // Timeline click/drag — navigate the view to the selection start.
    state.beatAtStart = startBeat;
    state.waitBeat = startBeat;
  }
  state.selectedNoteId = null;
  ensureBarOption();
  elements.chunkSelect.value = "__bars__";
  if (state.playing && seek) {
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
    elements.timelineSlider.removeAttribute("aria-valuetext");
    elements.timelinePlayhead.style.display = "none";
    elements.timelineValue.textContent = "0 / 0 долей";
    return;
  }
  const endBeat = songEndBeat();
  const beat = clampBeat(beatOverride ?? currentBeat(), endBeat);
  const pct = endBeat > 0 ? (beat / endBeat) * 100 : 0;
  elements.timelineSlider.disabled = false;
  elements.timelineTrack.classList.remove("disabled");
  elements.timelineSlider.max = String(Math.max(0, endBeat));
  elements.timelineSlider.step = String(timelineStep(endBeat));
  elements.timelineSlider.value = String(beat);
  // P13: human-readable value for screen readers
  elements.timelineSlider.setAttribute("aria-valuetext", `Позиция ${formatBeat(beat)} из ${formatBeat(endBeat)} долей`);
  // Custom playhead — left percentage is relative to parent width
  elements.timelinePlayhead.style.display = "";
  elements.timelinePlayhead.style.left = `${pct}%`;
  elements.timelineValue.textContent = `${formatBeat(beat)} / ${formatBeat(endBeat)} долей`;
  renderTimelineChunks();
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

  // Collect chunk-boundary beat values for distinct styling
  const chunkBoundaries = new Set();
  for (const chunk of (state.arrangement?.practiceChunks || [])) {
    chunkBoundaries.add(chunk.startBeat);
  }
  const lastChunk = state.arrangement?.practiceChunks?.at(-1);
  if (lastChunk) {
    chunkBoundaries.add(lastChunk.endBeat);
  }

  for (let bar = 0; bar <= barCount; bar += 1) {
    const beat = bar * beatsPerBar;
    const tick = document.createElement("span");
    const isStrong = bar % 4 === 0;
    const isChunk = chunkBoundaries.has(beat) && bar > 0 && bar < barCount;
    tick.className = `timelineBarTick ${isStrong ? "strong" : ""} ${isChunk ? "chunk" : ""}`;
    // Use beat-based positioning so ticks align with selection & chunk bands
    tick.style.left = `${Math.min(100, (beat / endBeat) * 100)}%`;
    elements.timelineBars.append(tick);
  }
}

function renderTimelineChunks() {
  if (!elements.timelineChunks) return;
  const endBeat = songEndBeat();
  const chunks = state.arrangement?.practiceChunks;
  if (!chunks?.length || endBeat <= 0) {
    elements.timelineChunks.innerHTML = "";
    return;
  }
  // Re-render when chunks change *or* progress changes for any chunk
  const progressFingerprint = chunks.map((c) => {
    const meta = chunkProgressMeta(state.progress, c.id, c.name);
    return `${c.id}:${meta.state}`;
  }).join(",");
  const key = `${chunks.length}-${chunks[chunks.length - 1]?.endBeat}-${progressFingerprint}`;
  if (elements.timelineChunks.dataset.key === key) {
    return;
  }
  elements.timelineChunks.dataset.key = key;
  elements.timelineChunks.innerHTML = "";

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const left = (chunk.startBeat / endBeat) * 100;
    const width = ((chunk.endBeat - chunk.startBeat) / endBeat) * 100;
    const meta = chunkProgressMeta(state.progress, chunk.id, chunk.name);
    const band = document.createElement("span");
    band.className = `timelineChunkBand ${i % 2 === 0 ? "even" : "odd"} tl-chunk--${meta.state}`;
    band.style.left = `${left}%`;
    band.style.width = `${width}%`;
    band.title = meta.title;
    band.setAttribute("aria-label", meta.title);
    elements.timelineChunks.append(band);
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

function visibleRollNotes(nowBeat = currentBeat(), visibleBeats = MAX_VISIBLE_BEATS) {
  const fromBeat = Math.max(0, nowBeat - 1);
  const toBeat = nowBeat + visibleBeats + 1;
  const chunk = selectedChunk();
  // For bar selections ("__bars__") the chunk boundaries are the loop region —
  // still show the full visible window for musical context.  Practice chunks
  // intentionally clamp to keep the player focused on the current section.
  const clampToChunk = chunk.id !== "__bars__";
  const rangeStart = clampToChunk ? Math.max(fromBeat, chunk.startBeat) : fromBeat;
  const rangeEnd = clampToChunk ? Math.min(toBeat, chunk.endBeat) : toBeat;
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
  elements.songMeta.textContent = `Открываю ${state.song.title} в Neothesia...`;
  try {
    const result = await openMidiInNeothesia(bytes, fileName);
    elements.songMeta.textContent = result.opened
      ? `${state.song.title} · Открыто в Neothesia`
      : `${state.song.title} · MIDI сохранён для Neothesia: ${result.midiPath}`;
  } catch (error) {
    elements.songMeta.textContent = `Neothesia недоступен: ${error.message}. Экспортируйте MIDI как запасной вариант.`;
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
  selectBarRange(barIndex, barIndex, { seek: false });
  elements.canvas.setPointerCapture?.(event.pointerId);
}

function handleRollPointerMove(event) {
  if (!state.barDrag || state.barDrag.source !== "roll") {
    return;
  }
  event.preventDefault();
  const rect = elements.canvas.getBoundingClientRect();
  const y = event.clientY - rect.top;
  selectBarRange(state.barDrag.anchorBar, barIndexFromRollY(y), { seek: false });
}

function hitTestNote(x, y) {
  const width = elements.canvas.clientWidth;
  const height = elements.canvas.clientHeight;
  const nowBeat = currentBeat();
  updateTimelineUi();
  const pxPerPitch = width / (HIGH_NOTE - LOW_NOTE + 1);
  const visibleBeats = visibleBeatsForSize(width, height);
  const pxPerBeat = height / visibleBeats;
  const candidates = [...visibleRollNotes(nowBeat, visibleBeats)].reverse();

  return candidates.find((note) => {
    const offset = playheadBottomOffset(elements.keyboard);
    const noteY = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height, offset);
    const noteHeight = noteVisualHeight(note, pxPerBeat);
    const noteX = (note.pitch - LOW_NOTE) * pxPerPitch;
    return x >= noteX && x <= noteX + pxPerPitch && y >= noteY - noteHeight && y <= noteY;
  });
}

function barIndexFromRollY(y) {
  const width = elements.canvas.clientWidth;
  const height = elements.canvas.clientHeight;
  const nowBeat = currentBeat();
  const visibleBeats = visibleBeatsForSize(width, height);
  const pxPerBeat = height / visibleBeats;
  const offset = playheadBottomOffset(elements.keyboard);
  const beat = nowBeat + (playheadY(height, offset) - y) / pxPerBeat;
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
  const icon = elements.toggleSidebar.querySelector(".sidebarToggleIcon");
  if (icon) {
    icon.textContent = collapsed ? "☰" : "✕";
  }
  if (collapsed) {
    elements.toggleSidebar.title = "Открыть панель настроек и прогресса";
    elements.toggleSidebar.setAttribute("aria-label", "Открыть панель настроек и прогресса");
  } else {
    elements.toggleSidebar.title = "Закрыть панель";
    elements.toggleSidebar.setAttribute("aria-label", "Закрыть панель");
  }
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
  const visibleBeats = visibleBeatsForSize(width, height);
  const pxPerBeat = height / visibleBeats;
  const playheadOffset = playheadBottomOffset(elements.keyboard);

  drawRollBackground(width, height);
  ctx.fillRect(0, 0, width, height);
  drawGrid(width, height, pxPerPitch, pxPerBeat, nowBeat, visibleBeats, playheadOffset);
  drawBarSelection(width, height, pxPerBeat, nowBeat, playheadOffset);
  drawCountIn(width, height);

  for (const note of visibleRollNotes(nowBeat, visibleBeats)) {
    const y = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height, playheadOffset);
    const noteHeight = noteVisualHeight(note, pxPerBeat);
    if (y + noteHeight < -40 || y - noteHeight > height) {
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
  ctx.moveTo(0, playheadY(height, playheadOffset));
  ctx.lineTo(width, playheadY(height, playheadOffset));
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function drawGrid(width, height, pxPerPitch, pxPerBeat, nowBeat, visibleBeats = MAX_VISIBLE_BEATS, playheadOffset = 80) {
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

    // P15: Draw faint octave labels (C1, C2, ...) at the top edge
    if (isOctaveC && pxPerPitch >= 15) {
      ctx.fillStyle = colorWithAlpha(themeColor("--muted", "#a9b1ba"), 0.48);
      ctx.font = "500 10px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(pitchName(pitch), x, 3);
    }
  }

  ctx.strokeStyle = themeColor("--roll-line", "#343c44");
  const firstBeat = Math.floor(nowBeat);
  for (let beat = firstBeat; beat < firstBeat + visibleBeats + 2; beat += 1) {
    const y = beatToRollY(beat, nowBeat, pxPerBeat, height, playheadOffset);
    const isBar = beat % songBeatsPerBar() === 0;
    ctx.strokeStyle = isBar ? themeColor("--roll-bar", "#4a5661") : themeColor("--roll-line", "#343c44");
    ctx.lineWidth = isBar ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();

    // P15: Draw faint beat/bar numbers at the left edge
    if (isBar && pxPerBeat >= 28 && y > 10 && y < height - 10) {
      ctx.fillStyle = colorWithAlpha(themeColor("--muted", "#a9b1ba"), 0.40);
      ctx.font = "500 9px system-ui";
      ctx.textAlign = "start";
      ctx.textBaseline = "middle";
      ctx.fillText(String(Math.round(beat)), 4, y - 1);
    }
  }
}

function drawBarSelection(width, height, pxPerBeat, nowBeat, playheadOffset = 80) {
  const selection = state.barSelection;
  if (!selection) {
    return;
  }
  const top = beatToRollY(selection.endBeat, nowBeat, pxPerBeat, height, playheadOffset);
  const bottom = beatToRollY(selection.startBeat, nowBeat, pxPerBeat, height, playheadOffset);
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
  // P15: Increased minimum width from 8→14 and height from 20→24
  // to avoid drawing unreadably tiny labels.
  if (width < 14 || height < 24) {
    return;
  }
  const label = pitchName(note.pitch);
  // P15: Raised minimum from 9→10 for better readability on small screens.
  const fontSize = Math.max(10, Math.min(13, width - 2));
  ctx.save();
  ctx.translate(x + width / 2, y + height - 4);
  ctx.font = `700 ${fontSize}px system-ui`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = "rgba(5, 7, 10, 0.58)";
  const labelWidth = Math.min(width - 4, ctx.measureText(label).width + 10);
  fillRoundedRect(-labelWidth / 2, -fontSize - 2, labelWidth, fontSize + 6, 5);
  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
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
    elements.inputStatus.textContent = `Калибровка отменена · ${formatLatencyMs(state.latency.latencyMs)}`;
    updateLatencyUi();
    return;
  }
  state.latency = startLatencyCalibration(state.latency);
  elements.inputStatus.textContent = "Задержка: нажмите Play и нажимайте клавиши под метроном 8 раз.";
  updateLatencyUi();
}

function handleLatencyTap() {
  if (!state.latency.active) {
    return false;
  }
  if (!state.playing || performance.now() < state.countInUntil) {
    elements.inputStatus.textContent = "Задержка: сначала нажмите Play, затем нажимайте клавиши под метроном.";
    return true;
  }
  const result = recordLatencyTap(state.latency, currentBeat(), secondsPerBeat());
  state.latency = result.profile;
  if (!result.accepted) {
    elements.inputStatus.textContent = "Задержка: нажимайте ближе к щелчку метронома.";
    updateLatencyUi();
    return true;
  }
  if (result.done) {
    elements.inputStatus.textContent = `Задержка откалибрована: ${formatLatencyMs(state.latency.latencyMs)}`;
  } else {
    const progress = latencyProgress(state.latency);
    elements.inputStatus.textContent = `Задержка: ${progress.collected}/${progress.required} нажатий`;
  }
  updateLatencyUi();
  return true;
}

function updateLatencyUi() {
  elements.latencyValue.textContent = formatLatencyMs(state.latency.latencyMs);
  elements.latencyButton.textContent = state.latency.active ? "Отменить калибровку" : "Калибровать задержку";
}

function syncEvaluationState() {
  state.stats = evaluationStats(state.evaluation);
  state.judgedNotes = state.evaluation.judgedNoteIds;
}

function flashKey(pitch) {
  state.activePitches.add(pitch);
  updateKeyboard();
  const timerId = setTimeout(() => {
    state.activePitches.delete(pitch);
    state.flashTimers.delete(timerId);
    updateKeyboard();
  }, 140);
  state.flashTimers.add(timerId);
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

// ---------------------------------------------------------------------------
// P14: Progress-First UX — session summary & next chunk recommendation
// ---------------------------------------------------------------------------

/**
 * Show a session summary banner after finishing practice/wait attempt.
 * Only called on the final repeat iteration, not on loop repeats.
 */
function showSessionSummary(summary, chunkName) {
  if (!elements.sessionSummaryBanner) return;

  const rec = sessionRecommendation(summary, chunkName);
  const tempoPart = summary.nextTempoPercent !== undefined ? ` · Темп ${summary.nextTempoPercent}%` : "";

  elements.sessionSummaryText.textContent =
    `П:${summary.hits} М:${summary.misses} Л:${summary.extras} · ${summary.accuracy}%${tempoPart} — ${rec.text}`;
  elements.sessionSummaryBanner.hidden = false;
  elements.sessionSummaryBanner.classList.add("sessionSummaryBanner--visible");

  // Auto-hide after 12 seconds (long enough to read, not annoying)
  if (state._sessionSummaryTimer) clearTimeout(state._sessionSummaryTimer);
  state._sessionSummaryTimer = setTimeout(() => {
    dismissSessionSummary();
  }, 12000);
}

function dismissSessionSummary() {
  if (state._sessionSummaryTimer) {
    clearTimeout(state._sessionSummaryTimer);
    state._sessionSummaryTimer = null;
  }
  if (elements.sessionSummaryBanner) {
    elements.sessionSummaryBanner.classList.remove("sessionSummaryBanner--visible");
    elements.sessionSummaryBanner.hidden = true;
  }
}

function updateModeHelp() {
  const mode = elements.modeSelect.value;
  const texts = {
    demo: "Просмотр без оценки.",
    practice: "Играйте вместе, ошибки считаются.",
    wait: "Песня ждёт правильные ноты.",
  };
  elements.modeHelp.textContent = texts[mode] || "";
  // Announce mode change to screen readers
  const modeLabels = { demo: "Режим Просмотр", practice: "Режим Практика", wait: "Режим Ожидание" };
  if (modeLabels[mode]) {
    announce(modeLabels[mode]);
  }
}

function handleFirstLoad() {
  if (state._firstLoadHandled || !state.arrangement) {
    return;
  }
  state._firstLoadHandled = true;

  // Announce song loaded
  if (state.song) {
    announce(`Загружена песня: ${state.song.title}. ${state.arrangement.practiceChunks.length} фрагментов для практики.`);
  }
}

function finishPractice() {
  if (elements.modeSelect.value === "demo") {
    updateStats();
    const msg = shouldContinueLoop(state.currentRepeat, state.repeatCount)
      ? `${loopStatus(state.currentRepeat, state.repeatCount)} · Просмотр завершён.`
      : "Просмотр завершён. Переключитесь в Практику, когда будете готовы сыграть.";
    elements.practiceSummary.textContent = msg;
    announce("Просмотр завершён.");
    return shouldContinueLoop(state.currentRepeat, state.repeatCount);
  }
  const expected = visibleNotes().length;
  const summary = summarizePractice(state.stats, expected, Number(elements.tempoSlider.value));
  updateStats();
  const modeLabel = elements.modeSelect.value === "wait" ? "Ожидание" : loopStatus(state.currentRepeat, state.repeatCount);
  elements.practiceSummary.textContent = `${modeLabel} · ${summary.accuracy}% · ${summary.message}`;
  // Announce practice result (only final, not every repeat iteration)
  if (!shouldContinueLoop(state.currentRepeat, state.repeatCount)) {
    announce(`Практика завершена. Точность ${summary.accuracy}%. ${summary.message}`);
    // P14: Show session summary banner on final repeat
    const chunk = selectedChunk();
    const chunkName = chunk.id === "__full__" ? "Вся песня" : (chunk.name || chunk.id);
    showSessionSummary(summary, chunkName);
  }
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
  const now = performance.now();
  const countingIn = now < state.countInUntil;
  // During count-in, always click — count-in IS a metronome.
  // Otherwise respect the metronome toggle.
  if (!countingIn && !elements.metronomeToggle.checked) {
    return;
  }
  const metronomeBeat = countingIn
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
    ? `${note.hand === "left" ? "Левая" : "Правая"} · ${pitchName(note.pitch)} · доля ${formatBeat(note.startBeat)} · ${formatBeat(note.durationBeats)} долей · увер. ${confidenceLabel(note.confidence)}`
    : "Выберите ноту на piano roll.";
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
  elements.audioJobStatus.textContent = `Статус: ${state.audioJob.status ?? "неизвестно"}`;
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
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("role", "img");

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
    startBtn.textContent = "Старт";
    startBtn.type = "button";
    startBtn.className = "exerciseStartBtn";
    startBtn.title = `Начать упражнение: ${ex.label}`;
    startBtn.setAttribute("aria-label", `Начать упражнение: ${ex.label}`);
    startBtn.addEventListener("click", () => startExercise(ex));

    item.setAttribute("aria-label", `${ex.label}: ${ex.description}`);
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

const audio = new AudioEngine();

// -----------------------------------------------------------------------
// P32: Page-load sample preload
// -----------------------------------------------------------------------
// Start decoding piano samples as soon as possible after the module
// initialises, without blocking the UI and without ever producing sound.
// Uses requestIdleCallback so the browser can defer work until it's idle;
// falls back to setTimeout when the callback is unavailable (Safari < 15).
function schedulePreload() {
  const run = () => {
    audio.preloadSamples().catch(() => {
      // Silently ignore — preload is best-effort.
      // warmupSamples() on song load or Play will retry.
    });
  };

  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(run, { timeout: 2000 });
  } else {
    setTimeout(run, 250);
  }
}

// -----------------------------------------------------------------------
// P32: User-gesture resume fallback
// -----------------------------------------------------------------------
// Some browsers (notably Safari / iOS) require a user gesture before
// AudioContext.resume() succeeds.  Register a one-shot handler on the
// first pointer or key event so that by the time the user clicks Play
// or presses a key, the context is already running and samples are ready.
function installGestureResume() {
  if (audio._gestureResumeInstalled) return;
  audio._gestureResumeInstalled = true;

  const ATTEMPT_RESUME = (event) => {
    // Don't interfere with form controls or dialogs
    if (event.target && isFormControl(event.target)) return;
    // Don't process events inside open dialogs
    if (event.target && event.target.closest("dialog[open]")) return;

    audio.resume().then(() => {
      // Also trigger warmup to load samples if preload didn't succeed yet
      audio.warmupSamples().catch(() => {});
    }).catch(() => {});

    document.removeEventListener("pointerdown", ATTEMPT_RESUME);
    document.removeEventListener("keydown", ATTEMPT_RESUME);
    document.removeEventListener("touchstart", ATTEMPT_RESUME);
  };

  document.addEventListener("pointerdown", ATTEMPT_RESUME, { once: false, passive: true });
  document.addEventListener("keydown", ATTEMPT_RESUME, { once: false, passive: true });
  document.addEventListener("touchstart", ATTEMPT_RESUME, { once: false, passive: true });
}

schedulePreload();
installGestureResume();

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
    sources.push({ label: "Нормализовано", path: artifacts.normalizedAudio });
  }
  if (state.audioJob.source?.path) {
    sources.push({ label: "Оригинал", path: state.audioJob.source.path });
  }

  // Stems
  const stems = artifacts.stems;
  if (stems && typeof stems === "object") {
    for (const [name, path] of Object.entries(stems)) {
      if (path) {
        sources.push({ label: `Дорожка: ${name}`, path: String(path) });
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
  if (!isAuthenticated()) {
    elements.songMeta.textContent = "Войдите, чтобы сохранять проекты.";
    return;
  }
  try {
    const snapshot = buildProjectSnapshot(state);
    const result = await saveProject(snapshot);
    elements.songMeta.textContent = `${state.song.title} · Сохранено: ${result.id}`;
  } catch (error) {
    elements.songMeta.textContent = `Ошибка сохранения: ${error.message}`;
    // Fallback to JSON export
    exportJson();
  }
}

async function handleOpenProjectDialog() {
  if (!isAuthenticated()) {
    elements.projectDialog.showModal();
    elements.projectList.innerHTML = '<p class="projectAuthRequired">Войдите в аккаунт, чтобы сохранять и открывать проекты.</p>';
    // Focus close button for keyboard navigation
    requestAnimationFrame(() => elements.projectDialogClose.focus());
    return;
  }
  elements.projectDialog.showModal();
  elements.projectList.innerHTML = '<p class="projectLoading">Загрузка проектов...</p>';
  requestAnimationFrame(() => elements.projectDialogClose.focus());
  try {
    const projects = await listProjects();
    renderProjectList(projects);
  } catch (error) {
    elements.projectList.innerHTML = `<p class="projectError">Не удалось загрузить проекты: ${error.message}</p>`;
  }
}

function renderProjectList(projects) {
  if (!projects || projects.length === 0) {
    elements.projectList.innerHTML = '<p class="projectEmpty">Нет сохранённых проектов.<br>Загрузите MIDI и нажмите «Сохранить проект».</p>';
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
    loadBtn.textContent = "Загрузить";
    loadBtn.type = "button";
    loadBtn.title = `Загрузить проект «${entry.title || entry.id}»`;
    loadBtn.addEventListener("click", async () => {
      elements.projectDialog.close();
      await handleLoadProject(entry.id);
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "Удалить";
    deleteBtn.type = "button";
    deleteBtn.title = `Удалить проект "${entry.title || entry.id}"`;
    deleteBtn.addEventListener("click", async () => {
      const name = entry.title || entry.id;
      const confirmed = await showConfirmDialog(
        "Удалить проект?",
        `Проект «${name}» будет удалён безвозвратно. Это действие нельзя отменить.`
      );
      if (!confirmed) return;
      try {
        await deleteProject(entry.id);
        const updated = await listProjects();
        renderProjectList(updated);
      } catch (err) {
        elements.projectList.innerHTML = `<p class="projectError">Ошибка удаления: ${err.message}</p>`;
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
    elements.songMeta.textContent = "Загружаю проект...";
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
    elements.songMeta.textContent = `${state.song.title} · Загружено из проекта`;
    // P31: Warm up audio samples after project load so first Play is instant
    audio.warmupSamples().catch(() => {});
  } catch (error) {
    elements.songMeta.textContent = `Ошибка загрузки: ${error.message}`;
  }
}

// -----------------------------------------------------------------------
// Auth UI handlers
// -----------------------------------------------------------------------

let _authMode = "login";

function setAuthMode(mode) {
  _authMode = mode;
  const isLogin = mode === "login";
  elements.authLoginTab.classList.toggle("active", isLogin);
  elements.authRegisterTab.classList.toggle("active", !isLogin);
  elements.authLoginTab.setAttribute("aria-selected", String(isLogin));
  elements.authRegisterTab.setAttribute("aria-selected", String(!isLogin));
  elements.authEmailLabel.hidden = isLogin;
  elements.authSubmit.textContent = isLogin ? "Войти" : "Зарегистрироваться";
  elements.authError.hidden = true;
}

function handleAuthButtonClick() {
  if (isAuthenticated()) {
    logout();
    return;
  }
  // Reset form
  elements.authUsername.value = "";
  elements.authPassword.value = "";
  elements.authEmail.value = "";
  elements.authError.hidden = true;
  setAuthMode("login");
  elements.authDialog.showModal();
  // Focus username field after dialog opens
  requestAnimationFrame(() => elements.authUsername.focus());
}

async function handleAuthSubmit() {
  const username = elements.authUsername.value.trim();
  const password = elements.authPassword.value;
  if (!username || !password) {
    elements.authError.textContent = "Имя пользователя и пароль обязательны.";
    elements.authError.hidden = false;
    elements.authError.focus();
    return;
  }

  elements.authSubmit.disabled = true;
  elements.authError.hidden = true;

  try {
    if (_authMode === "register") {
      const email = elements.authEmail.value.trim();
      await register(username, password, email);
      // Auto-login after successful registration
      await login(username, password);
    } else {
      await login(username, password);
    }
    elements.authDialog.close();
  } catch (error) {
    elements.authError.textContent = error.message || "Ошибка входа. Проверьте данные.";
    elements.authError.hidden = false;
    elements.authError.focus();
  } finally {
    elements.authSubmit.disabled = false;
  }
}

function updateAuthUi() {
  const authenticated = isAuthenticated();
  const user = getStoredUser();
  elements.authButton.textContent = authenticated ? "Выйти" : "Войти";
  elements.authButton.classList.toggle("loggedIn", authenticated);
  elements.authStatus.textContent = user ? user.username : "";
  elements.authStatus.title = user ? `Вошли как ${user.username}` : "";
}

// -----------------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------------

window.addEventListener("resize", draw);

// Auto-resume AudioContext when the page becomes visible again
// after system sleep / tab switch.  If the context was closed by the
// browser during sleep, the next user interaction (Play, key press)
// will recreate it via audio.resume().
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    audio.resume();
  }
});

// -----------------------------------------------------------------------
// Test-only hook — not user-visible, used by E2E tests to load demo song
// -----------------------------------------------------------------------
window.__PIANO_TRAINER_TEST__ = { loadDemoSong };
