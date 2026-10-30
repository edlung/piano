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
import { handModeLabel } from "./hand-mode.js";
import {
  allExpectedAtBeatJudged,
  expectedNotesAtBeat,
  nextExpectedBeat,
  restBetween,
} from "./wait-mode.js";
import { createDemoMidi } from "./demo-song.js";
import { createMockAudioJob } from "./mock-audio-job.js";
import { createAudioPipelineCommand } from "./audio-command.js";
import {
  authFetch,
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
  getAudioImportResult,
  startImportRecovery,
  getAudioImportStatus,
  timelineTrackToSong,
  validateAudioImportInput,
} from "./audio-import.js";
import { createAudioImportUI } from "./audio-import-ui.js";
import { pollLegacyAudioJob } from "./legacy-audio-job-poll.js";
import { updateState } from "./state-store.js";
import {
  arrangementTransposeSemitones,
  buildProjectSnapshot,
  createProjectDocumentId,
  restoreProjectState,
} from "./project-store.js";
import { createTimeMap } from "./musical-time.js";
import { neededPitchRange } from "./sample-cache.js";
import { createNoteIndex } from "./note-index.js";
import { createRenderProfile } from "./render-profile.js";
import {
  fitPitchWindow,
  fullPitchWindow,
  keyMetrics,
  panPitchWindow,
  pitchWindowContains,
  revealPitch,
  whitePitchesIn,
  zoomPitchWindow,
} from "./pitch-window.js";
import { describeReport, normalizeSong } from "./note-input.js";
import { createTransport } from "./transport.js";
import { AudioEngine } from "./audio-engine.js";
import { openMidiInNeothesia } from "./neothesia.js";
import {
  barSelectionLabel,
  beatToRollY,
  clampBeat,
  colorWithAlpha,
  formatBeat,
  formatSemitones,
  isBlackPitch,
  isFormControl,
  isTypingControl,
  makeAudioUrl,
  noteVisualHeight,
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

/**
 * Typed DOM lookups (D8).
 *
 * `querySelector` returns `Element`, on which `.value`, `.checked`,
 * `.disabled` and `.dataset` do not exist — so a type check over this file
 * drowned in 150 false complaints and told us nothing.  Building the element
 * map with the real element types makes the check worth running: a typo in a
 * property name or a `.value` on a plain div is now an error.
 */
const dom = {
  /** @param {string} selector @returns {HTMLElement} */
  el: (selector) => /** @type {HTMLElement} */ (document.querySelector(selector)),
  /** @param {string} selector @returns {HTMLInputElement} */
  input: (selector) => /** @type {HTMLInputElement} */ (document.querySelector(selector)),
  /** @param {string} selector @returns {HTMLSelectElement} */
  select: (selector) => /** @type {HTMLSelectElement} */ (document.querySelector(selector)),
  /** @param {string} selector @returns {HTMLButtonElement} */
  button: (selector) => /** @type {HTMLButtonElement} */ (document.querySelector(selector)),
  /** @param {string} selector @returns {HTMLDialogElement} */
  dialog: (selector) => /** @type {HTMLDialogElement} */ (document.querySelector(selector)),
  /** @param {string} selector @returns {HTMLCanvasElement} */
  canvas: (selector) => /** @type {HTMLCanvasElement} */ (document.querySelector(selector)),
  /** @param {string} selector @returns {HTMLTextAreaElement} */
  textarea: (selector) => /** @type {HTMLTextAreaElement} */ (document.querySelector(selector)),
};

const elements = {
  shell: dom.el(".shell"),
  // Sidebar toggle removed
  toggleSidebar: dom.button("#toggleSidebarButton"),
  file: dom.input("#midiFile"),
  audioJobFile: dom.input("#audioJobFile"),
  audioImportButton: dom.button("#audioImportButton"),
  audioImportDialog: dom.dialog("#audioImportDialog"),
  audioImportClose: dom.button("#audioImportCloseButton"),
  audioImportCancel: dom.button("#audioImportCancelButton"),
  audioImportGenerate: dom.button("#audioImportGenerateButton"),
  audioImportYoutubeTab: dom.button("#audioImportYoutubeTab"),
  audioImportFileTab: dom.button("#audioImportFileTab"),
  youtubeImportPanel: dom.el("#youtubeImportPanel"),
  youtubeUrlInput: dom.input("#youtubeUrlInput"),
  audioDropzone: dom.el("#audioDropzone"),
  audioUploadInput: dom.input("#audioUploadInput"),
  audioDropzoneText: dom.el("#audioDropzoneText"),
  audioImportProgress: dom.el("#audioImportProgress"),
  audioImportProgressBar: dom.el("#audioImportProgressBar"),
  audioImportStatus: dom.el("#audioImportStatus"),
  audioImportError: dom.el("#audioImportError"),
  audioImportSuccess: dom.el("#audioImportSuccess"),
  audioImportDemucsToggle: dom.input("#audioImportDemucsToggle"),
  mockAudioJob: dom.button("#mockAudioJobButton"),
  arrangementFile: dom.input("#arrangementFile"),
  demoSong: dom.el("#demoSongButton"),
  songMeta: dom.el("#songMeta"),
  play: dom.button("#playButton"),
  stop: dom.button("#stopButton"),
  modeSelect: dom.select("#modeSelect"),
  tempoSlider: dom.input("#tempoSlider"),
  tempoValue: dom.el("#tempoValue"),
  transposeSelect: dom.select("#transposeSelect"),
  chunkSelect: dom.select("#chunkSelect"),
  loopSelect: dom.button("#loopSelect"),
  handModeSelect: dom.select("#handModeSelect"),
  countInToggle: dom.input("#countInToggle"),
  metronomeToggle: dom.input("#metronomeToggle"),
  midiButton: dom.button("#midiButton"),
  exportMidi: dom.button("#exportMidiButton"),
  openNeothesia: dom.button("#openNeothesiaButton"),
  exportJson: dom.button("#exportJsonButton"),
  exportReport: dom.button("#exportReportButton"),
  canvas: dom.canvas("#rollCanvas"),
  zoomIn: dom.button("#zoomInButton"),
  zoomOut: dom.button("#zoomOutButton"),
  zoomFit: dom.button("#zoomFitButton"),
  zoomValue: dom.el("#zoomValue"),
  midiStatusButton: dom.button("#midiStatusButton"),
  updateBanner: dom.el("#updateBanner"),
  updateBannerText: dom.el("#updateBannerText"),
  updateApply: dom.button("#updateApplyButton"),
  updateDismiss: dom.button("#updateDismissButton"),
  midiStatusText: dom.el("#midiStatusText"),
  timelineBar: dom.el(".timelineBar"),
  timelineTrack: dom.el("#timelineTrack"),
  timelineChunks: dom.el("#timelineChunks"),
  timelineBars: dom.el("#timelineBars"),
  timelineSelection: dom.el("#timelineSelection"),
  timelinePlayhead: dom.el("#timelinePlayhead"),
  timelineSlider: dom.input("#timelineSlider"),
  timelineValue: dom.el("#timelineValue"),
  keyboard: dom.el("#keyboard"),
  rightCount: dom.el("#rightCount"),
  leftCount: dom.el("#leftCount"),
  chunkCount: dom.el("#chunkCount"),
  difficultyScore: dom.el("#difficultyScore"),
  transposeValue: dom.el("#transposeValue"),
  keyValue: dom.el("#keyValue"),
  chunkChordValue: dom.el("#chunkChordValue"),
  chordStrip: dom.el("#chordStrip"),
  audioJobStatus: dom.el("#audioJobStatus"),
  audioCommandPanel: dom.el("#audioCommandPanel"),
  audioCommandStatus: dom.el("#audioCommandStatus"),
  audioCommandText: dom.el("#audioCommandText"),
  mockAudioUpload: dom.input("#mockAudioUploadToggle"),
  realAudioUpload: dom.input("#realAudioUploadToggle"),
  runAudioUpload: dom.button("#runAudioUploadButton"),
  copyAudioCommand: dom.button("#copyAudioCommandButton"),
  audioJobStages: dom.el("#audioJobStages"),
  hitCount: dom.el("#hitCount"),
  missCount: dom.el("#missCount"),
  extraCount: dom.el("#extraCount"),
  accuracyValue: dom.el("#accuracyValue"),
  practiceSummary: dom.el("#practiceSummary"),
  masteredCount: dom.el("#masteredCount"),
  attemptCount: dom.el("#attemptCount"),
  bestChunkValue: dom.el("#bestChunkValue"),
  lastTempoValue: dom.el("#lastTempoValue"),
  resetProgress: dom.button("#resetProgressButton"),
  tutorMessage: dom.el("#tutorMessage"),
  focusChunk: dom.button("#focusChunkButton"),
  exerciseList: dom.el("#exerciseList"),
  exerciseItems: dom.el("#exerciseItems"),
  inputStatus: dom.el("#inputStatus"),
  latencyValue: dom.el("#latencyValue"),
  latencyButton: dom.button("#latencyButton"),
  editorStatus: dom.el("#editorStatus"),
  pitchDown: dom.button("#pitchDownButton"),
  pitchUp: dom.button("#pitchUpButton"),
  timeBack: dom.button("#timeBackButton"),
  timeForward: dom.button("#timeForwardButton"),
  shorter: dom.button("#shorterButton"),
  longer: dom.button("#longerButton"),
  undo: dom.button("#undoButton"),
  deleteNote: dom.button("#deleteNoteButton"),
  lowConfidenceCount: dom.el("#lowConfidenceCount"),
  lowChordCount: dom.el("#lowChordCount"),
  noteConfidenceAvg: dom.el("#noteConfidenceAvg"),
  chordConfidenceAvg: dom.el("#chordConfidenceAvg"),
  reviewStatusValue: dom.el("#reviewStatusValue"),
  selectedConfidence: dom.el("#selectedConfidence"),
  selectedChordConfidence: dom.el("#selectedChordConfidence"),
  nextLowConfidence: dom.button("#nextLowConfidenceButton"),
  nextLowChord: dom.button("#nextLowChordButton"),
  acceptNote: dom.button("#acceptNoteButton"),
  acceptChord: dom.button("#acceptChordButton"),
  acceptAllNotes: dom.button("#acceptAllNotesButton"),
  acceptAllChords: dom.button("#acceptAllChordsButton"),
  muteChord: dom.button("#muteChordButton"),
  chordRootSelect: dom.select("#chordRootSelect"),
  chordQualitySelect: dom.select("#chordQualitySelect"),
  applyChord: dom.button("#applyChordButton"),
  audioPreviewPanel: dom.el("#audioPreviewPanel"),
  audioPreviewList: dom.el("#audioPreviewList"),
  saveProject: dom.button("#saveProjectButton"),
  loadProject: dom.button("#loadProjectButton"),
  projectDialog: dom.dialog("#projectDialog"),
  projectList: dom.el("#projectList"),
  projectDialogClose: dom.button("#projectDialogClose"),
  // Auth removed
  modeHelp: dom.el("#modeHelp"),
  // Confirm dialog
  confirmDialog: dom.dialog("#confirmDialog"),
  confirmDialogTitle: dom.el("#confirmDialogTitle"),
  confirmDialogMessage: dom.el("#confirmDialogMessage"),
  confirmDialogCancel: dom.button("#confirmDialogCancel"),
  confirmDialogOk: dom.button("#confirmDialogOk"),
  // Accessibility live region
  practiceAnnouncement: dom.el("#practiceAnnouncement"),
  // P14: progress-first UX elements
  sessionSummaryBanner: dom.el("#sessionSummaryBanner"),
  sessionSummaryText: dom.el("#sessionSummaryText"),
  sessionSummaryDismiss: dom.button("#sessionSummaryDismiss"),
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
  // Touch gesture tracking for mobile scroll / long-press
  pointerStartX: 0,
  pointerStartY: 0,
  pointerStartTime: 0,
  pointerStartBeat: 0,
  pointerGesture: null, // null | 'note' | 'scroll' | 'bar-select'
  previousChunkSelection: null,
  // D2/D3: the document's time map, the validation report of the input it
  // came from, and the generation the audio engine is currently playing.
  timeMap: createTimeMap({}),
  // D7: one pitch window shared by the roll and the on-screen keys.
  pitchWindow: fullPitchWindow(),
  focusedKeyPitch: 60,
  // D3/D6: interval index per hand mode, rebuilt when the arrangement changes.
  noteIndex: null,
  arrangementVersion: 0,
  inputReport: null,
  waitRest: null,
  audioGeneration: 0,
  countingIn: false,
  lastMetronomeBeat: null,
  currentRepeat: 1,
  repeatCount: 1,
  beatAtStart: 0,
  tempoPercent: Number(elements.tempoSlider.value),
  animation: null,
  ticker: null,
  pendingDraw: null,
  canvasSize: { width: 0, height: 0, ratio: 0 },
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
  baseArrangement: null,
  documentId: null,
  revision: 0,
  provenance: null,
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

// ---------------------------------------------------------------------------
// Playback clock and transport (D3)
// ---------------------------------------------------------------------------

const transport = createTransport({ timeMap: state.timeMap });

// D6: the renderer times its own work so the p95 budget is a measurement
// rather than a claim.  `?profile=1` draws the readout on the roll; the same
// numbers are always available through window.pianoDiagnostics().
const renderProfile = createRenderProfile();
const showRenderProfile = new URLSearchParams(window.location.search).has("profile");

// The palette lives in static CSS variables, but getComputedStyle forces a
// style recalculation, and the roll used to ask for a colour once per note per
// frame.  Read each variable once and keep it until the canvas is resized.
// Declared here because the module's own startup draw reads it.
const themeColors = new Map();

// The background and the 88 pitch lines do not move with the playhead, so they
// are drawn once into an offscreen layer and blitted per frame (D6: Canvas
// caching).  The layer is rebuilt only when the canvas size changes.
const gridLayer = { canvas: null, width: 0, height: 0, ratio: 0, low: 0, span: 0 };

// Reading element geometry forces layout, so the roll measures itself only
// when something could have changed it (D1: the 60 Hz clock must not drag the
// whole app with it).
let layoutDirty = true;
let playheadOffsetCache = 80;

function invalidateLayout() {
  layoutDirty = true;
}

/**
 * One place to read the measured numbers from the page: render percentiles,
 * the decoded-sample budget, note counts and the transport clock.  Used by the
 * profile overlay and by browser checks instead of guessing from the UI.
 */
/** @type {any} */ (window).pianoDiagnostics = () => ({
  render: renderProfile.summary(),
  samples: audio.cacheStats(),
  notes: {
    total: state.noteIndex?.both.length ?? 0,
    inChunk: state.arrangement ? visibleNotes().length : 0,
    inRollWindow: lastRollNoteCount,
    handMode: elements.handModeSelect.value,
    neededRange: audio.neededRange,
  },
  transport: transport.inspect(),
  time: {
    tempoEvents: state.timeMap.tempoEvents.length,
    meterEvents: state.timeMap.meterEvents.length,
    barLengthBeats: state.timeMap.barLengthAtBeat(0),
  },
  input: state.inputReport,
});

// The audio clock owns time whenever it is running.  Before the browser
// unlocks audio — or when it blocks it outright — practice still has to work,
// so the wall clock stands in; the transport is re-anchored on the switch so
// the playhead cannot jump between the two time bases.
let clockSource = null;
let clockSeconds = 0;

function audioClockRunning() {
  const context = audio.context;
  return Boolean(context && context.state === "running");
}

function audioNow() {
  const running = audioClockRunning();
  const source = running ? "audio" : "wall";
  const seconds = running ? audio.context.currentTime : performance.now() / 1000;
  if (source !== clockSource) {
    const beat = clockSource === null ? null : transport.currentBeat(clockSeconds);
    clockSource = source;
    clockSeconds = seconds;
    if (beat !== null) {
      transport.seek(beat, seconds);
      releaseScheduledAudio();
    }
    return seconds;
  }
  clockSeconds = seconds;
  return seconds;
}

/** Playback rate: 1 = written tempo, 0.7 = the 70 % practice tempo. */
function tempoScale() {
  const scale = Number(state.tempoPercent) / 100;
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/**
 * Release what this app scheduled.  Pending voices never sound; sounding ones
 * get the short release ramp.  `pendingOnly` keeps sounding notes ringing,
 * which is what a loop repeat or a new attempt wants.
 */
function releaseScheduledAudio({ pendingOnly = false } = {}) {
  audio.releaseVoices({ pendingOnly });
}

/** Hand the current document, tempo and note selection to the transport. */
function syncTransport(now) {
  transport.setTimeMap(state.timeMap, now);
  transport.setTempoScale(tempoScale(), now);
  transport.setNotes(visibleNotes());
}

function clearFlashTimers() {
  for (const timerId of state.flashTimers) {
    clearTimeout(timerId);
  }
  state.flashTimers.clear();
}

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
[elements.projectDialog, elements.audioImportDialog, elements.confirmDialog].forEach((dlg) => {
  if (!dlg) return;
  closeDialogOnEscape(dlg);
  closeDialogOnBackdrop(dlg);
});
// Every way the import dialog closes (Escape, backdrop, native cancel, the
// close/cancel buttons, script) ends in this event: the import controller
// abandons the running import there, so no late result can apply later.
elements.audioImportDialog?.addEventListener("close", () => audioImport.handleDialogClosed());
// Recovery policy: imports left behind by a page that is gone (closed tab,
// crash, lost response) and explicit pending cancellations are cancelled —
// at load and periodically while the app is open; unstarted reservations
// never run.  Imports owned by a live page are left alone.
startImportRecovery();

/**
 * A newer document is taking over the workspace: pending imports and legacy
 * job polls must never replace it afterwards.
 */
function claimDocumentOwnership() {
  audioImport.invalidateForNewDocument();
  stopLegacyPoll();
}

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
    // Seek relative to where the playhead is now, not to where the attempt
    // started: during playback those are different beats.
    seekToBeat(currentBeat() - 1, { selectFullSong: true });
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    seekToBeat(currentBeat() + 1, { selectFullSong: true });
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
updateZoomUi();
drawEmpty();
initKeyboardToggle();
elements.countInToggle.checked = false;
elements.metronomeToggle.checked = false;
// P9: initialize mode help text
updateModeHelp();

elements.toggleSidebar.addEventListener("click", toggleSidebar);
// P13: Sidebar skip-link — expand sidebar when target is hidden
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
  if (transport.playing || transport.paused) {
    transport.setNotes(visibleNotes());
    transport.seek(state.beatAtStart, audioNow());
    releaseScheduledAudio();
  }
  updateHarmonyUi();
  updateProgressUi();
  draw();
});
elements.handModeSelect.addEventListener("change", () => {
  // Hands are part of the progress identity, and of what the transport plays.
  refreshProgressKey();
  if (transport.playing || transport.paused) {
    transport.setNotes(visibleNotes());
    releaseScheduledAudio({ pendingOnly: true });
  }
  updateProgressUi();
  updateStats();
  draw();
});
elements.zoomIn.addEventListener("click", () => zoomPitch(0.6));
elements.zoomOut.addEventListener("click", () => zoomPitch(1 / 0.6));
elements.zoomFit.addEventListener("click", fitPitchWindowToSong);
elements.keyboard.addEventListener("keydown", handleKeyboardGroupKeyDown);
elements.keyboard.addEventListener("wheel", (event) => {
  if (!event.deltaY) {
    return;
  }
  // Wheel over the keys pans the shared pitch window; with Shift, by octaves.
  event.preventDefault();
  setPitchWindow(panPitchWindow(state.pitchWindow, Math.sign(event.deltaY) * (event.shiftKey ? 12 : 2)));
}, { passive: false });
elements.midiButton.addEventListener("click", connectMidi);
elements.midiStatusButton.addEventListener("click", connectMidi);

// D8: a new service worker waits until the user accepts it, so an update
// cannot replace the app in the middle of a practice attempt.
let waitingWorker = null;

window.addEventListener("piano:update-ready", (event) => {
  waitingWorker = /** @type {any} */ (event).detail?.worker ?? null;
  if (!waitingWorker) {
    return;
  }
  elements.updateBanner.hidden = false;
  announce("Доступна новая версия приложения.");
});

elements.updateApply.addEventListener("click", () => {
  if (!waitingWorker) {
    elements.updateBanner.hidden = true;
    return;
  }
  // Stop first: the switch reloads the page, and playback should not be cut
  // off mid-note by a reload the user just asked for.
  stopPlayback();
  elements.updateBannerText.textContent = "Обновляем...";
  /** @type {any} */ (window).__pianoUpdateAccepted = true;
  waitingWorker.postMessage({ type: "SKIP_WAITING" });
});

elements.updateDismiss.addEventListener("click", () => {
  elements.updateBanner.hidden = true;
  announce("Обновление отложено.");
});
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
elements.canvas.addEventListener("pointerup", handleRollPointerUp);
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
elements.modeSelect.addEventListener("change", () => {
  // The evaluation mode is part of the progress identity.
  refreshProgressKey();
  updateProgressUi();
  updateModeHelp();
});
// P14: progress-first UX listeners
elements.sessionSummaryDismiss.addEventListener("click", dismissSessionSummary);
// Auth events removed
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
  claimDocumentOwnership();
  resetBarSelection();
  adoptSong(parseMidi(buffer, fileName));
  state.song.sourceType = "midi";
  state.baseHarmony = analyzeHarmony(state.song);
  state.harmony = state.baseHarmony;
  state.audioJob = null;
  state.documentId = createProjectDocumentId();
  state.revision = 0;
  state.provenance = { sourceType: "midi", createdAt: new Date().toISOString(), sourceUnavailable: false };
  updateAudioJobUi();
  rebuildArrangement({ fromSource: true });
  // P31: Warm up audio samples after MIDI load so first Play is instant
  audio.warmupSamples().catch(() => {});
}

async function handleAudioJobFile(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  try {
    const text = await file.text();
    claimDocumentOwnership();
    loadAudioJobText(text);
  } catch (error) {
    elements.songMeta.textContent = error.message;
  }
}

function loadAudioImportResultImpl(result) {
  stopPlayback();
  resetBarSelection();
  const song = adoptSong(timelineTrackToSong(result.timelineTrack));
  state.baseHarmony = analyzeHarmony(song);
  state.harmony = state.baseHarmony;
  state.audioJob = null;
  state.audioImportJobId = result.jobId;
  state.documentId = createProjectDocumentId();
  state.revision = 0;
  state.provenance = { sourceType: "audio_import", createdAt: new Date().toISOString(), sourceUnavailable: false };
  updateAudioJobUi();
  rebuildArrangement({ fromSource: true });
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
    if (error.requiresAccount) {
      elements.audioJobStatus.textContent = error.message;
      elements.audioCommandStatus.textContent = `Или запустите команду ниже из корня проекта и загрузите ${plan.output} через Аудио.`;
    } else {
      elements.audioJobStatus.textContent = "Локальное API недоступно. Используйте команду ниже.";
      elements.audioCommandStatus.textContent = `${error.message}. Запустите из корня проекта, затем загрузите ${plan.output} через Аудио.`;
    }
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
  if (response.status === 401) {
    const error = /** @type {Error & {requiresAccount?: boolean}} */ (
      new Error("Этот режим требует входа в аккаунт. Без входа используйте кнопку «Import» — импорт аудио работает для гостей.")
    );
    error.requiresAccount = true;
    throw error;
  }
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

function stopLegacyPoll() {
  if (state._stopLegacyPoll) {
    state._stopLegacyPoll();
    state._stopLegacyPoll = null;
    elements.runAudioUpload.disabled = false;
  }
}

function pollAudioJob(jobId) {
  stopLegacyPoll();
  elements.audioJobStatus.textContent = `Аудио: ${jobId} — обработка...`;
  elements.audioCommandStatus.textContent = "Транскрипция выполняется. Ожидание...";
  const done = () => {
    if (state._stopLegacyPoll === stop) {
      state._stopLegacyPoll = null;
    }
    elements.runAudioUpload.disabled = false;
  };
  const stop = pollLegacyAudioJob(jobId, {
    onProgress: (data) => {
      elements.audioJobStatus.textContent = `Аудио: ${jobId} — ${data.status}...`;
    },
    onComplete: (data) => {
      done();
      loadAudioJob(data.job);
      elements.audioCommandStatus.textContent = `Транскрипция завершена: ${data.jobPath || jobId}`;
      elements.audioJobStatus.textContent = `Аудио: ${jobId} — готово ✓`;
    },
    onFailed: (data) => {
      done();
      elements.audioJobStatus.textContent = `Ошибка: ${data.error || data.status}`;
      elements.audioCommandStatus.textContent = "Транскрипция не удалась. Попробуйте снова.";
    },
    onGone: () => {
      done();
      elements.audioJobStatus.textContent = "Задание не найдено или нет доступа.";
    },
    onUnreachable: () => {
      done();
      elements.audioJobStatus.textContent = "Сервер не отвечает. Попробуйте снова.";
    },
  });
  state._stopLegacyPoll = stop;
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
    claimDocumentOwnership();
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
  adoptSong(parsed.song);
  state.baseHarmony = parsed.harmony.chords.length > 0 ? parsed.harmony : analyzeHarmony(state.song);
  state.harmony = state.baseHarmony;
  state.documentId = createProjectDocumentId();
  state.revision = 0;
  state.provenance = { sourceType: "audio", createdAt: new Date().toISOString(), sourceUnavailable: false };
  updateAudioJobUi();
  if (!audioJobIsArrangable(parsed)) {
    stopPlayback();
    state.arrangement = null;
    state.baseArrangement = null;
    state.song = null;
    elements.songMeta.textContent = "Audio job загружен, но draft пустой: нужны Demucs/transcription модели.";
    disableSongControls();
    drawEmpty();
    return;
  }
  rebuildArrangement({ fromSource: true });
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
    claimDocumentOwnership();
    stopPlayback();
    resetBarSelection();
    adoptSong(parsed.song);
    state.baseHarmony = parsed.harmony;
    state.harmony = parsed.harmony;
    state.audioJob = null;
    state.baseArrangement = parsed.arrangement;
    state.arrangement = parsed.arrangement;
    syncSampleRange();
    state.documentId = createProjectDocumentId();
    state.revision = 0;
    state.provenance = { sourceType: "arrangement", createdAt: new Date().toISOString(), sourceUnavailable: false };
    state.beatAtStart = 0;
    state.selectedNoteId = null;
    state.selectedChordKey = null;
    state.undoStack = [];
    refreshProgressKey();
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

/**
 * Take a raw song from any input path — MIDI, transcription, arrangement file,
 * restored project — through validation (D2) and build its time map.
 */
function adoptSong(rawSong) {
  const { song, report, timeMap } = normalizeSong(rawSong);
  state.song = song;
  state.timeMap = timeMap;
  state.inputReport = report;
  transport.setTimeMap(timeMap, audioNow());
  const message = describeReport(report);
  if (message) {
    announce(message);
    console.warn("Входные ноты исправлены при загрузке:", report);
  }
  return song;
}

function rebuildArrangement(options = {}) {
  if (!state.song) {
    return;
  }
  const transposeSemitones = selectedTransposeSemitones();
  state.harmony = transposeHarmony(state.baseHarmony, transposeSemitones);
  stopPlayback();
  if (options.fromSource || !state.baseArrangement) {
    // Re-derive the editable base from the immutable source. Manual edits live
    // in the base and are preserved by transposition/refresh below.
    state.baseArrangement = createFaithfulArrangement(state.song, { timeMap: state.timeMap });
    state.beatAtStart = 0;
    state.selectedNoteId = null;
    if (!options.keepSelectedChord) {
      state.selectedChordKey = null;
    }
    state.undoStack = [];
  }
  state.arrangement = transposeArrangement(state.baseArrangement, transposeSemitones);
  syncSampleRange();
  refreshProgressKey();
  state.evaluation = createEvaluationSession();
  state.stats = { hits: 0, misses: 0, extras: 0 };
  updateUi();
  draw();
}

/**
 * Identity the current practice progress belongs to (D2): document revision,
 * hands, transposition and evaluation mode.  Tempo is attempt metadata.
 */
function progressIdentity() {
  return {
    documentId: state.documentId,
    revision: state.revision,
    handMode: elements.handModeSelect.value,
    transposeSemitones: selectedTransposeSemitones(),
    evaluationMode: elements.modeSelect.value,
  };
}

function progressKeyForState() {
  if (!state.song || !state.arrangement) {
    return null;
  }
  return makeProgressKey(state.song, state.arrangement, progressIdentity());
}

/**
 * Re-key and reload progress after anything the identity depends on changed.
 * Progress for another revision, hand mode or mode is a different record, so
 * it must not be shown — or written — under this one.
 */
function refreshProgressKey() {
  const key = progressKeyForState();
  if (key === state.progressKey) {
    return;
  }
  state.progressKey = key;
  state.progress = key ? loadProgress(localStorage, key) : { version: 1, chunks: {} };
}

function refreshArrangement() {
  if (!state.baseArrangement) {
    return;
  }
  state.arrangement = transposeArrangement(state.baseArrangement, selectedTransposeSemitones());
  syncSampleRange();
}

/**
 * Everything that has to follow a new or changed arrangement: the interval
 * index the renderer and evaluator read (D3), the memoised note selection, and
 * the pitch range the sample set should cover (D6).
 */
function syncSampleRange() {
  state.arrangementVersion += 1;
  visibleNotesMemo = { key: null, notes: [] };

  if (!state.arrangement) {
    state.noteIndex = null;
    audio.setNeededRange(null);
    return;
  }

  const right = state.arrangement.rightHand ?? [];
  const left = state.arrangement.leftHand ?? [];
  state.noteIndex = {
    both: createNoteIndex([...right, ...left]),
    right: createNoteIndex(right),
    left: createNoteIndex(left),
  };
  const range = neededPitchRange([...right, ...left]);
  audio.setNeededRange(range);
  // D7: show the range the piece uses, so the keys are playable from the start.
  setPitchWindow(fitPitchWindow(neededPitchRange([...right, ...left], { pad: 0 })));
}

/**
 * D7: the roll and the keys share one pitch window.  Changing it rebuilds the
 * keys, drops the cached grid layer and redraws.
 */
function setPitchWindow(next) {
  if (!next || (next.low === state.pitchWindow.low && next.high === state.pitchWindow.high)) {
    return;
  }
  state.pitchWindow = next;
  gridLayer.canvas = null;
  buildKeyboard();
  updateZoomUi();
  scheduleDraw();
}

function zoomPitch(factor) {
  setPitchWindow(zoomPitchWindow(state.pitchWindow, factor, { center: state.focusedKeyPitch }));
}

function fitPitchWindowToSong() {
  const range = state.arrangement
    ? neededPitchRange([...state.arrangement.rightHand, ...state.arrangement.leftHand], { pad: 0 })
    : null;
  setPitchWindow(fitPitchWindow(range));
}

/** Say how wide the window is, and whether the keys are big enough to play. */
function updateZoomUi() {
  if (!elements.zoomValue) {
    return;
  }
  const metrics = keyMetrics(state.pitchWindow, elements.keyboard.clientWidth || 390, isBlackPitch);
  const octaves = (state.pitchWindow.span / 12).toFixed(1).replace(/\.0$/, "");
  elements.zoomValue.textContent = `${pitchName(state.pitchWindow.low)}–${pitchName(state.pitchWindow.high)} · ${octaves} окт.`;
  elements.zoomValue.title = metrics.playable
    ? `Клавиша ${Math.round(metrics.whiteKeyPx)} px`
    : `Клавиша ${Math.round(metrics.whiteKeyPx)} px — для игры лучше сузить диапазон`;
  elements.keyboard.classList.toggle("tooNarrow", !metrics.playable);
}

/** The interval index for the hand mode in force. */
function handNoteIndex(handMode = elements.handModeSelect.value) {
  if (!state.noteIndex) {
    return null;
  }
  return state.noteIndex[handMode] ?? state.noteIndex.both;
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
    const restoreOption = /** @type {HTMLOptionElement|null} */ (
      restoreChunk ? elements.chunkSelect.querySelector(`option[value="${restoreChunk}"]`) : null
    );
    const nextValue =
      restoreOption?.value ??
      /** @type {HTMLOptionElement|null} */ (
        elements.chunkSelect.querySelector('option[value="__full__"]')
      )?.value ??
      /** @type {HTMLOptionElement|null} */ (
        elements.chunkSelect.querySelector('option[value^="chunk-"]')
      )?.value ??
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
  setTempoPercent(Number(elements.tempoSlider.value));
}

function setTempoPercent(value) {
  const min = Number(elements.tempoSlider.min);
  const max = Number(elements.tempoSlider.max);
  state.tempoPercent = Math.min(max, Math.max(min, Number(value) || min));
  elements.tempoSlider.value = String(state.tempoPercent);
  elements.tempoValue.textContent = `${state.tempoPercent}%`;

  // The transport re-anchors on the beat it is at, so the musical position
  // survives a tempo change; events scheduled at the old rate are released.
  const now = audioNow();
  const before = transport.generation;
  const generation = transport.setTempoScale(tempoScale(), now);
  if (generation !== before) {
    releaseScheduledAudio();
    state.audioGeneration = generation;
    if (transport.playing) {
      state.beatAtStart = transport.currentBeat(now);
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
  // One bar of count-in, following the meter at the start beat: 4 beats in
  // 4/4, 3 in 6/8.
  const countInBeats = elements.countInToggle.checked ? state.timeMap.barLengthAtBeat(startBeat) : 0;
  const now = audioNow();
  // Each attempt is measured on its own: the frames spent loading a document
  // say nothing about how the roll renders while it plays.
  renderProfile.reset();
  syncTransport(now);
  const generation = transport.start({ beat: startBeat, now, countInBeats });
  updateState(state, {
    playing: true,
    paused: false,
    pausedBeat: 0,
    beatAtStart: startBeat,
    waitBeat: startBeat,
    waitRest: null,
    judgedNotes: new Set(),
    evaluation: createEvaluationSession(),
    lastMetronomeBeat: null,
    stats: { hits: 0, misses: 0, extras: 0 },
    audioGeneration: generation,
    countingIn: countInBeats > 0,
  });
  const status = loopStatus(state.currentRepeat, state.repeatCount);
  const hands = handModeLabel(elements.handModeSelect.value);
  elements.practiceSummary.textContent = countInBeats > 0 ? `${status} · ${hands} · Отсчёт...` : `${status} · ${hands} · Играем.`;
  updatePlaybackButtons();
  startPlaybackLoops();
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
  // Relative to the playhead, which during playback is not the attempt start.
  seekToBeat(currentBeat() + Math.sign(event.deltaY) * step, { selectFullSong: true });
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

  // Seeking cancels everything already scheduled and re-anchors the clock.
  state.audioGeneration = transport.seek(nextBeat, audioNow());
  releaseScheduledAudio();
  state.waitRest = null;
  if (state.playing) {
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
  stopPlaybackLoops();
  clearFlashTimers();
  state.activePitches.clear();
  state.activeComputerKeys.clear();
  state.judgedNotes.clear();
  state.audioGeneration = transport.stop();
  releaseScheduledAudio();
  updateState(state, {
    playing: false,
    paused: false,
    pausedBeat: 0,
    beatAtStart: 0,
    waitBeat: 0,
    waitRest: null,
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
  // Wait mode holds its own beat; otherwise the audio clock decides where the
  // music actually was when the pause landed.
  const inWaitMode = elements.modeSelect.value === "wait";
  const paused = transport.pause(audioNow());
  releaseScheduledAudio();
  state.audioGeneration = paused.generation;
  state.paused = true;
  state.pausedBeat = inWaitMode ? state.waitBeat : paused.beat;
  state.beatAtStart = state.pausedBeat;
  state.waitRest = null;
  state.playing = false;
  stopPlaybackLoops();
  // Cancel any pending flash-key timers so the highlighted key
  // stays lit while the user inspects the paused position.
  clearFlashTimers();
  state.activeComputerKeys.clear();
  elements.practiceSummary.textContent = "⏸ Пауза. Нажмите Воспроизвести, чтобы продолжить.";
  updatePlaybackButtons();
  updateKeyboard();
  draw();
}

function resumePlayback() {
  const startBeat = state.pausedBeat;
  // Clear any highlights held over from the paused state
  clearFlashTimers();
  state.activePitches.clear();
  const now = audioNow();
  syncTransport(now);
  const generation = transport.start({ beat: startBeat, now });
  updateState(state, {
    playing: true,
    beatAtStart: startBeat,
    waitBeat: elements.modeSelect.value === "wait" ? startBeat : state.waitBeat,
    waitRest: null,
    paused: false,
    pausedBeat: 0,
    audioGeneration: generation,
  });
  const status = loopStatus(state.currentRepeat, state.repeatCount);
  const hands = handModeLabel(elements.handModeSelect.value);
  elements.practiceSummary.textContent = `${status} · ${hands} · Играем.`;
  updatePlaybackButtons();
  startPlaybackLoops();
}

function updatePlaybackButtons() {
  elements.play.disabled = !state.arrangement;
  const pausedOrStopped = !state.playing;
  const icon = elements.play.querySelector(".transportIcon");
  icon.className = `transportIcon ${pausedOrStopped ? "playIcon" : "pauseIcon"}`;
  elements.play.setAttribute("aria-label", pausedOrStopped ? "Воспроизвести" : "Пауза");
  elements.play.title = pausedOrStopped ? "Воспроизвести" : "Пауза";
}

/**
 * Playback runs two independent loops (D1/D3): the scheduler on a short timer,
 * which owns audio and evaluation, and the renderer on rAF, which only draws.
 * A dropped or throttled frame then changes what is seen, never what is heard.
 */
const TRANSPORT_TICK_MS = 25;

/** How often the timeline readout follows the clock (seconds). */
const TIMELINE_UPDATE_SEC = 0.1;
let lastTimelineUpdate = 0;

function startPlaybackLoops() {
  stopPlaybackLoops();
  lastTimelineUpdate = 0;
  state.ticker = setInterval(transportTick, TRANSPORT_TICK_MS);
  transportTick();
  if (state.playing) {
    renderLoop();
  }
}

function stopPlaybackLoops() {
  updateTimelineUi();
  if (state.ticker !== null) {
    clearInterval(state.ticker);
    state.ticker = null;
  }
  cancelAnimationFrame(state.animation);
  state.animation = null;
}

function renderLoop() {
  draw();
  if (!state.playing) {
    state.animation = null;
    return;
  }
  state.animation = requestAnimationFrame(renderLoop);
}

function transportTick() {
  if (!state.playing) {
    stopPlaybackLoops();
    return;
  }
  const now = audioNow();
  const chunk = selectedChunk();
  const mode = elements.modeSelect.value;

  if (mode === "wait") {
    updateWaitRest(now);
  } else {
    const result = transport.tick(now, { maxBeat: chunk.endBeat });
    state.audioGeneration = result.generation;
    if (mode === "demo") {
      for (const event of result.events) {
        scheduleNoteEvent(event, now);
      }
    }
    if (result.autoPaused) {
      handleTransportAutoPause(result);
      return;
    }
    if (result.reanchored && result.skippedNotes > 0) {
      announce(`Пропущено ${result.skippedNotes} нот: приложение отстало от звука.`);
    }
  }

  const beat = currentBeat();

  // The timeline is a readout, not part of the frame: refreshing it writes to
  // the DOM, so it runs at ~10 Hz instead of once per rendered frame.
  if (now - lastTimelineUpdate >= TIMELINE_UPDATE_SEC) {
    lastTimelineUpdate = now;
    updateTimelineUi(beat);
  }

  if (state.countingIn && !transport.isCountingIn(clockSeconds)) {
    // The count-in bar is over — say so instead of leaving "Отсчёт..." up.
    state.countingIn = false;
    const status = loopStatus(state.currentRepeat, state.repeatCount);
    elements.practiceSummary.textContent = `${status} · ${handModeLabel(elements.handModeSelect.value)} · Играем.`;
  }
  playMetronome(beat);
  if (mode === "practice") {
    markMisses(beat);
  }
  if (beat >= chunk.endBeat) {
    state.playing = false;
    // Everything still queued belongs to this chunk (the scheduler never looks
    // past its end), so the queue is left to drain instead of being cut.
    transport.pause(now);
    const continueLoop = finishPractice();
    draw();
    if (continueLoop) {
      state.currentRepeat += 1;
      beginChunkAttempt();  // fire-and-forget async: ok, sets state.playing=true
    } else {
      stopPlaybackLoops();
      updatePlaybackButtons();
    }
  }
}

/** Hand one scheduled note to the audio engine and flash its key on time. */
function scheduleNoteEvent(event, now) {
  audio.scheduleNoteAt(event.note.pitch, {
    startTime: event.time,
    durationSec: event.durationSec,
    velocity: event.note.velocity,
    generation: event.generation,
  });
  flashKeyAt(event.note.pitch, (event.time - now) * 1000);
}

/**
 * The app lost the audio clock for longer than a stall we can absorb (a
 * background tab, a blocked main thread).  The transport already stopped at
 * the beat the music had reached; the UI follows instead of bursting.
 */
function handleTransportAutoPause(result) {
  releaseScheduledAudio();
  state.playing = false;
  stopPlaybackLoops();
  clearFlashTimers();
  state.activeComputerKeys.clear();
  state.audioGeneration = result.generation;
  state.paused = true;
  state.pausedBeat = result.beat;
  state.beatAtStart = result.beat;
  state.waitRest = null;
  elements.practiceSummary.textContent = "⏸ Пауза: приложение отстало от звука. Нажмите Воспроизвести, чтобы продолжить.";
  announce("Воспроизведение приостановлено: приложение отстало от звука.");
  updatePlaybackButtons();
  updateKeyboard();
  draw();
}

/**
 * Wait mode plays a rest out at tempo instead of teleporting the playhead
 * across it (D2); once the rest is over the playhead holds again.
 */
function updateWaitRest(now) {
  if (!state.waitRest) {
    return;
  }
  if (transport.currentBeat(now) >= state.waitRest.toBeat) {
    state.waitBeat = state.waitRest.toBeat;
    state.waitRest = null;
    transport.pause(now);
  }
}

function markMisses(beat) {
  if (transport.isCountingIn(clockSeconds)) {
    return;
  }
  const missed = judgeMisses(state.evaluation, visibleNotes(), beat);
  if (missed.length > 0) {
    syncEvaluationState();
    updateStats();
  }
}

function currentBeat() {
  if (elements.modeSelect.value === "wait") {
    return waitModeBeat();
  }
  if (transport.playing) {
    return transport.currentBeat(audioNow());
  }
  return state.paused ? state.pausedBeat : state.beatAtStart;
}

/** In wait mode the playhead holds, except while a rest is playing out. */
function waitModeBeat() {
  if (state.waitRest && transport.playing) {
    return Math.min(state.waitRest.toBeat, transport.currentBeat(audioNow()));
  }
  return state.waitBeat;
}

/**
 * Real seconds per quarter note at `beat`, following the tempo map and the
 * practice tempo.  Used for latency correction and note durations, never for
 * the playback clock itself.
 */
function secondsPerBeat(beat = state.beatAtStart) {
  return state.timeMap.secondsPerBeatAt(beat) / tempoScale();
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
  const maxBar = Math.max(0, songBarCount() - 1);
  const firstBar = Math.max(0, Math.min(maxBar, Math.min(startBar, endBar)));
  const lastBar = Math.max(0, Math.min(maxBar, Math.max(startBar, endBar)));
  const startBeat = beatAtBarIndex(firstBar);
  const endBeat = Math.min(songEndBeat(), beatAtBarIndex(lastBar + 1));
  state.barSelection = {
    id: "__bars__",
    name: barSelectionLabel({ startBeat, endBeat, startBar: firstBar, endBar: lastBar }),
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
    state.audioGeneration = transport.seek(startBeat, audioNow());
    releaseScheduledAudio();
    state.judgedNotes.clear();
    state.lastMetronomeBeat = null;
    state.waitRest = null;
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

/** Bar length in beats at `beat` — 4 in 4/4, 3 in 6/8, 1.5 in 3/8 (D2). */
function songBeatsPerBar(beat = 0) {
  return state.timeMap.barLengthAtBeat(beat);
}

function songBarCount() {
  return state.timeMap.barCount(songEndBeat());
}

function barIndexAtBeat(beat) {
  return state.timeMap.barAtBeat(Math.max(0, beat)).bar;
}

function beatAtBarIndex(bar) {
  return state.timeMap.beatAtBar(bar);
}

function barIndexFromTimelineX(clientX) {
  const rect = elements.timelineTrack.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  const barCount = songBarCount();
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
  const barCount = songBarCount();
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
    const beat = beatAtBarIndex(bar);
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

// The scheduler, the evaluator and the stats all ask for the same list many
// times per second, so it is computed from the index once per
// (arrangement, hand mode, chunk) and handed out by identity — which also lets
// the evaluator cache its pitch index against it.
let visibleNotesMemo = { key: null, notes: [] };

function visibleNotes() {
  const index = handNoteIndex();
  if (!index) {
    return [];
  }
  const chunk = selectedChunk();
  const key = `${state.arrangementVersion}:${elements.handModeSelect.value}:${chunk.startBeat}:${chunk.endBeat}`;
  if (visibleNotesMemo.key === key) {
    return visibleNotesMemo.notes;
  }
  const notes = index.onsetsIn(chunk.startBeat, chunk.endBeat);
  visibleNotesMemo = { key, notes };
  return notes;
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
  // Interval intersection, so a long hold that started before the window is
  // still drawn (D3), in O(log n + visible) instead of a scan of the song.
  const index = handNoteIndex();
  return index ? index.intersecting(rangeStart, rangeEnd) : [];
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

// ---------------------------------------------------------------------------
// Pointer gesture constants
// ---------------------------------------------------------------------------

const TAP_MOVE_THRESHOLD = 8;   // max pixels of movement to still count as a tap
const LONG_PRESS_MS = 500;       // hold duration for long-press (beat selection)

// ---------------------------------------------------------------------------
// Scroll helper — translate vertical pointer movement into beat scroll
// ---------------------------------------------------------------------------

function applyScrollFromPointer(currentY) {
  const height = elements.canvas.clientHeight;
  const width = elements.canvas.clientWidth;
  const visibleBeats = visibleBeatsForSize(width, height);
  const pxPerBeat = height / visibleBeats;
  // Finger moves down → positive dy → scroll toward later beats
  const dy = currentY - state.pointerStartY;
  const deltaBeats = dy / pxPerBeat;
  seekToBeat(state.pointerStartBeat - deltaBeats, { selectFullSong: true });
}

// ---------------------------------------------------------------------------
// Pointer handlers — unified tap / scroll / long-press / bar-select
// ---------------------------------------------------------------------------

function pointerPos(event) {
  const rect = elements.canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function handleRollPointerDown(event) {
  if (!state.arrangement || event.button !== 0) return;

  const pos = pointerPos(event);
  const hit = hitTestNote(pos.x, pos.y);

  state.pointerStartX = pos.x;
  state.pointerStartY = pos.y;
  state.pointerStartTime = performance.now();
  state.pointerStartBeat = currentBeat();
  state.pointerGesture = hit ? 'note' : null;

  elements.canvas.setPointerCapture?.(event.pointerId);
}

function handleRollPointerMove(event) {
  if (!state.arrangement || state.pointerStartTime === 0) return;

  const pos = pointerPos(event);
  const distX = Math.abs(pos.x - state.pointerStartX);
  const distY = Math.abs(pos.y - state.pointerStartY);

  // Already in a gesture — continue it
  if (state.pointerGesture === 'scroll') {
    event.preventDefault();
    applyScrollFromPointer(pos.y);
    return;
  }

  if (state.pointerGesture === 'bar-select') {
    event.preventDefault();
    selectBarRange(state.barDrag.anchorBar, barIndexFromRollY(pos.y), { seek: false });
    return;
  }

  // Not yet committed — decide based on movement direction
  if (distY >= TAP_MOVE_THRESHOLD && distY >= distX) {
    // Vertical swipe → scroll mode
    state.pointerGesture = 'scroll';
    state.barDrag = null;
    state.skipNextCanvasClick = true;
    event.preventDefault();
  } else if (distX >= TAP_MOVE_THRESHOLD && state.pointerGesture !== 'note') {
    // Horizontal drag on empty area → bar-select mode
    state.pointerGesture = 'bar-select';
    const barIndex = barIndexFromRollY(state.pointerStartY);
    state.barDrag = { source: "roll", anchorBar: barIndex };
    state.skipNextCanvasClick = true;
    selectBarRange(barIndex, barIndex, { seek: false });
    event.preventDefault();
  }
}

function handleRollPointerUp(event) {
  if (!state.arrangement || state.pointerStartTime === 0) return;

  const duration = performance.now() - state.pointerStartTime;
  const pos = pointerPos(event);
  const distX = Math.abs(pos.x - state.pointerStartX);
  const distY = Math.abs(pos.y - state.pointerStartY);
  const moved = distX >= TAP_MOVE_THRESHOLD || distY >= TAP_MOVE_THRESHOLD;

  if (state.pointerGesture === 'scroll') {
    // Scroll already applied during pointermove — nothing extra
  } else if (state.pointerGesture === 'bar-select') {
    // Bar selection finalised during pointermove
    state.barDrag = null;
  } else if (!moved) {
    // Stationary press — distinguish tap vs long-press
    if (duration >= LONG_PRESS_MS) {
      // Long press → select beat/bar at the pressed position
      state.skipNextCanvasClick = true;
      const barIndex = barIndexFromRollY(state.pointerStartY);
      selectBarRange(barIndex, barIndex);
      try { navigator?.vibrate?.(15); } catch (_) { /* not supported */ }
    }
    // Short tap: let the `click` event fire → selectNoteAtPointer handles note selection
  }

  // Reset gesture state
  state.pointerStartTime = 0;
  state.pointerGesture = null;
}

// ---------------------------------------------------------------------------
// Click handler — note selection on short tap (runs after pointerup)
// ---------------------------------------------------------------------------

function selectNoteAtPointer(event) {
  if (!state.arrangement) return;
  if (state.skipNextCanvasClick) {
    state.skipNextCanvasClick = false;
    return;
  }
  const pos = pointerPos(event);
  const hit = hitTestNote(pos.x, pos.y);
  state.selectedNoteId = hit?.id ?? null;
  if (hit) {
    state.selectedChordKey = null;
    // Play the note sound and highlight the corresponding keyboard key
    audio.playNote(hit.pitch, hit.durationBeats * secondsPerBeat(), hit.velocity);
    flashKey(hit.pitch);
    elements.inputStatus.textContent = `Note click: ${pitchName(hit.pitch)}`;
  }
  updateEditor();
  draw();
}

function hitTestNote(x, y) {
  const width = elements.canvas.clientWidth;
  const height = elements.canvas.clientHeight;
  const nowBeat = currentBeat();
  updateTimelineUi();
  const pxPerPitch = width / state.pitchWindow.span;
  const visibleBeats = visibleBeatsForSize(width, height);
  const pxPerBeat = height / visibleBeats;
  const candidates = [...visibleRollNotes(nowBeat, visibleBeats)].reverse();

  return candidates.find((note) => {
    const offset = getPlayheadOffset();
    const noteY = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height, offset);
    const noteHeight = noteVisualHeight(note, pxPerBeat);
    const noteX = (note.pitch - state.pitchWindow.low) * pxPerPitch;
    return x >= noteX && x <= noteX + pxPerPitch && y >= noteY - noteHeight && y <= noteY;
  });
}

function barIndexFromRollY(y) {
  const width = elements.canvas.clientWidth;
  const height = elements.canvas.clientHeight;
  const nowBeat = currentBeat();
  const visibleBeats = visibleBeatsForSize(width, height);
  const pxPerBeat = height / visibleBeats;
  const offset = getPlayheadOffset();
  const beat = nowBeat + (playheadY(height, offset) - y) / pxPerBeat;
  return Math.max(0, Math.min(Math.max(0, songBarCount() - 1), barIndexAtBeat(beat)));
}

function editSelected(operation) {
  if (!state.baseArrangement || !state.selectedNoteId) {
    return;
  }
  state.undoStack.push(cloneArrangement(state.baseArrangement));
  state.baseArrangement = operation(state.baseArrangement, state.selectedNoteId);
  refreshArrangement();
  updateUi();
  draw();
}

function deleteSelected() {
  if (!state.baseArrangement || !state.selectedNoteId) {
    return;
  }
  state.undoStack.push(cloneArrangement(state.baseArrangement));
  state.baseArrangement = deleteArrangementNote(state.baseArrangement, state.selectedNoteId);
  state.selectedNoteId = null;
  refreshArrangement();
  updateUi();
  draw();
}

function undoEdit() {
  const previous = state.undoStack.pop();
  if (!previous) {
    return;
  }
  state.baseArrangement = previous;
  refreshArrangement();
  if (state.selectedNoteId && !findArrangementNote(state.baseArrangement, state.selectedNoteId)) {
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
  if (width < 100 || height < 40) return;
  ctx.fillStyle = themeColor("--muted", "#a9b1ba");
  // Responsive font — match the available width and avoid clipping under overlays
  const fontSize = Math.min(18, Math.max(11, width / 22));
  ctx.font = `${fontSize}px system-ui`;
  const text = "Загрузи MIDI-файл, чтобы увидеть падающие ноты.";
  const textWidth = ctx.measureText(text).width;
  // Center horizontally, position at 20% from top to avoid timeline overlay
  const x = Math.max(16, (width - textWidth) / 2);
  const y = Math.min(height - 16, Math.max(fontSize + 12, height * 0.22));
  ctx.fillText(text, x, y);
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
  const startedAt = performance.now();
  drawFrame();
  renderProfile.record(performance.now() - startedAt);
}

function drawFrame() {
  if (!state.arrangement) {
    drawEmpty();
    return;
  }
  resizeCanvas();
  const width = elements.canvas.clientWidth;
  const height = elements.canvas.clientHeight;
  const nowBeat = currentBeat();
  const pxPerPitch = width / state.pitchWindow.span;
  const visibleBeats = visibleBeatsForSize(width, height);
  const pxPerBeat = height / visibleBeats;
  const playheadOffset = getPlayheadOffset();

  // The background and pitch lines arrive together in the cached layer.
  drawGrid(width, height, pxPerPitch, pxPerBeat, nowBeat, visibleBeats, playheadOffset);
  drawBarSelection(width, height, pxPerBeat, nowBeat, playheadOffset);
  drawCountIn(width, height);

  drawRollNotes(visibleRollNotes(nowBeat, visibleBeats), {
    nowBeat,
    height,
    pxPerBeat,
    pxPerPitch,
    playheadOffset,
  });

  ctx.strokeStyle = themeColor("--roll-playhead", "#70d47b");
  ctx.shadowColor = themeColor("--roll-playhead", "#70d47b");
  ctx.shadowBlur = 10;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, playheadY(height, playheadOffset));
  ctx.lineTo(width, playheadY(height, playheadOffset));
  ctx.stroke();
  ctx.shadowBlur = 0;

  if (showRenderProfile) {
    drawRenderProfile(width);
  }
}

/** Dev readout for `?profile=1`: render percentiles and the sample budget. */
function drawRenderProfile(width) {
  const render = renderProfile.summary();
  const cache = audio.cacheStats();

  // Also publish the numbers on the DOM, so a tool driving the page can read
  // the measurement instead of inferring it from the UI.
  if (render.frames % 30 === 0) {
    document.body.dataset.pianoDiagnostics = JSON.stringify(
      /** @type {any} */ (window).pianoDiagnostics(),
    );
  }
  const text = `p50 ${render.p50.toFixed(1)} · p95 ${render.p95.toFixed(1)} / ${render.budgetMs} ms`
    + ` · ${render.window} кадров · сэмплы ${(cache.bytes / (1024 * 1024)).toFixed(1)}/`
    + `${(cache.limitBytes / (1024 * 1024)).toFixed(0)} MiB`;
  ctx.font = "500 11px system-ui";
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillStyle = render.withinBudget ? "rgba(112, 212, 123, 0.9)" : "rgba(255, 159, 28, 0.95)";
  ctx.fillText(text, width - 8, 6);
  ctx.textAlign = "start";
}

function pitchGridLayer(width, height, pxPerPitch) {
  const ratio = state.canvasSize.ratio || window.devicePixelRatio || 1;
  if (
    gridLayer.canvas
    && gridLayer.width === width
    && gridLayer.height === height
    && gridLayer.ratio === ratio
    && gridLayer.low === state.pitchWindow.low
    && gridLayer.span === state.pitchWindow.span
  ) {
    return gridLayer.canvas;
  }

  const layer = document.createElement("canvas");
  layer.width = Math.max(1, Math.floor(width * ratio));
  layer.height = Math.max(1, Math.floor(height * ratio));
  const layerCtx = layer.getContext("2d");
  if (!layerCtx) {
    return null;
  }
  layerCtx.setTransform(ratio, 0, 0, ratio, 0, 0);

  const gradient = layerCtx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, themeColor("--roll-bg", "#15181b"));
  gradient.addColorStop(1, themeColor("--bg", "#111315"));
  layerCtx.fillStyle = gradient;
  layerCtx.fillRect(0, 0, width, height);

  const gridColor = themeColor("--roll-grid", "#242a30");
  const octaveColor = colorWithAlpha(themeColor("--text", "#eef1f3"), 0.16);
  const labelColor = colorWithAlpha(themeColor("--muted", "#a9b1ba"), 0.48);
  for (let pitch = state.pitchWindow.low; pitch <= state.pitchWindow.high; pitch += 1) {
    const x = (pitch - state.pitchWindow.low) * pxPerPitch;
    const isOctaveC = pitch % 12 === 0;
    layerCtx.strokeStyle = isOctaveC ? octaveColor : gridColor;
    layerCtx.lineWidth = isOctaveC ? 1.5 : 1;
    layerCtx.beginPath();
    layerCtx.moveTo(x, 0);
    layerCtx.lineTo(x, height);
    layerCtx.stroke();

    // P15: faint octave labels (C1, C2, ...) at the top edge
    if (isOctaveC && pxPerPitch >= 15) {
      layerCtx.fillStyle = labelColor;
      layerCtx.font = "500 10px system-ui";
      layerCtx.textAlign = "center";
      layerCtx.textBaseline = "top";
      layerCtx.fillText(pitchName(pitch), x, 3);
    }
  }

  gridLayer.canvas = layer;
  gridLayer.width = width;
  gridLayer.height = height;
  gridLayer.ratio = ratio;
  gridLayer.low = state.pitchWindow.low;
  gridLayer.span = state.pitchWindow.span;
  return layer;
}

/**
 * Above this many visible notes the roll drops the per-note glow and labels.
 * A canvas shadow is one of the most expensive operations there is, and at
 * this density the glow is visual mush anyway — the notes themselves, their
 * hand colour and their velocity shading all stay.
 */
const DENSE_ROLL_NOTES = 64;

/** Velocity alpha quantised so notes can be filled in batches (D6). */
const ALPHA_STEPS = 6;

/**
 * Reusable per-frame batches: one entry per (hand, velocity bucket), holding
 * the rectangles as flat arrays.  Allocating a few hundred small arrays per
 * frame was itself a source of frame spikes, so the buffers are kept and
 * refilled instead.
 */
const rollBatches = new Map();

/** Notes drawn in the last frame — the renderer's real working set. */
let lastRollNoteCount = 0;

function rollBatch(key, hand, alpha, capacity) {
  let batch = rollBatches.get(key);
  if (!batch) {
    batch = { hand, alpha, count: 0, rects: new Float64Array(Math.max(64, capacity) * 4), labels: [] };
    rollBatches.set(key, batch);
  }
  if (batch.rects.length < capacity * 4) {
    batch.rects = new Float64Array(capacity * 4);
  }
  return batch;
}

/**
 * Draw the visible notes in as few canvas state changes as possible: one fill
 * per (hand, velocity bucket) instead of a style change, a shadow and a fill
 * per note.
 */
function drawRollNotes(notes, { nowBeat, height, pxPerBeat, pxPerPitch, playheadOffset }) {
  lastRollNoteCount = notes.length;
  const dense = notes.length > DENSE_ROLL_NOTES;
  const noteWidth = Math.max(4, pxPerPitch - 2);
  let selectedRect = null;

  for (const batch of rollBatches.values()) {
    batch.count = 0;
    batch.labels.length = 0;
  }

  for (const note of notes) {
    const y = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height, playheadOffset);
    const noteHeight = noteVisualHeight(note, pxPerBeat);
    if (y + noteHeight < -40 || y - noteHeight > height) {
      continue;
    }
    const x = (note.pitch - state.pitchWindow.low) * pxPerPitch + 1;
    const top = y - noteHeight;
    const hand = note.hand === "left" ? "left" : "right";
    const alpha = Math.round(velocityAlpha(note.velocity) * ALPHA_STEPS) / ALPHA_STEPS;
    const batch = rollBatch(`${hand}:${alpha}`, hand, alpha, notes.length);
    const offset = batch.count * 4;
    batch.rects[offset] = x;
    batch.rects[offset + 1] = top;
    batch.rects[offset + 2] = noteWidth;
    batch.rects[offset + 3] = noteHeight;
    batch.count += 1;

    if (!dense) {
      // Labels need their own text state per note, so they stay out of the
      // batched fill and only run while the roll is sparse enough to read.
      batch.labels.push(note);
    }
    if (note.id === state.selectedNoteId) {
      selectedRect = [x, top, noteWidth, noteHeight];
    }
  }

  for (const batch of rollBatches.values()) {
    if (batch.count === 0) {
      continue;
    }
    const color = batch.hand === "left"
      ? themeRgb("--left", [255, 159, 28])
      : themeRgb("--right", [88, 199, 243]);
    ctx.fillStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${batch.alpha})`;
    if (!dense) {
      ctx.shadowColor = batch.hand === "left"
        ? themeColor("--left", "#ff9f1c")
        : themeColor("--right", "#58c7f3");
      ctx.shadowBlur = 12;
    }
    ctx.beginPath();
    for (let index = 0; index < batch.count; index += 1) {
      const offset = index * 4;
      const x = batch.rects[offset];
      const top = batch.rects[offset + 1];
      const width = batch.rects[offset + 2];
      const noteHeight = batch.rects[offset + 3];
      if (dense) {
        // At this density the 6 px corners are a pixel wide: a plain rect is
        // the same picture for a fraction of the path cost.
        ctx.rect(x, top, width, noteHeight);
      } else {
        addRoundedRect(x, top, width, noteHeight, 6);
      }
    }
    ctx.fill();
    ctx.shadowBlur = 0;

    for (let index = 0; index < batch.labels.length; index += 1) {
      const offset = index * 4;
      drawNoteLabel(
        batch.labels[index],
        batch.rects[offset],
        batch.rects[offset + 1],
        batch.rects[offset + 2],
        batch.rects[offset + 3],
      );
    }
  }

  if (selectedRect) {
    ctx.strokeStyle = themeColor("--text", "#eef1f3");
    ctx.lineWidth = 2;
    strokeRoundedRect(selectedRect[0], selectedRect[1], selectedRect[2], selectedRect[3], 6);
  }
}

function drawGrid(width, height, pxPerPitch, pxPerBeat, nowBeat, visibleBeats = MAX_VISIBLE_BEATS, playheadOffset = 80) {
  const layer = pitchGridLayer(width, height, pxPerPitch);
  if (layer) {
    ctx.drawImage(layer, 0, 0, width, height);
  }

  // Beat lines on the quarter-note grid.
  ctx.strokeStyle = themeColor("--roll-line", "#343c44");
  const firstBeat = Math.floor(nowBeat);
  const lastBeat = firstBeat + visibleBeats + 2;
  ctx.lineWidth = 1;
  for (let beat = firstBeat; beat < lastBeat; beat += 1) {
    const y = beatToRollY(beat, nowBeat, pxPerBeat, height, playheadOffset);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Bar lines come from the meter map, so 6/8 and 3/8 bars land where the
  // music has them instead of every four beats.
  ctx.strokeStyle = themeColor("--roll-bar", "#4a5661");
  ctx.lineWidth = 2;
  for (const bar of state.timeMap.barsInRange(Math.max(0, firstBeat - 1), lastBeat)) {
    const y = beatToRollY(bar.beat, nowBeat, pxPerBeat, height, playheadOffset);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();

    // P15: Draw faint bar numbers at the left edge
    if (pxPerBeat >= 28 && y > 10 && y < height - 10) {
      ctx.fillStyle = colorWithAlpha(themeColor("--muted", "#a9b1ba"), 0.40);
      ctx.font = "500 9px system-ui";
      ctx.textAlign = "start";
      ctx.textBaseline = "middle";
      ctx.fillText(String(bar.bar + 1), 4, y - 1);
      ctx.strokeStyle = themeColor("--roll-bar", "#4a5661");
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
  if (!layoutDirty) {
    return;
  }
  layoutDirty = false;
  playheadOffsetCache = playheadBottomOffset(elements.keyboard);
  const rect = elements.canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.floor(rect.width * ratio));
  const height = Math.max(1, Math.floor(rect.height * ratio));
  if (state.canvasSize.width !== width || state.canvasSize.height !== height || state.canvasSize.ratio !== ratio) {
    elements.canvas.width = width;
    elements.canvas.height = height;
    state.canvasSize = { width, height, ratio };
    invalidateThemeCache();
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function drawNoteLabel(note, x, y, width, height) {
  // Show labels on mobile too — reduce thresholds from 14/24 to 8/16
  if (width < 8 || height < 16) {
    return;
  }
  const label = pitchName(note.pitch);
  // Adaptive font: scale down for very narrow notes
  const fontSize = Math.max(7, Math.min(13, Math.min(width - 2, height * 0.5)));
  ctx.save();
  ctx.translate(x + width / 2, y + height - 3);
  ctx.font = `700 ${fontSize}px system-ui`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = "rgba(5, 7, 10, 0.58)";
  const labelWidth = Math.min(width - 3, ctx.measureText(label).width + 6);
  fillRoundedRect(-labelWidth / 2, -fontSize - 1, labelWidth, fontSize + 4, 4);
  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  ctx.fillText(label, 0, -1);
  ctx.restore();
}

function themeColor(name, fallback) {
  let value = themeColors.get(name);
  if (value === undefined) {
    value = getComputedStyle(document.body).getPropertyValue(name).trim();
    themeColors.set(name, value);
  }
  return value || fallback;
}

function invalidateThemeCache() {
  themeColors.clear();
  gridLayer.canvas = null;
}

function themeRgb(name, fallback) {
  return themeRgbFromValue(themeColor(name, ""), fallback);
}

/**
 * Build the on-screen keys for the current pitch window (D7).
 *
 * The keys are the app's accessible input path, so each one is a real button
 * with a label, and the whole keyboard is a single tab stop: arrows move the
 * focused key, Enter or Space plays it.  Eighty-eight tab stops are exactly
 * what the decision rules out.
 */
function buildKeyboard() {
  const window = state.pitchWindow;
  const whitePitches = whitePitchesIn(window, isBlackPitch);
  const whiteWidth = 100 / Math.max(1, whitePitches.length);
  if (!pitchWindowContains(window, state.focusedKeyPitch)) {
    state.focusedKeyPitch = Math.round((window.low + window.high) / 2);
  }

  elements.keyboard.replaceChildren();
  for (let pitch = window.low; pitch <= window.high; pitch += 1) {
    const key = document.createElement("button");
    key.type = "button";
    key.dataset.pitch = String(pitch);
    const black = isBlackPitch(pitch);
    key.className = `key playable ${black ? "black" : "white"}`;
    key.setAttribute("aria-label", pitchName(pitch));
    key.title = pitchName(pitch);
    key.tabIndex = pitch === state.focusedKeyPitch ? 0 : -1;
    const whiteIndex = whitePitches.findIndex((candidate) => candidate >= pitch) - (black ? 0.35 : 0);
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
    key.addEventListener("focus", () => {
      state.focusedKeyPitch = pitch;
    });
    elements.keyboard.append(key);
  }
  updateKeyboard();
}

/** Move the single tab stop to `pitch`, revealing it if it is out of view. */
function moveKeyFocus(pitch) {
  const clamped = Math.max(LOW_NOTE, Math.min(HIGH_NOTE, Math.round(pitch)));
  state.focusedKeyPitch = clamped;
  if (!pitchWindowContains(state.pitchWindow, clamped)) {
    setPitchWindow(revealPitch(state.pitchWindow, clamped));
  }
  /** @type {HTMLElement|null} */
  let focusTarget = null;
  for (const child of elements.keyboard.children) {
    const key = /** @type {HTMLElement} */ (child);
    const isTarget = Number(key.dataset.pitch) === clamped;
    key.tabIndex = isTarget ? 0 : -1;
    if (isTarget) {
      focusTarget = key;
    }
  }
  focusTarget?.focus();
}

/** Keyboard navigation and play for the on-screen keys (D7). */
function handleKeyboardGroupKeyDown(event) {
  const step = event.shiftKey ? 12 : 1;
  if (event.key === "ArrowRight" || event.key === "ArrowUp") {
    event.preventDefault();
    moveKeyFocus(state.focusedKeyPitch + step);
    return;
  }
  if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
    event.preventDefault();
    moveKeyFocus(state.focusedKeyPitch - step);
    return;
  }
  if (event.key === "Home") {
    event.preventDefault();
    moveKeyFocus(state.pitchWindow.low);
    return;
  }
  if (event.key === "End") {
    event.preventDefault();
    moveKeyFocus(state.pitchWindow.high);
    return;
  }
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    const pitch = state.focusedKeyPitch;
    triggerInputPitch(pitch, 84);
    elements.inputStatus.textContent = `Клавиатура: ${pitchName(pitch)}`;
    window.setTimeout(() => {
      state.activePitches.delete(pitch);
      updateKeyboard();
    }, 160);
  }
}

/**
 * Keyboard toggle removed — keyboard/pianoroll is always visible.
 */
function initKeyboardToggle() {
  // Keep keyboard always visible — no toggle button, no collapse behavior.
}

/**
 * Return the playhead Y offset from the bottom of the canvas.
 * Keyboard is always visible, so its height is measured — once per layout
 * change rather than once per frame.
 */
function getPlayheadOffset() {
  return playheadOffsetCache;
}

async function connectMidi() {
  if (!navigator.requestMIDIAccess) {
    elements.midiButton.textContent = "MIDI недоступен";
    setMidiStatus("MIDI нет", false, "Этот браузер не поддерживает Web MIDI");
    return;
  }
  try {
    const midi = await navigator.requestMIDIAccess();
    for (const input of midi.inputs.values()) {
      input.onmidimessage = handleMidiMessage;
    }
    elements.midiButton.textContent = `MIDI: ${midi.inputs.size}`;
    const connected = midi.inputs.size > 0;
    setMidiStatus(
      connected ? `MIDI ${midi.inputs.size}` : "MIDI 0",
      connected,
      connected ? `Подключено устройств: ${midi.inputs.size}` : "MIDI-устройства не найдены",
    );
  } catch (error) {
    elements.midiButton.textContent = "MIDI отклонён";
    setMidiStatus("MIDI ✕", false, `Доступ к MIDI не получен: ${error.message}`);
  }
}

/**
 * D7: the MIDI state is readable without opening the settings panel — the
 * button above the keys is both the status and the way to connect.
 */
function setMidiStatus(label, connected, title) {
  if (!elements.midiStatusButton) {
    return;
  }
  elements.midiStatusText.textContent = label;
  elements.midiStatusButton.classList.toggle("connected", connected);
  elements.midiStatusButton.title = title;
  elements.midiStatusButton.setAttribute("aria-label", `${label}. ${title}`);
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
  if (!state.playing || !["practice", "wait"].includes(elements.modeSelect.value) || transport.isCountingIn(clockSeconds)) {
    return;
  }
  const beat = applyLatencyCorrection(currentBeat(), state.latency.latencyMs, secondsPerBeat(currentBeat()));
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
  if (!state.playing || transport.isCountingIn(clockSeconds)) {
    elements.inputStatus.textContent = "Задержка: сначала нажмите Play, затем нажимайте клавиши под метроном.";
    return true;
  }
  const result = recordLatencyTap(state.latency, currentBeat(), secondsPerBeat(currentBeat()));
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

/** Flash a key once its scheduled onset arrives (lookahead can be ahead). */
function flashKeyAt(pitch, delayMs) {
  if (!(delayMs > 1)) {
    flashKey(pitch);
    return;
  }
  const timerId = setTimeout(() => {
    state.flashTimers.delete(timerId);
    flashKey(pitch);
  }, delayMs);
  state.flashTimers.add(timerId);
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
    const element = /** @type {HTMLElement} */ (key);
    element.classList.toggle("active", state.activePitches.has(Number(element.dataset.pitch)));
  }
}

function updateStats() {
  const expected = visibleNotes().length;
  const summary = summarizePractice(state.stats, expected, Number(elements.tempoSlider.value));
  elements.hitCount.textContent = String(state.stats.hits);
  elements.missCount.textContent = String(state.stats.misses);
  elements.extraCount.textContent = String(state.stats.extras);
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
    state.progress,
    selectedChunk().id,
    summary,
    Number(elements.tempoSlider.value),
    noteErrors,
    progressIdentity(),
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
  const notes = visibleNotes();
  const chunk = selectedChunk();
  const nextBeat = nextExpectedBeat(notes, state.waitBeat);
  if (nextBeat === null || nextBeat >= chunk.endBeat) {
    state.waitBeat = chunk.endBeat;
    state.waitRest = null;
    state.playing = false;
    state.audioGeneration = transport.stop();
    updatePlaybackButtons();
    finishPractice();
    draw();
    return;
  }

  // A real rest is played out at tempo; a short gap between onsets advances
  // the playhead at once, as before.
  const rest = restBetween(notes, state.waitBeat, { nextBeat });
  if (rest) {
    const now = audioNow();
    state.waitRest = rest;
    syncTransport(now);
    state.audioGeneration = transport.start({ beat: rest.fromBeat, now });
    state.lastMetronomeBeat = null;
    draw();
    return;
  }

  state.waitBeat = nextBeat;
  draw();
}

function playMetronome(beat) {
  const countingIn = transport.isCountingIn(clockSeconds);
  // During count-in, always click — count-in IS a metronome.
  // Otherwise respect the metronome toggle.
  if (!countingIn && !elements.metronomeToggle.checked) {
    return;
  }
  const metronomeBeat = Math.floor(beat);
  if (metronomeBeat === state.lastMetronomeBeat) {
    return;
  }
  state.lastMetronomeBeat = metronomeBeat;
  // The accent follows the meter map: the first beat of the bar, or the first
  // click of the count-in bar.
  const barLength = state.timeMap.barLengthAtBeat(Math.max(0, metronomeBeat));
  const accent = countingIn
    ? Math.abs((transport.startBeat - metronomeBeat) % barLength) < 1e-6
    : Math.abs(state.timeMap.barAtBeat(Math.max(0, metronomeBeat)).beatInBar) < 1e-6;
  audio.playClick(accent);
}

function drawCountIn(width, height) {
  if (!state.playing || !transport.isCountingIn(audioNow())) {
    return;
  }
  const remaining = Math.ceil(transport.countInRemainingBeats(clockSeconds));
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
  if (!state.baseArrangement || !state.selectedNoteId) {
    return;
  }
  state.undoStack.push(cloneArrangement(state.baseArrangement));
  state.baseArrangement = updateArrangementNote(state.baseArrangement, state.selectedNoteId, {
    confidence: 1,
    source: "manual",
  });
  refreshArrangement();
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
  if (!state.baseArrangement) {
    return;
  }
  const doubtful = lowConfidenceNotes(state.arrangement);
  if (doubtful.length === 0) {
    return;
  }
  state.undoStack.push(cloneArrangement(state.baseArrangement));
  const ids = new Set(doubtful.map((note) => note.id));
  state.baseArrangement = {
    ...state.baseArrangement,
    rightHand: state.baseArrangement.rightHand.map((note) => ids.has(note.id) ? reviewedNote(note) : note),
    leftHand: state.baseArrangement.leftHand.map((note) => ids.has(note.id) ? reviewedNote(note) : note),
  };
  refreshArrangement();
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

/** Append one rounded rect to the current path (no beginPath, no fill). */
function addRoundedRect(x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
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
  try {
    const snapshot = buildProjectSnapshot(state);
    state.documentId = snapshot.documentId;
    state.revision = snapshot.revision;
    const fileName = `${safeFileName(snapshot.song?.title ?? "project")}.piano.json`;
    downloadBlob(JSON.stringify(snapshot, null, 2), fileName, "application/json");
    elements.songMeta.textContent = `${state.song.title} · Сохранено локально: ${fileName}`;
  } catch (error) {
    elements.songMeta.textContent = `Ошибка сохранения: ${error.message}`;
  }
}

function handleOpenProjectDialog() {
  // Local project file flow — the cloud Save/Open required a login UI that was
  // removed, so projects are saved/opened as JSON files on disk instead.
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    try {
      const project = JSON.parse(await file.text());
      if (!project || typeof project !== "object" || !project.song) {
        throw new Error("Файл не похож на проект Piano.");
      }
      await handleLoadProjectObject(project);
    } catch (error) {
      elements.songMeta.textContent = `Ошибка открытия: ${error.message}`;
    }
  });
  input.click();
}

async function handleLoadProjectObject(project) {
  const restored = restoreProjectState(project);
  claimDocumentOwnership();

  stopPlayback();
  resetBarSelection();
  adoptSong(restored.song);
  state.baseArrangement = restored.baseArrangement;
  state.arrangement = restored.arrangement ?? restored.baseArrangement;
  syncSampleRange();
  state.harmony = restored.harmony;
  state.baseHarmony = restored.baseHarmony ?? restored.harmony;
  state.progress = restored.progress || { version: 1, chunks: {} };
  state.audioJob = restored.audioJob || null;
  state.documentId = restored.documentId;
  state.revision = restored.revision;
  state.provenance = restored.provenance;
  state.beatAtStart = 0;
  state.selectedNoteId = null;
  state.selectedChordKey = null;
  state.undoStack = [];
  state.evaluation = createEvaluationSession();
  state.stats = { hits: 0, misses: 0, extras: 0 };
  syncTransposeSelectToArrangement(state.arrangement);
  // The key can only be built once documentId, revision and the transpose
  // selector carry the restored values.
  state.progressKey = progressKeyForState();

  updateAudioJobUi();
  updateUi();
  draw();
  elements.songMeta.textContent = `${state.song.title} · Загружено из проекта`;
  // P31: Warm up audio samples after project load so first Play is instant
  audio.warmupSamples().catch(() => {});
}

function syncTransposeSelectToArrangement(arrangement) {
  // The restored view must be re-derivable from the base: select exactly the
  // saved transposition (adding an option when it is outside the preset list).
  const value = String(arrangementTransposeSemitones(arrangement));
  const options = Array.from(elements.transposeSelect.options ?? []);
  if (!options.some((option) => option.value === value)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = Number(value) > 0 ? `+${value}` : value;
    elements.transposeSelect.append(option);
  }
  elements.transposeSelect.value = value;
}

// Auth UI handlers removed — auth button is removed

// -----------------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------------

window.addEventListener("resize", () => {
  invalidateLayout();
  draw();
});
window.addEventListener("orientationchange", invalidateLayout);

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
/** @type {any} */ (window).__PIANO_TRAINER_TEST__ = {
  loadDemoSong,
  // Used by the production E2E to load a real import result from the server
  // without driving the dialog, so the job lifecycle and the app's handling of
  // its result are tested separately.
  loadAudioImportResult: (result) => loadAudioImportResultImpl(result),
};
