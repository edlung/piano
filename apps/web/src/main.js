import { createLessonResults } from "./lesson-results.js";
import { createLessonDrafts } from "./lesson-drafts.js";
import { createAttemptWindow, progressRange } from "./attempt-window.js";
import { installMotion } from "./motion/studio.js";
import { readPreferences } from "./motion/preferences.js";
import { chordWindow } from "./motion/chord-window.js";
import { lanes, waitOnset } from "./motion/geometry.js";
import {
  deleteArrangementNote,
  findArrangementNote,
  moveArrangementNote,
  resizeArrangementNote,
  transposeArrangementNote,
} from "./editor.js";
import { parseMidi } from "./midi.js";
import { writeArrangementMidi } from "./midi-writer.js";
import {
  chunkProgressMeta,
  summarizeProgress,
} from "./progress-store.js";
import { analyzeHarmony, formatChord } from "./harmonic-analysis.js";
import { confidenceLabel, lowConfidenceNotes } from "./review.js";
import { recommendTranspose } from "./transpose.js";
import { parseArrangementFile } from "./arrangement-import.js";
import { createPracticeReport } from "./report.js";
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
import { EXAMPLES, findExample } from "./examples.js";
import { createRecentStore, browserAdapter, recentId, relativeDay } from "./recent-store.js";
import { loadHistory, mergeHistory, hasPendingHistory, retryHistory } from "./practice-history.js";
import {
  WORDS,
  chordPrompt,
  difficultyLabel,
  formatClock,
  fragmentName,
  fragmentOptionLabel,
  plural,
  snapTempo,
  songSummaryLine,
  toggleHand,
} from "./ux-format.js";
import {
  createToasts,
  initTabs,
  renderExamples,
  renderFragmentList,
  renderHud,
  renderRecent,
} from "./app-ui.js";
import {
  authFetch,
} from "./auth-client.js";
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
import { createDocumentController } from "./document-controller.js";
import { neededPitchRange } from "./sample-cache.js";
import { createRenderer } from "./renderer.js";
import {
  createPitchWindow,
  fitPitchWindow,
  fullPitchWindow,
  keyMetrics,
  panPitchWindow,
  pitchWindowContains,
  revealPitch,
  zoomPitchWindow,
} from "./pitch-window.js";
import { describeReport } from "./note-input.js";
import { createPracticeSession } from "./practice-session.js";
import { createReviewPanel } from "./review-panel.js";
import { createTutorPanel } from "./tutor-panel.js";
import { createProjectPanel } from "./project-panel.js";
import { createTransport } from "./transport.js";
import { AudioEngine } from "./audio-engine.js";
import { openMidiInNeothesia } from "./neothesia.js";
import {
  barSelectionLabel,
  beatToRollY,
  clampBeat,
  formatSemitones,
  isBlackPitch,
  isFormControl,
  isTypingControl,
  makeAudioUrl,
  noteVisualHeight,
  pitchName,
  playheadY,
  safeFileName,
  sameChordPosition,
  timelineStep,
} from "./piano-utils.js";
import { MAX_VISIBLE_BEATS } from "./piano-roll-view.js";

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
  audioImportModel: dom.select("#audioImportModel"),
  audioImportDemucsToggle: dom.input("#audioImportDemucsToggle"),
  audioImportMinimize: dom.button("#audioImportMinimizeButton"),
  audioImportElapsed: dom.el("#audioImportElapsed"),
  audioKindBand: dom.input("#audioKindBand"),
  audioModelAlt: dom.input("#audioModelAlt"),
  audioClipStart: dom.input("#audioClipStart"),
  audioClipEnd: dom.input("#audioClipEnd"),
  arrangementFile: dom.input("#arrangementFile"),
  songTitle: dom.el("#songTitle"),
  songMeta: dom.el("#songMeta"),
  tempoDown: dom.button("#tempoDownButton"),
  tempoUp: dom.button("#tempoUpButton"),
  tempoPresets: /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll(".tempoPreset")]),
  importPill: dom.button("#importProgressPill"),
  importPillFill: dom.el("#importPillFill"),
  importPillText: dom.el("#importPillText"),
  shortcutsButton: dom.button("#shortcutsButton"),
  shortcutsDialog: dom.dialog("#shortcutsDialog"),
  shortcutsClose: dom.button("#shortcutsCloseButton"),
  rollArea: dom.el("#rollArea"),
  practiceHud: dom.el("#practiceHud"),
  hudAccuracy: dom.el("#hudAccuracy"),
  hudStreak: dom.el("#hudStreak"),
  hudHits: dom.el("#hudHits"),
  hudMisses: dom.el("#hudMisses"),
  hudExtras: dom.el("#hudExtras"),
  waitPrompt: dom.el("#waitPrompt"),
  handLegend: dom.el("#handLegend"),
  startScreen: dom.el("#startScreen"),
  startMidiFile: dom.input("#startMidiFile"),
  startImportButton: dom.button("#startImportButton"),
  exampleList: dom.el("#exampleList"),
  recentBlock: dom.el("#recentBlock"),
  recentList: dom.el("#recentList"),
  continueCard: dom.el("#continueCard"),
  continueTitle: dom.el("#continueTitle"),
  continueMeta: dom.el("#continueMeta"),
  continueButton: dom.button("#continueButton"),
  resultCard: dom.el("#resultCard"),
  resultClose: dom.button("#resultCloseButton"),
  resultStars: dom.el("#resultStars"),
  resultTitle: dom.el("#resultTitle"),
  resultAccuracy: dom.el("#resultAccuracy"),
  resultCounts: dom.el("#resultCounts"),
  resultTempo: dom.el("#resultTempo"),
  resultTempoText: dom.el("#resultTempoText"),
  resultTempoUndo: dom.button("#resultTempoUndo"),
  resultWeak: dom.el("#resultWeak"),
  resultWeakText: dom.el("#resultWeakText"),
  resultWeakButton: dom.button("#resultWeakButton"),
  resultTip: dom.el("#resultTip"),
  resultRetryButton: dom.button("#resultRetryButton"),
  resultSlowerButton: dom.button("#resultSlowerButton"),
  resultNextButton: dom.button("#resultNextButton"),
  noteToolbar: dom.el("#noteToolbar"),
  noteToolbarLabel: dom.el("#noteToolbarLabel"),
  noteToolbarClose: dom.button("#noteToolbarClose"),
  reviewGuide: dom.el("#reviewGuide"),
  reviewGuideText: dom.el("#reviewGuideText"),
  reviewGuideListen: dom.button("#reviewGuideListen"),
  reviewGuideKeep: dom.button("#reviewGuideKeep"),
  reviewGuideDelete: dom.button("#reviewGuideDelete"),
  reviewGuideSkip: dom.button("#reviewGuideSkip"),
  reviewGuideDone: dom.button("#reviewGuideDone"),
  startReview: dom.button("#startReviewButton"),
  rotateHint: dom.el("#rotateHint"),
  rotateHintDismiss: dom.button("#rotateHintDismiss"),
  dropOverlay: dom.el("#dropOverlay"),
  practiceBar: dom.el("#practiceBar"),
  modeButtons: /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll("#modeSegment [data-mode]")]),
  practiceSettingsButton: dom.button("#practiceSettingsButton"),
  handLeftChip: dom.button("#handLeftChip"),
  handRightChip: dom.button("#handRightChip"),
  fragmentList: dom.el("#fragmentList"),
  historySummary: dom.el("#historySummary"),
  historyChart: dom.el("#historyChart"),
  difficultyHint: dom.el("#difficultyHint"),
  panelTabs: /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll(".panelTabs [role=tab]")]),
  toastRegion: dom.el("#toastRegion"),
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
  reviewSection: dom.el("#reviewSection"),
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
  // Auth and the cloud project list are removed: projects are files (D5).
  modeHelp: dom.el("#modeHelp"),
  // Confirm dialog
  confirmDialog: dom.dialog("#confirmDialog"),
  confirmDialogTitle: dom.el("#confirmDialogTitle"),
  confirmDialogMessage: dom.el("#confirmDialogMessage"),
  confirmDialogCancel: dom.button("#confirmDialogCancel"),
  confirmDialogOk: dom.button("#confirmDialogOk"),
  // Accessibility live region
  practiceAnnouncement: dom.el("#practiceAnnouncement"),
};

const toasts = createToasts(elements.toastRegion);

/** A short message at the bottom of the screen (errors, saves, imports). */
function notify(message, options = {}) {
  return toasts.show(message, options);
}

// Recently opened songs (IndexedDB) and the practice diary (localStorage).
const recent = createRecentStore(browserAdapter(), { canPrune: id => drafts.prune(id) });

/**
 * D1: the document and everything derived from it — the song, its time map,
 * the editable arrangement, the harmony and the interval indexes — has one
 * owner with explicit commands.  What is left in `state` below is the
 * application's own session: playback, selection, input and progress.
 */
const doc = createDocumentController(() => drafts.edited());

/**
 * D1: the attempt being played and the progress it is recorded against have
 * one owner too — the live evaluation, what it has judged, the running counts
 * and the stored record move together or not at all.
 */
const practice = createPracticeSession({ storage: localStorage });

/** @type {import('./types.ts').AppState} */
const state = {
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
  // D7: one pitch window shared by the roll and the on-screen keys.
  pitchWindow: fullPitchWindow(),
  focusedKeyPitch: 60,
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
  activePitches: new Set(),
  activeComputerKeys: new Set(),
  flashTimers: new Set(),
  waitBeat: 0,
  selectedNoteId: null,
  selectedChordKey: null,
  audioJob: null,
  audioImportFile: null,
  audioImportSource: "youtube",
  audioImportJobId: null,
  audioImportPollTimer: null,
  latency: createLatencyProfile(),
  // P26: sidebar auto-expand removed; sidebar toggles only via manual button
  _firstLoadHandled: false,
  // UX pass: what the player sees while and after playing.
  streak: 0,
  attempt: createAttemptWindow(),
  keyResults: new Map(),
  expectedKeySignature: "",
  lastResult: null,
  currentRecentId: null,
  reviewGuideActive: false,
};

// ---------------------------------------------------------------------------
// Playback clock and transport (D3)
// ---------------------------------------------------------------------------

const transport = createTransport({ timeMap: doc.timeMap });

// D1: the roll's renderer owns the canvas, the theme and layer caches and its
// own profile.  D6: it times its own work, so the p95 budget is a measurement
// rather than a claim.  `?profile=1` draws the readout on the roll; the same
// numbers are always available through window.pianoDiagnostics().
const motion = readPreferences();
let view = null;
const renderer = createRenderer({ motion, canvas: elements.canvas, keyboard: elements.keyboard });
const showRenderProfile = new URLSearchParams(window.location.search).has("profile");

/** Shown on the roll while no document is loaded. */
// The start screen covers the roll while nothing is open; the canvas only
// paints its background.
const EMPTY_ROLL_TEXT = "";

/**
 * One place to read the measured numbers from the page: render percentiles,
 * the decoded-sample budget, note counts and the transport clock.  Used by the
 * profile overlay and by browser checks instead of guessing from the UI.
 */
/** @type {any} */ (window).pianoDiagnostics = () => ({
  render: renderer.summary(),
  samples: audio.cacheStats(),
  notes: {
    total: doc.noteCount,
    inChunk: doc.arrangement ? visibleNotes().length : 0,
    inRollWindow: renderer.noteCount(),
    handMode: elements.handModeSelect.value,
    neededRange: audio.neededRange,
  },
  transport: transport.inspect(),
  time: {
    tempoEvents: doc.timeMap.tempoEvents.length,
    meterEvents: doc.timeMap.meterEvents.length,
    barLengthBeats: doc.timeMap.barLengthAtBeat(0),
  },
  input: doc.inputReport,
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
  transport.setTimeMap(doc.timeMap, now);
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
  loadAudioImportResult: async (result) => {
    if (await drafts.allowChange()) loadAudioImportResultImpl(result);
    else notify("Импорт готов. Текущие правки сохранены на экране.", {
      action: { label: "Открыть", run: async () => { if (await drafts.allowChange()) loadAudioImportResultImpl(result); } },
    });
  },
  onBackground: updateImportPill,
  notify: (notice) => {
    if (notice.type === "ready") {
      notify("Ноты из записи готовы.", {
        type: "success",
        action: { label: "Открыть", run: notice.open },
      });
    } else {
      notify(notice.message, { type: "error", action: { label: "Импорт", run: () => audioImport.openAudioImportDialog() } });
    }
  },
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

// Function declarations below (rebuildArrangement, updateUi, ...) are
// hoisted, so the panel can close over them here even though they are
// defined later in this module.
const reviewPanel = createReviewPanel({
  state,
  elements,
  doc,
  afterArrangementChanged,
  rebuildArrangement,
  updateUi,
  updateEditor,
  updateHarmonyUi,
  updateProgressUi,
  draw,
});
const {
  update: updateReviewUi,
  selectNextLowConfidence,
  selectNextLowChord,
  acceptSelectedNote,
  acceptSelectedChord,
  acceptAllNotes,
  acceptAllChords,
  muteSelectedChord,
  applySelectedChordEdit,
} = reviewPanel;

const tutorPanel = createTutorPanel({
  state,
  elements,
  doc,
  practice,
  selectedChunk,
  updateHarmonyUi,
  updateProgressUi,
  setTempoPercent,
  setLoopEnabled,
  startPlayback,
  draw,
  chunkDisplayName,
});
const {
  update: updateTutorUi,
  selectFocus: selectTutorFocus,
} = tutorPanel;

const projectPanel = createProjectPanel({
  state,
  elements,
  doc,
  practice,
  claimDocumentOwnership,
  stopPlayback,
  resetBarSelection,
  adoptSong,
  finishLoadingArrangement,
  downloadBlob,
  notify,
  allowChange: () => drafts.allowChange(),
  onOpenFile: text => rememberRecent("project", text, text),
  saved: () => {
    practice.useDocument({song:doc.song, arrangement:doc.arrangement, identity:progressIdentity(), progress:practice.progress});
    drafts.saved();
  },
  allowDiary: async count => {
    elements.confirmDialogOk.textContent = "Добавить записи";
    elements.confirmDialogCancel.textContent = "Только пьеса";
    return Boolean(await showConfirmDialog("Объединить дневники?", "Записей в файле — " + count + ". Они могут относиться к другим песням. Пьеса откроется в любом случае."));
  },
  exportHistory: () => loadHistory(localStorage),
  importHistory: (entries) => {
    mergeHistory(localStorage, entries);
    renderHistoryUi();
  },
});
const {
  save: handleSaveProject,
  openDialog: handleOpenProjectDialog,
} = projectPanel;

const drafts = createLessonDrafts({
  doc, state, practice, controls: elements, currentBeat, panel: projectPanel, notify,
  registerPreview: () => rememberRecent("example", "clair", { exampleId: "clair" }),
});

const {
  buildAttemptResult, partialAttemptSummary, showAttemptResult, hideResultCard,
  retryFromResult, playNextFragment, recordHistory, renderHistoryUi,
} = createLessonResults({
  doc, state, elements, practice, motion, targetNotes, barIndexAtBeat, selectedChunk,
  currentBeat, updatePracticeOverlay, setTempoPercent, startPlayback, chunkDisplayName, updateSaveWarning,
});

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
[elements.audioImportDialog, elements.confirmDialog, elements.shortcutsDialog].forEach((dlg) => {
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
 * A newer document is taking over the workspace: a pending import must
 * never replace it afterwards.
 */
function claimDocumentOwnership() {
  audioImport.invalidateForNewDocument();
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
  // With a note selected the arrows edit it (handled on window).
  if (state.selectedNoteId && !state.playing && NOTE_EDIT_KEYS.has(event.key)) return;

  if (event.key === " " || event.code === "Space") {
    event.preventDefault();
    event.stopPropagation(); // prevent window handler from double-firing
    if (doc.arrangement) {
      togglePlayback();
    }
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
    elements.confirmDialogCancel.focus();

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
    elements.confirmDialogCancel.focus();
  });
}

buildKeyboard();
updateZoomUi();
renderer.drawEmpty(EMPTY_ROLL_TEXT);
initKeyboardToggle();
elements.countInToggle.checked = false;
elements.metronomeToggle.checked = false;
// P9: initialize mode help text
updateModeHelp();

elements.toggleSidebar.addEventListener("click", toggleSidebar);
// P13: Sidebar skip-link — expand sidebar when target is hidden
elements.file.addEventListener("change", handleFile);
elements.startMidiFile.addEventListener("change", handleFile);
elements.audioImportButton.addEventListener("click", openAudioImportDialog);
elements.startImportButton.addEventListener("click", openAudioImportDialog);
elements.importPill.addEventListener("click", openAudioImportDialog);
elements.audioImportMinimize.addEventListener("click", () => audioImport.minimizeAudioImport());
elements.audioImportClose.addEventListener("click", () => {
  // The cross keeps a running import going in the background; Cancel stops it.
  if (audioImport.isRunning()) {
    audioImport.minimizeAudioImport();
  } else {
    closeAudioImportDialog();
  }
});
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
elements.arrangementFile.addEventListener("change", handleArrangementFile);
elements.play.addEventListener("click", togglePlayback);
elements.stop.addEventListener("click", () => stopPlayback({ showPartial: true }));
elements.loopSelect.addEventListener("click", toggleLoop);
elements.tempoSlider.addEventListener("input", handleTempoInput);
elements.tempoDown.addEventListener("click", () => setTempoPercent(snapTempo(state.tempoPercent - 5)));
elements.tempoUp.addEventListener("click", () => setTempoPercent(snapTempo(state.tempoPercent + 5)));
for (const preset of elements.tempoPresets) {
  preset.addEventListener("click", () => setTempoPercent(Number(preset.dataset.tempo)));
}
for (const button of elements.modeButtons) {
  button.addEventListener("click", () => setPracticeMode(button.dataset.mode));
}
elements.modeButtons[0]?.parentElement?.addEventListener("keydown", handleModeSegmentKeyDown);
elements.handLeftChip.addEventListener("click", () => setHandMode(toggleHand(/** @type {any} */ (elements.handModeSelect.value), "left")));
elements.handRightChip.addEventListener("click", () => setHandMode(toggleHand(/** @type {any} */ (elements.handModeSelect.value), "right")));
elements.practiceSettingsButton.addEventListener("click", () => togglePracticeSheet());
document.addEventListener("pointerdown", (event) => {
  if (elements.practiceBar.classList.contains("sheetOpen") && !elements.practiceBar.contains(/** @type {Node} */ (event.target))) {
    togglePracticeSheet(false);
  }
});
elements.shortcutsButton.addEventListener("click", openShortcuts);
elements.shortcutsClose.addEventListener("click", () => elements.shortcutsDialog.close());
elements.continueButton.addEventListener("click", () => {
  const id = elements.continueButton.dataset.recent;
  if (id) {
    openRecent(id);
  }
});
elements.resultClose.addEventListener("click", hideResultCard);
elements.resultRetryButton.addEventListener("click", () => retryFromResult());
elements.resultSlowerButton.addEventListener("click", () => retryFromResult({ slower: true }));
elements.resultNextButton.addEventListener("click", playNextFragment);
elements.resultTempoUndo.addEventListener("click", () => {
  const change = state.lastResult?.tempoChange;
  if (change) {
    setTempoPercent(change.from);
    elements.resultTempo.hidden = true;
  }
});
elements.resultWeakButton.addEventListener("click", () => {
  const spot = state.lastResult?.weakSpots?.[0];
  hideResultCard();
  if (spot) {
    selectBarRange(spot.firstBar, spot.lastBar);
    setLoopEnabled(true);
    notify(`Выбраны ${elements.chunkSelect.selectedOptions[0]?.textContent?.toLowerCase() ?? "такты"} — нажмите ▶, они будут повторяться.`);
  }
});
elements.noteToolbarClose.addEventListener("click", clearNoteSelection);
elements.startReview.addEventListener("click", startReviewGuide);
elements.reviewGuideListen.addEventListener("click", listenToSelectedNote);
elements.reviewGuideKeep.addEventListener("click", () => {
  acceptSelectedNote();
  advanceReviewGuide();
});
elements.reviewGuideDelete.addEventListener("click", () => {
  deleteSelected();
  advanceReviewGuide();
});
elements.reviewGuideSkip.addEventListener("click", advanceReviewGuide);
elements.reviewGuideDone.addEventListener("click", endReviewGuide);
elements.rotateHintDismiss.addEventListener("click", () => {
  document.body.classList.add("rotateHintDismissed");
  try {
    localStorage.setItem("piano-trainer:rotate-hint-dismissed", "1");
  } catch {
    // only a convenience
  }
});
try {
  if (localStorage.getItem("piano-trainer:rotate-hint-dismissed")) {
    document.body.classList.add("rotateHintDismissed");
  }
} catch {
  // private mode: the hint just shows again
}
initDragAndDrop();
initTabs(elements.panelTabs);
elements.chunkSelect.addEventListener("change", () => {
  if (state._seekInProgress) {
    return;  // beatAtStart is set by seekToBeat
  }
  hideResultCard();
  const start = selectedChunk().startBeat;
  state.beatAtStart = elements.modeSelect.value === "wait" ? waitOnset(visibleNotes(), start) : start;
  state.waitBeat = state.beatAtStart;
  if (state.paused) state.pausedBeat = state.beatAtStart;
  if (state.paused || state.playing) resetActiveAttempt(state.beatAtStart);
  else state.attempt.clear();
  updateTimelineUi();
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
  if (state.playing || state.paused) resetActiveAttempt(currentBeat());
  else state.attempt.clear();
  // Hands are part of the progress identity, and of what the transport plays.
  refreshProgressKey();
  if (transport.playing || transport.paused) {
    transport.setNotes(visibleNotes());
    releaseScheduledAudio({ pendingOnly: true });
  }
  updateProgressUi();
  if ((state.playing || state.paused) && elements.modeSelect.value === "wait") {
    if (state.playing && !visibleNotes().length) togglePause();
    seekToBeat(state.waitBeat);
  }
  updateStats();
  syncPracticeControls();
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

elements.updateApply.addEventListener("click", async () => {
  if (!waitingWorker) {
    elements.updateBanner.hidden = true;
    return;
  }
  if (!await drafts.allowChange()) return;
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
elements.focusChunk.addEventListener("click", selectTutorFocus);
elements.saveProject.addEventListener("click", () => handleSaveProject());
document.getElementById("personalCopy").onclick = () => handleSaveProject("personal");
document.getElementById("shareCopy").onclick = () => handleSaveProject("share");
if (!["localhost","127.0.0.1","[::1]"].includes(location.hostname)) {
  elements.openNeothesia.textContent = "Скачать MIDI для Neothesia";
  elements.openNeothesia.title = "Откройте скачанный файл в программе на своём устройстве";
}
elements.loadProject.addEventListener("click", handleOpenProjectDialog);
elements.modeSelect.addEventListener("change", () => {
  clearExpectedKeys();
  if (state.playing || state.paused) {
    seekToBeat(state.paused ? state.pausedBeat : currentBeat());
  } else state.attempt.clear();
  // The evaluation mode is part of the progress identity.
  refreshProgressKey();
  updateProgressUi();
  updateModeHelp();
  draw();
});
// Auth events removed
window.addEventListener("keydown", handleComputerKeyDown);
window.addEventListener("keyup", handleComputerKeyUp);

async function handleFile(event) {
  const input = event.target;
  const file = input.files?.[0];
  if (!file) {
    return;
  }
  try {
    await openAnyFile(file);
  } finally {
    // Choosing the same file again must fire `change` again.
    input.value = "";
  }
}

const AUDIO_FILE = /\.(mp3|wav|flac|m4a|ogg|aac)$/i;

/**
 * One "Открыть файл" for everything the app reads: MIDI, a saved project
 * or an exported arrangement (both .json), and audio, which goes to the
 * import dialog.
 */
async function openAnyFile(file) {
  const name = file.name ?? "";
  try {
    if (AUDIO_FILE.test(name) || (file.type ?? "").startsWith("audio/") && !/midi/.test(file.type)) {
      openAudioImportDialog();
      audioImport.setAudioImportSource("file");
      audioImport.setAudioImportFile(file);
      return;
    }
    if (/\.json$/i.test(name) || file.type === "application/json") {
      const text = await file.text();
      if (await drafts.allowChange()) await openJsonText(text, name);
      return;
    }
    const buffer = await file.arrayBuffer();
    if (!await drafts.allowChange()) return;
    loadMidiBuffer(buffer, name);
    rememberRecent("midi", buffer, buffer.slice(0));
  } catch (error) {
    console.error(error);
    notify(fileErrorText(name, error), { type: "error" });
  }
}

function fileErrorText(name, error) {
  const message = String(error?.message ?? "");
  if (/MThd|MIDI|header/i.test(message)) {
    return `Файл «${name}» не похож на MIDI. Откройте файл .mid или .midi.`;
  }
  return `Не удалось открыть «${name}»: ${message || "неизвестная ошибка"}.`;
}

/** A .json file is a saved project or an exported arrangement. */
async function openJsonText(text, name = "") {
  const data = JSON.parse(text);
  if (data && typeof data === "object" && data.song && (data.documentId || data.baseArrangement)) {
    await projectPanel.loadObject(data);
    rememberRecent("project", text, text);
    return;
  }
  loadArrangementText(text);
  rememberRecent("arrangement", text, text);
  if (name) {
    announce(`Открыта аранжировка ${name}`);
  }
}

function loadDemoSong() {
  try {
    const bytes = createDemoMidi().buffer;
    loadMidiBuffer(bytes, "beginner-demo.mid");
    rememberRecent("midi", bytes, bytes.slice(0));
  } catch (error) {
    console.error(error);
    notify(`Не удалось открыть пример: ${error.message}`, { type: "error" });
  }
}

/** Open one of the built-in pieces from the start screen. */
function loadExample(id, remember = true) {
  const example = findExample(id);
  if (!example) {
    return;
  }
  try {
    const bytes = example.createMidi();
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    loadMidiBuffer(buffer, `${example.title}.mid`);
    if (doc.song) {
      doc.song.title = example.title;
      updateUi();
    }
    // К Элизе is fast for a beginner: start it slower.
    if (example.level >= 3) {
      setTempoPercent(50);
    }
    if (remember) rememberRecent("example", id, { exampleId: id }, example.title);
  } catch (error) {
    console.error(error);
    notify(`Не удалось открыть пример: ${error.message}`, { type: "error" });
  }
}

function loadMidiBuffer(buffer, fileName) {
  claimDocumentOwnership();
  resetBarSelection();
  adoptSong(parseMidi(buffer, fileName));
  doc.setSourceType("midi");
  doc.setHarmony(analyzeHarmony(doc.song));
  state.audioJob = null;
  doc.beginDocument("midi");
  updateAudioJobUi();
  rebuildArrangement({ fromSource: true });
  // P31: Warm up audio samples after MIDI load so first Play is instant
  audio.warmupSamples().catch(() => {});
}

function loadAudioImportResultImpl(result) {
  stopPlayback();
  resetBarSelection();
  const song = adoptSong(timelineTrackToSong(result.timelineTrack));
  doc.setHarmony(analyzeHarmony(song));
  state.audioJob = null;
  state.audioImportJobId = result.jobId;
  doc.beginDocument("audio_import");
  updateAudioJobUi();
  rebuildArrangement({ fromSource: true });
  notify("Ноты из записи готовы. Распознавание не идеально — проверьте сомнительные места на вкладке «Песня».", { type: "success" });
  rememberRecent("audio", result.jobId ?? song.title, result, song.title);
  // P31: Warm up audio samples after audio import so first Play is instant
  audio.warmupSamples().catch(() => {});
}

async function handleArrangementFile(event) {
  const input = event.target;
  const file = input.files?.[0];
  if (!file) {
    return;
  }

  try {
    const text = await file.text();
    if (!await drafts.allowChange()) return;
    loadArrangementText(text);
    rememberRecent("arrangement", text, text);
  } catch (error) {
    notify(fileErrorText(file.name, error), { type: "error" });
  } finally {
    input.value = "";
  }
}

function loadArrangementText(text) {
  {
    const parsed = parseArrangementFile(text);
    claimDocumentOwnership();
    stopPlayback();
    resetBarSelection();
    adoptSong(parsed.song);
    doc.setHarmony(parsed.harmony);
    state.audioJob = null;
    doc.adoptArrangement(parsed.arrangement);
    doc.beginDocument("arrangement");
    finishLoadingArrangement();
  }
}

/**
 * Take a raw song from any input path — MIDI, transcription, arrangement file,
 * restored project — through validation (D2) and build its time map.
 */
function adoptSong(rawSong) {
  const { song, report, timeMap } = doc.adopt(rawSong);
  drafts.start();
  transport.setTimeMap(timeMap, audioNow());
  const message = describeReport(report);
  if (message) {
    announce(message);
    console.warn("Входные ноты исправлены при загрузке:", report);
  }
  return song;
}

function rebuildArrangement(options = {}) {
  if (!doc.song) {
    return;
  }
  stopPlayback();
  // Re-deriving from the source drops manual edits and the undo history with
  // them, so the selection they referred to goes too.
  const fromSource = Boolean(options.fromSource) || !doc.baseArrangement;
  doc.rebuild({ fromSource, transposeSemitones: selectedTransposeSemitones() });
  if (fromSource) {
    state.beatAtStart = 0;
    state.selectedNoteId = null;
    if (!options.keepSelectedChord) {
      state.selectedChordKey = null;
    }
  }
  afterArrangementChanged();
  refreshProgressKey();
  practice.beginAttempt();
  updateUi();
  draw();
}

/**
 * Identity the current practice progress belongs to (D2): document revision,
 * hands, transposition and evaluation mode.  Tempo is attempt metadata.
 */
function progressIdentity() {
  return {
    documentId: doc.documentId,
    revision: doc.revision,
    handMode: elements.handModeSelect.value,
    transposeSemitones: selectedTransposeSemitones(),
    evaluationMode: elements.modeSelect.value,
  };
}

/**
 * Re-key and reload progress after anything the identity depends on changed.
 * Progress for another revision, hand mode or mode is a different record, so
 * it must not be shown — or written — under this one.
 */
function refreshProgressKey() {
  practice.useDocument({
    song: doc.song,
    arrangement: doc.arrangement,
    identity: progressIdentity(),
  });
}

function refreshArrangement() {
  if (!doc.baseArrangement) {
    return;
  }
  doc.setTranspose(selectedTransposeSemitones());
  afterArrangementChanged();
}

/**
 * Finish adopting an arrangement that arrived ready-made rather than being
 * derived from the song (doc.adoptArrangement/doc.restore, not doc.rebuild)
 * — an arrangement file or a restored project. rebuildArrangement() bundles
 * the equivalent sequence for one derived fresh from the song (MIDI, audio
 * import); this is its counterpart for one that is already built.
 *
 * Call after the arrangement is adopted, the document's identity is
 * established (doc.beginDocument/doc.setIdentity) and any state.audioJob
 * assignment — this does not touch either.
 *
 * @param {{progress?: object}} [options] a saved progress record to adopt
 *   verbatim (a restored project) instead of reading the identity's own key
 *   fresh (a brand-new document).
 */
function finishLoadingArrangement({ progress } = {}) {
  afterArrangementChanged();
  state.beatAtStart = 0;
  state.selectedNoteId = null;
  state.selectedChordKey = null;
  practice.beginAttempt();
  if (progress) {
    practice.useDocument({ song: doc.song, arrangement: doc.arrangement, identity: progressIdentity(), progress });
  } else {
    refreshProgressKey();
  }
  updateAudioJobUi();
  updateUi();
  draw();
  audio.warmupSamples().catch(() => {});
}

/**
 * What has to follow a new or changed arrangement outside the document: the
 * pitch range the sample set should cover and the window the keys are drawn
 * for (D6/D7).  The indexes the renderer and the evaluator read are rebuilt by
 * the document itself.
 */
function afterArrangementChanged() {
  if (!doc.arrangement) {
    audio.setNeededRange(null);
    return;
  }
  const notes = doc.allNotes();
  audio.setNeededRange(neededPitchRange(notes));
  // D7: show the range the piece uses, so the keys are playable from the start.
  setPitchWindow(fitPitchWindow(neededPitchRange(notes, { pad: 0 })));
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
  buildKeyboard();
  updateZoomUi();
  scheduleDraw();
}

function zoomPitch(factor) {
  setPitchWindow(zoomPitchWindow(state.pitchWindow, factor, { center: state.focusedKeyPitch }));
}

function fitPitchWindowToSong() {
  const range = doc.arrangement
    ? neededPitchRange([...doc.arrangement.rightHand, ...doc.arrangement.leftHand], { pad: 0 })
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
  return doc.noteIndexFor(handMode);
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
  const song = doc.song;
  const arrangement = doc.arrangement;
  elements.songTitle.textContent = song.title;
  elements.songMeta.textContent = songSummaryLine({
    seconds: doc.timeMap.beatToSeconds(songEndBeat()),
    bars: songBarCount(),
    difficulty: arrangement.summary?.estimatedDifficulty ?? null,
  });
  document.title = `${song.title} — Piano Trainer`;
  elements.startScreen.hidden = true;
  document.body.classList.remove("noDocument");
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
  fullOption.textContent = `Вся песня · ${plural(songBarCount(), WORDS.bar)}`;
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
    option.textContent = fragmentOptionLabel(chunkDisplayName(chunk), practice.progress.chunks?.[chunk.id]);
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
  elements.rightCount.textContent = String(arrangement.rightHand.length);
  elements.leftCount.textContent = String(arrangement.leftHand.length);
  elements.chunkCount.textContent = String(arrangement.practiceChunks.length);
  const difficulty = difficultyLabel(arrangement.summary?.estimatedDifficulty);
  elements.difficultyScore.textContent = difficulty ? `${"★".repeat(difficulty.stars)}${"☆".repeat(3 - difficulty.stars)} ${difficulty.text}` : "—";
  elements.difficultyHint.textContent = difficulty?.description ?? "";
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
  view?.songChanged();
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
  elements.timelineValue.textContent = "0:00 / 0:00";
  elements.timelineTrack.classList.add("disabled");
  if (elements.timelineChunks) elements.timelineChunks.innerHTML = "";
  elements.timelineBars.innerHTML = "";
  elements.timelineSelection.classList.remove("active");
  elements.rightCount.textContent = "0";
  elements.leftCount.textContent = "0";
  elements.chunkCount.textContent = "0";
  elements.difficultyScore.textContent = "—";
}

async function startPlayback() {
  if (!doc.arrangement || state.playing) {
    return;
  }
  if (elements.modeSelect.value === "wait" && !visibleNotes().length) {
    notify("В этом фрагменте нет нот для выбранной руки. Выберите другую партию или фрагмент.");
    return;
  }
  if (state.paused) {
    resumePlayback();
    return;
  }
  drafts.started();
  state.currentRepeat = 1;
  state.repeatCount = normalizeRepeatCount(loopEnabled() ? "infinite" : 1);
  enablePerformanceSamples();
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
  if (state.playing || state.paused) state.repeatCount = normalizeRepeatCount(enabled ? "infinite" : 1);
  elements.loopSelect.setAttribute("aria-pressed", enabled ? "true" : "false");
  view?.sync();
}

function handleTempoInput() {
  setTempoPercent(Number(elements.tempoSlider.value));
}

function setTempoPercent(value) {
  const min = Number(elements.tempoSlider.min);
  const max = Number(elements.tempoSlider.max);
  state.tempoPercent = Math.min(max, Math.max(min, Number(value) || min));
  elements.tempoSlider.value = String(state.tempoPercent);
  elements.tempoValue.textContent = `${state.tempoPercent} %`;
  elements.tempoSlider.setAttribute("aria-valuetext", `${state.tempoPercent} %`);
  for (const preset of elements.tempoPresets) {
    preset.setAttribute("aria-pressed", String(Number(preset.dataset.tempo) === state.tempoPercent));
  }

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

  view?.sync();
  updateTimelineUi();
  scheduleDraw();
}

async function beginChunkAttempt() {
  const chunk = selectedChunk();
  const inside = state.beatAtStart >= chunk.startBeat && state.beatAtStart < chunk.endBeat;
  const cursor = state.currentRepeat === 1 && inside ? state.beatAtStart : chunk.startBeat;
  const startBeat = elements.modeSelect.value === "wait" ? waitOnset(visibleNotes(), cursor) : cursor;
  audio.resume().catch(() => {
    notify("Браузер не дал включить звук — нажмите ▶ ещё раз.");
  });
  hideResultCard();
  togglePracticeSheet(false);
  // One bar of count-in, following the meter at the start beat: 4 beats in
  // 4/4, 3 in 6/8.
  const countInBeats = elements.countInToggle.checked ? doc.timeMap.barLengthAtBeat(startBeat) : 0;
  const now = audioNow();
  // Each attempt is measured on its own: the frames spent loading a document
  // say nothing about how the roll renders while it plays.
  renderer.resetProfile();
  syncTransport(now);
  const generation = transport.start({ beat: startBeat, now, countInBeats });
  practice.beginAttempt();
  state.streak = 0;
  state.attempt.begin(visibleNotes(), chunk, startBeat);
  Object.assign(state, {
    playing: true,
    paused: false,
    pausedBeat: 0,
    beatAtStart: startBeat,
    waitBeat: startBeat,
    waitRest: null,
    lastMetronomeBeat: null,
    audioGeneration: generation,
    countingIn: countInBeats > 0,
  });
  const status = loopStatus(state.currentRepeat, state.repeatCount);
  const hands = handModeLabel(elements.handModeSelect.value);
  elements.practiceSummary.textContent = countInBeats > 0 ? `${status} · ${hands} · Отсчёт…` : `${status} · ${hands} · Играем.`;
  updateStats();
  updatePracticeOverlay();
  updatePlaybackButtons();
  startPlaybackLoops();
}

function handleTimelinePointerDown(event) {
  if (!doc.arrangement || event.button !== 0) {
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
  if (!doc.arrangement) {
    return;
  }
  event.preventDefault();
  const step = event.shiftKey ? 4 : 1;
  // Relative to the playhead, which during playback is not the attempt start.
  seekToBeat(currentBeat() + Math.sign(event.deltaY) * step, { selectFullSong: true });
}

function seekToBeat(beat, options = {}) {
  if (!doc.arrangement) {
    return;
  }
  // Suppress the chunkSelect change handler so it doesn't reset beatAtStart
  state._seekInProgress = true;
  try {
    if (options.selectFullSong && elements.chunkSelect.value !== "__full__") {
      elements.chunkSelect.value = "__full__";
    }
  } finally {
    state._seekInProgress = false;
  }

  if (state.playing || state.paused) partialAttemptSummary();
  const cursor = clampBeat(beat, songEndBeat());
  const nextBeat = elements.modeSelect.value === "wait" && (state.paused || state.playing)
    ? waitOnset(visibleNotes(), cursor) : cursor;
  state.beatAtStart = nextBeat;
  state.waitBeat = nextBeat;
  state.pausedBeat = state.paused ? nextBeat : 0;
  state.selectedNoteId = null;

  // Seeking cancels everything already scheduled and re-anchors the clock.
  state.audioGeneration = transport.seek(nextBeat, audioNow());
  releaseScheduledAudio();
  state.waitRest = null;
  if (state.playing || state.paused) {
    resetActiveAttempt(nextBeat);
    state.lastMetronomeBeat = null;
  }
  updateHarmonyUi();
  updateProgressUi();
  updateTimelineUi();
  updateEditor();
  scheduleDraw();
}

/**
 * Stop and rewind.  `showPartial` is for the user's own Stop: what was
 * played so far is shown as an unfinished attempt (not recorded as progress).
 */
function stopPlayback({ showPartial = false, keepSelection = false } = {}) {
  const partial = showPartial && (state.playing || state.paused) ? partialAttemptSummary() : null;
  stopPlaybackLoops();
  clearFlashTimers();
  state.activePitches.clear();
  state.activeComputerKeys.clear();
  state.audioGeneration = transport.stop();
  releaseScheduledAudio();
  practice.beginAttempt();
  state.attempt.clear();
  Object.assign(state, {
    playing: false,
    paused: false,
    pausedBeat: 0,
    beatAtStart: 0,
    waitBeat: 0,
    waitRest: null,
    lastMetronomeBeat: null,
    currentRepeat: 1,
    repeatCount: 1,
  });
  if (state.latency.active) {
    state.latency = cancelLatencyCalibration(state.latency);
    updateLatencyUi();
  }
  if (!keepSelection) resetBarSelection();
  updateTimelineUi(0);
  updatePlaybackButtons();
  clearExpectedKeys();
  updateKeyboard();
  updatePracticeOverlay();
  draw();
  if (partial) {
    showAttemptResult(partial);
  }
}

function togglePause() {
  if (!state.playing || state.paused) {
    return;
  }
  // Wait mode holds its own beat; otherwise the audio clock decides where the
  // music actually was when the pause landed.
  const inWaitMode = elements.modeSelect.value === "wait";
  state.attempt.pause();
  drafts.bookmark();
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
  elements.practiceSummary.textContent = "⏸ Пауза. Нажмите ▶ или пробел, чтобы продолжить.";
  updatePlaybackButtons();
  updateKeyboard();
  draw();
}

function resumePlayback() {
  state.attempt.resume();
  const startBeat = elements.modeSelect.value === "wait"
    ? waitOnset(visibleNotes(), state.pausedBeat) : state.pausedBeat;
  // Clear any highlights held over from the paused state
  clearFlashTimers();
  state.activePitches.clear();
  const now = audioNow();
  syncTransport(now);
  const generation = transport.start({ beat: startBeat, now });
  Object.assign(state, {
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
  elements.play.disabled = !doc.arrangement;
  const pausedOrStopped = !state.playing;
  const icon = elements.play.querySelector(".transportIcon");
  icon.className = `transportIcon ${pausedOrStopped ? "playIcon" : "pauseIcon"}`;
  elements.play.setAttribute("aria-label", pausedOrStopped ? "Воспроизвести" : "Пауза");
  view?.sync();
  elements.play.title = pausedOrStopped ? "Воспроизвести (пробел)" : "Пауза (пробел)";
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
    // Scheduled on the audio clock ahead of time, like the notes above —
    // not fired reactively from the beat this tick happens to observe.
    for (const click of result.clicks) {
      scheduleClickEvent(click);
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
  if (mode === "wait") {
    // Wait mode never calls transport.tick() (there is nothing to schedule
    // ahead while the playhead is simply held), so its clicks stay on the
    // older reactive path instead of the audio-clock lookahead above.
    playMetronome(beat);
  }
  if (mode === "practice") {
    markMisses(beat);
  }
  updateExpectedKeys(beat);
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
 * A metronome click the transport already scheduled at its precise beat time
 * (D3) — this only decides whether it should sound at all: always during
 * count-in (count-in IS a metronome), otherwise only with the toggle on.
 */
function scheduleClickEvent(click) {
  const countingIn = click.beat < transport.startBeat - 1e-6;
  if (!countingIn && !elements.metronomeToggle.checked) {
    return;
  }
  audio.playClick(click.accent, click.time);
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
  elements.practiceSummary.textContent = "⏸ Пауза: приложение отстало от звука. Нажмите ▶, чтобы продолжить.";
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
  const missed = practice.missesAt(targetNotes(), beat);
  if (missed.length > 0) {
    state.streak = 0;
    flashHud("bad");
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
  return doc.timeMap.secondsPerBeatAt(beat) / tempoScale();
}

function selectedChunk() {
  if (elements.chunkSelect.value === "__bars__" && state.barSelection) {
    return state.barSelection;
  }
  if (elements.chunkSelect.value === "__full__") {
    const dur = songEndBeat() || 16;
    return { id: "__full__", name: "Вся песня", startBeat: 0, endBeat: dur };
  }
  const chunks = doc.arrangement?.practiceChunks
    ?? [{ id: "__full__", name: "Вся песня", startBeat: 0, endBeat: 16 }];
  return chunks.find((chunk) => chunk.id === elements.chunkSelect.value) ?? chunks[0];
}

function selectBarRange(startBar, endBar, { seek = true } = {}) {
  if (!doc.arrangement) {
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
  if ((state.playing || state.paused) && seek) {
    if (state.paused) state.pausedBeat = startBeat;
    transport.setNotes(visibleNotes());
    state.audioGeneration = transport.seek(startBeat, audioNow());
    releaseScheduledAudio();
    resetActiveAttempt(startBeat);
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
  return doc.beatsPerBar(beat);
}

function songBarCount() {
  return doc.barCount();
}

function barIndexAtBeat(beat) {
  return doc.barIndexAtBeat(beat);
}

function beatAtBarIndex(bar) {
  return doc.beatAtBarIndex(bar);
}

function barIndexFromTimelineX(clientX) {
  const rect = elements.timelineTrack.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  const barCount = songBarCount();
  return Math.min(barCount - 1, Math.floor(ratio * barCount));
}

function songEndBeat() {
  return doc.endBeat();
}

function updateTimelineUi(beatOverride = null) {
  if (!doc.arrangement) {
    elements.timelineSlider.disabled = true;
    elements.timelineSlider.max = "0";
    elements.timelineSlider.value = "0";
    elements.timelineSlider.removeAttribute("aria-valuetext");
    elements.timelinePlayhead.style.display = "none";
    elements.timelineValue.textContent = "0:00 / 0:00";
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
  const scale = tempoScale();
  const nowText = formatClock(doc.timeMap.beatToSeconds(beat) / scale);
  const totalText = formatClock(doc.timeMap.beatToSeconds(endBeat) / scale);
  const barText = `такт ${Math.min(songBarCount(), barIndexAtBeat(beat) + 1)} из ${songBarCount()}`;
  elements.timelineSlider.setAttribute("aria-valuetext", `${nowText} из ${totalText}, ${barText}`);
  // Custom playhead — left percentage is relative to parent width
  elements.timelinePlayhead.style.display = "";
  elements.timelinePlayhead.style.left = `${pct}%`;
  elements.timelineValue.textContent = `${nowText} / ${totalText} · ${barText}`;
  if (motion.enabled) {
    view?.position(beat, endBeat, nowText, totalText);
  } else {
    renderTimelineChunks();
    renderTimelineBars();
    renderTimelineSelection();
  }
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
  for (const chunk of (doc.arrangement?.practiceChunks || [])) {
    chunkBoundaries.add(chunk.startBeat);
  }
  const lastChunk = doc.arrangement?.practiceChunks?.at(-1);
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
  const chunks = doc.arrangement?.practiceChunks;
  if (!chunks?.length || endBeat <= 0) {
    elements.timelineChunks.innerHTML = "";
    return;
  }
  // Re-render when chunks change *or* progress changes for any chunk
  const progressFingerprint = chunks.map((c) => {
    const meta = chunkProgressMeta(practice.progress, c.id, c.name);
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
    const meta = chunkProgressMeta(practice.progress, chunk.id, chunkDisplayName(chunk));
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

function resetActiveAttempt(beat) {
  practice.beginAttempt();
  state.streak = 0;
  state.attempt.begin(visibleNotes(), selectedChunk(), beat, state.paused);
  updateStats();
}

function targetNotes() {
  return state.attempt.notes ?? visibleNotes();
}

function visibleNotes() {
  const chunk = selectedChunk();
  return doc.onsetsIn(chunk.startBeat, chunk.endBeat, elements.handModeSelect.value);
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
  return doc.notesIn(rangeStart, rangeEnd, elements.handModeSelect.value);
}

function exportMidi() {
  if (!doc.song || !doc.arrangement) {
    return;
  }
  const bytes = writeArrangementMidi(doc.song, doc.arrangement);
  downloadBlob(bytes, `${safeFileName(doc.song.title)}-beginner.mid`, "audio/midi");
}

async function openInNeothesia() {
  if (!["localhost","127.0.0.1","[::1]"].includes(location.hostname)) return exportMidi();
  if (!doc.song || !doc.arrangement) {
    return;
  }
  const fileName = `${safeFileName(doc.song.title)}-beginner.mid`;
  const bytes = writeArrangementMidi(doc.song, doc.arrangement);
  elements.openNeothesia.disabled = true;
  notify(`Открываю «${doc.song.title}» в Neothesia…`);
  try {
    const result = await openMidiInNeothesia(bytes, fileName);
    notify(result.opened
      ? "Открыто в Neothesia."
      : `MIDI сохранён для Neothesia: ${result.midiPath}`, { type: "success" });
  } catch (error) {
    notify(`Neothesia недоступна (${error.message}). Скачайте MIDI и откройте его вручную.`, { type: "error" });
  } finally {
    elements.openNeothesia.disabled = false;
  }
}

function exportJson() {
  if (!doc.song || !doc.arrangement) {
    return;
  }
  const payload = {
    version: 2,
    song: {
      title: doc.song.title,
      sourceType: doc.song.sourceType,
      format: doc.song.format,
      ticksPerBeat: doc.song.ticksPerBeat,
      durationBeats: doc.song.durationBeats,
      timeSignature: doc.song.timeSignature,
      tempoEvents: doc.song.tempoEvents,
      key: doc.harmony?.key,
      chords: doc.harmony?.chords,
    },
    arrangement: doc.arrangement,
    review: createPracticeReport(doc.song, doc.arrangement, practice.progress, doc.harmony).review,
  };
  downloadBlob(JSON.stringify(payload, null, 2), `${safeFileName(doc.song.title)}-arrangement.json`, "application/json");
}

function exportReport() {
  if (!doc.song || !doc.arrangement) {
    return;
  }
  const report = createPracticeReport(doc.song, doc.arrangement, practice.progress, doc.harmony);
  downloadBlob(JSON.stringify(report, null, 2), `${safeFileName(doc.song.title)}-practice-report.json`, "application/json");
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
  const { pxPerBeat } = renderer.geometry(state.pitchWindow);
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
  if (!doc.arrangement || event.button !== 0) return;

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
  if (!doc.arrangement || state.pointerStartTime === 0) return;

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
  if (!doc.arrangement || state.pointerStartTime === 0) return;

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
  if (!doc.arrangement) return;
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
    elements.inputStatus.textContent = `Нота ${pitchName(hit.pitch)}`;
  }
  updateEditor();
  draw();
}

function hitTestNote(x, y) {
  const nowBeat = currentBeat();
  updateTimelineUi();
  // The hit test uses the geometry the frame was drawn with, so a tap lands on
  // the note the user is looking at.
  const { height, pxPerPitch, pxPerBeat, visibleBeats, playheadOffset } = renderer.geometry(state.pitchWindow);
  const candidates = [...visibleRollNotes(nowBeat, visibleBeats)].reverse();
  const layout = motion.enabled ? lanes(state.pitchWindow, elements.canvas.clientWidth) : null;

  return candidates.find((note) => {
    const noteY = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height, playheadOffset);
    const noteHeight = noteVisualHeight(note, pxPerBeat);
    const lane = layout?.get(note.pitch);
    if (layout) {
      return lane && Math.abs(x - lane.x) <= lane.noteWidth / 2 && y >= noteY - noteHeight && y <= noteY;
    }
    const noteX = (note.pitch - state.pitchWindow.low) * pxPerPitch;
    return x >= noteX && x <= noteX + pxPerPitch && y >= noteY - noteHeight && y <= noteY;
  });
}

function barIndexFromRollY(y) {
  const nowBeat = currentBeat();
  const { height, pxPerBeat, playheadOffset } = renderer.geometry(state.pitchWindow);
  const beat = nowBeat + (playheadY(height, playheadOffset) - y) / pxPerBeat;
  return Math.max(0, Math.min(Math.max(0, songBarCount() - 1), barIndexAtBeat(beat)));
}

function editSelected(operation) {
  const noteId = state.selectedNoteId;
  if (!noteId || !doc.edit((base) => operation(base, noteId))) {
    return;
  }
  afterArrangementChanged();
  updateUi();
  draw();
}

function deleteSelected() {
  const noteId = state.selectedNoteId;
  if (!noteId || !doc.edit((base) => deleteArrangementNote(base, noteId))) {
    return;
  }
  state.selectedNoteId = null;
  afterArrangementChanged();
  updateUi();
  draw();
}

function undoEdit() {
  if (!doc.undo()) {
    return;
  }
  afterArrangementChanged();
  if (state.selectedNoteId && !findArrangementNote(doc.baseArrangement, state.selectedNoteId)) {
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
    return recommendTranspose(doc.baseHarmony?.key);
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
    elements.toggleSidebar.title = "Прогресс, настройки и файлы";
    elements.toggleSidebar.setAttribute("aria-label", "Открыть панель прогресса и настроек");
  } else {
    elements.toggleSidebar.title = "Закрыть панель";
    elements.toggleSidebar.setAttribute("aria-label", "Закрыть панель");
  }
  scheduleDraw();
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

/**
 * Compose the frame the renderer draws.  The scene is the only thing the
 * renderer sees of the application: the clock, the document's notes and the
 * selection, read once per frame (D1).
 *
 * @returns {import('./renderer.js').RenderScene}
 */
function renderScene() {
  const nowBeat = currentBeat();
  return {
    waiting: state.playing && elements.modeSelect.value === "wait",
    nowBeat,
    pitchWindow: state.pitchWindow,
    notes: (view) => visibleRollNotes(nowBeat, view.visibleBeats),
    barsInRange: (from, to) => doc.timeMap.barsInRange(from, to),
    barSelection: state.barSelection,
    selectedNoteId: state.selectedNoteId,
    judged: elements.modeSelect.value === "demo"
      ? null
      : { hit: practice.judgedNotes, missed: practice.evaluation.missedNoteIds },
    countIn: countInBeatsRemaining(),
    overlay: showRenderProfile ? profileOverlayText : null,
  };
}

/** Beats left in the count-in, or null when none is running. */
function countInBeatsRemaining() {
  if (!state.playing || !transport.isCountingIn(audioNow())) {
    return null;
  }
  return transport.countInRemainingBeats(clockSeconds);
}

function draw() {
  if (!doc.arrangement) {
    renderer.drawEmpty(EMPTY_ROLL_TEXT);
    return;
  }
  renderer.drawScene(renderScene());
  if (!elements.noteToolbar.hidden) {
    positionNoteToolbar();
  }
}

/** Dev readout for `?profile=1`: render percentiles and the sample budget. */
function profileOverlayText() {
  const render = renderer.summary();
  const cache = audio.cacheStats();

  // Also publish the numbers on the DOM, so a tool driving the page can read
  // the measurement instead of inferring it from the UI.
  if (render.frames % 30 === 0) {
    document.body.dataset.pianoDiagnostics = JSON.stringify(
      /** @type {any} */ (window).pianoDiagnostics(),
    );
  }
  return `p50 ${render.p50.toFixed(1)} · p95 ${render.p95.toFixed(1)} / ${render.budgetMs} ms`
    + ` · ${render.window} кадров · сэмплы ${(cache.bytes / (1024 * 1024)).toFixed(1)}/`
    + `${(cache.limitBytes / (1024 * 1024)).toFixed(0)} MiB`;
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
  const layout = lanes(window, 100, motion.enabled);
  state.expectedKeySignature = "";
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
    const lane = layout.get(pitch);
    key.style.left = `${lane.x - lane.keyWidth / 2}%`;
    key.style.width = `${lane.keyWidth}%`;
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

async function connectMidi() {
  if (!navigator.requestMIDIAccess) {
    elements.midiButton.textContent = "MIDI не поддерживается";
    setMidiStatus("MIDI не поддерживается", false, "Этот браузер не умеет работать с MIDI-клавиатурами. Подойдут Chrome или Edge.");
    notify("Этот браузер не умеет работать с MIDI-клавиатурами. Откройте приложение в Chrome или Edge.", { type: "error" });
    return;
  }
  try {
    const midi = await navigator.requestMIDIAccess();
    for (const input of midi.inputs.values()) {
      input.onmidimessage = handleMidiMessage;
    }
    const connected = midi.inputs.size > 0;
    const names = [...midi.inputs.values()].map((input) => input.name).filter(Boolean).join(", ");
    elements.midiButton.textContent = connected ? "Клавиатура подключена" : "Искать клавиатуру снова";
    setMidiStatus(
      connected ? "Клавиатура подключена" : "Клавиатура не найдена",
      connected,
      connected ? `Подключено: ${names || midi.inputs.size}` : "Подключите клавиатуру по USB и нажмите ещё раз",
    );
    if (!connected) {
      notify("MIDI-клавиатура не найдена. Подключите её по USB или Bluetooth и нажмите кнопку ещё раз.");
    }
  } catch (error) {
    elements.midiButton.textContent = "Подключить MIDI-клавиатуру";
    setMidiStatus("Нет доступа к MIDI", false, `Доступ к MIDI не получен: ${error.message}`);
    notify("Браузер не дал доступ к MIDI. Разрешите его в настройках сайта и попробуйте снова.", { type: "error" });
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
  view?.midi(connected, label);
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

/**
 * The Latin letter of the physical key, so A W S E D F… play the same notes
 * with a Russian layout (where they type Ф Ц Ы…).
 */
function physicalKeyName(event) {
  if (/^Key[A-Z]$/.test(event.code ?? "")) {
    return event.code.slice(3).toLowerCase();
  }
  if (event.code === "Semicolon") {
    return ";";
  }
  return String(event.key ?? "").toLowerCase();
}

/** Fields where letters are typed rather than played. */
function acceptsText(target) {
  if (!target || !(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT") {
    return true;
  }
  if (target.tagName !== "INPUT") {
    return false;
  }
  const type = /** @type {HTMLInputElement} */ (target).type;
  return !["checkbox", "radio", "range", "button", "submit", "reset", "file", "color"].includes(type);
}

/** Keys that edit a selected note instead of scrolling or playing. */
const NOTE_EDIT_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Delete", "Backspace", "Escape"]);

function handleComputerKeyDown(event) {
  // Already handled by a focused widget (the on-screen keys, the mode switch).
  if (event.defaultPrevented) {
    return;
  }
  if (document.querySelector("dialog[open]")) return;
  if ((event.key === " " || event.code === "Space") && event.target instanceof Element &&
    event.target.closest("button, a, [role=button], [contenteditable=true]")) return;
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "z" && !isTypingControl(event.target)) {
    if (doc.canUndo) {
      event.preventDefault();
      undoEdit();
    }
    return;
  }
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }
  if (!acceptsText(event.target) && handleShortcut(event)) {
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
  // A focused button (say ▶ after a mouse click) does not take letters, so
  // the computer keyboard keeps playing notes; only text fields do.
  if (acceptsText(event.target)) {
    return;
  }
  const keyName = physicalKeyName(event);
  const pitch = keyboardKeyToPitch(keyName);
  if (pitch === null) {
    return;
  }
  event.preventDefault();
  state.activeComputerKeys.add(keyName);
  triggerInputPitch(pitch, 84);
  elements.inputStatus.textContent = `Клавиатура компьютера: ${pitchName(pitch)}`;
}

function handleComputerKeyUp(event) {
  if (acceptsText(event.target)) {
    return;
  }
  const keyName = physicalKeyName(event);
  const pitch = keyboardKeyToPitch(keyName);
  if (pitch === null) {
    return;
  }
  state.activeComputerKeys.delete(keyName);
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
  elements.inputStatus.textContent = `Экранная клавиатура: ${pitchName(pitch)}`;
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
  if (layersDeferred) enablePerformanceSamples();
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
  const result = practice.noteOn(targetNotes(), {
    pitch,
    beat,
    mode: elements.modeSelect.value,
  });
  if (result.type === "hit") {
    state.streak += 1;
    flashKeyResult(pitch, "correct");
    advanceWaitMode();
  } else {
    state.streak = 0;
    flashKeyResult(pitch, "wrong");
    flashHud("bad");
  }
  updateStats();
  updateExpectedKeys(currentBeat());
}

function toggleLatencyCalibration() {
  if (state.latency.active) {
    state.latency = cancelLatencyCalibration(state.latency);
    elements.inputStatus.textContent = `Калибровка отменена · ${formatLatencyMs(state.latency.latencyMs)}`;
    updateLatencyUi();
    return;
  }
  state.latency = startLatencyCalibration(state.latency);
  elements.inputStatus.textContent = "Калибровка: нажмите ▶ и 8 раз нажмите любую клавишу точно на щелчок метронома.";
  updateLatencyUi();
}

function handleLatencyTap() {
  if (!state.latency.active) {
    return false;
  }
  if (!state.playing || transport.isCountingIn(clockSeconds)) {
    elements.inputStatus.textContent = "Калибровка: сначала нажмите ▶, затем нажимайте клавишу на каждый щелчок.";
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
    const pitch = Number(element.dataset.pitch);
    const result = state.keyResults.get(pitch);
    element.classList.toggle("active", state.activePitches.has(pitch) && !result);
    element.classList.toggle("correct", result === "correct");
    element.classList.toggle("wrong", result === "wrong");
  }
}

function updateStats() {
  const expected = targetNotes().length;
  const summary = practice.summarize(expected, Number(elements.tempoSlider.value));
  elements.hitCount.textContent = String(practice.stats.hits);
  elements.missCount.textContent = String(practice.stats.misses);
  elements.extraCount.textContent = String(practice.stats.extras);
  elements.accuracyValue.textContent = `${summary.accuracy} %`;
  renderHud(
    {
      hudAccuracy: elements.hudAccuracy,
      hudStreak: elements.hudStreak,
      hudHits: elements.hudHits,
      hudMisses: elements.hudMisses,
      hudExtras: elements.hudExtras,
    },
    { ...practice.stats, streak: state.streak },
  );
}

function updateModeHelp() {
  const mode = elements.modeSelect.value;
  const texts = {
    demo: "Просмотр без оценки.",
    practice: "Играйте вместе, ошибки считаются.",
    wait: "Песня ждёт правильные ноты.",
  };
  elements.modeHelp.textContent = texts[mode] || "";
  syncPracticeControls();
  updatePracticeOverlay();
  // Announce mode change to screen readers
  const modeLabels = { demo: "Режим Просмотр", practice: "Режим Практика", wait: "Режим Ожидание" };
  if (modeLabels[mode]) {
    announce(modeLabels[mode]);
  }
}

function handleFirstLoad() {
  if (state._firstLoadHandled || !doc.arrangement) {
    return;
  }
  state._firstLoadHandled = true;

  // Announce song loaded
  if (doc.song) {
    announce(`Открыта песня ${doc.song.title}: ${plural(doc.arrangement.practiceChunks.length, WORDS.fragment)}.`);
  }
}

function finishPractice() {
  state.attempt.pause();
  if (elements.modeSelect.value === "demo") {
    updateStats();
    const msg = shouldContinueLoop(state.currentRepeat, state.repeatCount)
      ? `${loopStatus(state.currentRepeat, state.repeatCount)} · Просмотр завершён.`
      : "Просмотр завершён. Переключитесь в Практику, когда будете готовы сыграть.";
    elements.practiceSummary.textContent = msg;
    announce("Просмотр завершён.");
    return shouldContinueLoop(state.currentRepeat, state.repeatCount);
  }
  const expected = targetNotes().length;
  const summary = practice.summarize(expected, Number(elements.tempoSlider.value));
  updateStats();
  const modeLabel = elements.modeSelect.value === "wait" ? "Ожидание" : loopStatus(state.currentRepeat, state.repeatCount);
  elements.practiceSummary.textContent = `${modeLabel} · ${summary.accuracy}% · ${summary.message}`;
  // Announce practice result (only final, not every repeat iteration)
  const playedTempo = Number(elements.tempoSlider.value);
  if (state.attempt.shortened) {
    if (expected > 0) recordHistory(summary, playedTempo, { partial: true });
    const result = buildAttemptResult(summary, { partial: true, tempoPercent: playedTempo });
    result.title = expected ? "Участок пройден" : "Здесь нет нот";
    result.countsText = "Верно " + summary.hits + " из " + expected + " · Лишние " + summary.extras;
    result.segment = true;
    result.start = state.attempt.start;
    elements.practiceSummary.textContent = result.countsText;
    if (shouldContinueLoop(state.currentRepeat, state.repeatCount)) return true;
    showAttemptResult(result);
    return false;
  }
  const result = buildAttemptResult(summary, { partial: false, tempoPercent: playedTempo });
  practice.recordResult({
    chunkId: progressRange(selectedChunk()),
    summary,
    tempoPercent: playedTempo,
    identity: progressIdentity(),
  });
  updateSaveWarning();
  recordHistory(summary, playedTempo);
  setTempoPercent(summary.nextTempoPercent);
  updateUi();
  updateRecentProgress();
  drafts.snapshot();
  if (!shouldContinueLoop(state.currentRepeat, state.repeatCount)) {
    announce(`Попытка завершена. Точность ${summary.accuracy} %. ${summary.message}`);
    showAttemptResult(result);
  }
  return shouldContinueLoop(state.currentRepeat, state.repeatCount);
}

function advanceWaitMode() {
  if (elements.modeSelect.value !== "wait") {
    return;
  }
  const notesAtBeat = expectedNotesAtBeat(visibleNotes(), state.waitBeat);
  if (!allExpectedAtBeatJudged(notesAtBeat, practice.judgedNotes)) {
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
    stopPlaybackLoops();
    clearExpectedKeys();
    updatePlaybackButtons();
    if (finishPractice()) {
      state.currentRepeat += 1;
      beginChunkAttempt();
      return;
    }
    updatePracticeOverlay();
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
  const barLength = doc.timeMap.barLengthAtBeat(Math.max(0, metronomeBeat));
  const accent = countingIn
    ? Math.abs((transport.startBeat - metronomeBeat) % barLength) < 1e-6
    : Math.abs(doc.timeMap.barAtBeat(Math.max(0, metronomeBeat)).beatInBar) < 1e-6;
  audio.playClick(accent);
}

function updateEditor() {
  const note = doc.arrangement && state.selectedNoteId ? findArrangementNote(doc.arrangement, state.selectedNoteId) : null;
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
  elements.undo.disabled = !doc.canUndo;
  elements.editorStatus.textContent = note
    ? `${note.hand === "left" ? "Левая" : "Правая"} рука · ${pitchName(note.pitch)} · ${barRangeText(note.startBeat)} · уверенность ${confidenceLabel(note.confidence)}`
    : "Нажмите на ноту — рядом появится панель правки.";
  elements.noteToolbar.hidden = !note || state.playing;
  if (note) {
    elements.noteToolbarLabel.textContent = `${pitchName(note.pitch)} · ${note.hand === "left" ? "левая" : "правая"}`;
    positionNoteToolbar();
  }
  updateReviewUi();
}

function updateProgressUi() {
  const chunks = doc.arrangement?.practiceChunks ?? [];
  const summary = summarizeProgress(practice.progress, chunks);
  const selected = selectedChunk();
  const selectedProgress = practice.progress.chunks[progressRange(selected)];
  elements.masteredCount.textContent = `${summary.mastered} из ${summary.total}`;
  elements.attemptCount.textContent = String(summary.attempts);
  elements.bestChunkValue.textContent = selectedProgress ? `${selectedProgress.bestAccuracy ?? 0} %` : "—";
  elements.lastTempoValue.textContent = selectedProgress ? `${selectedProgress.lastAttempt?.tempoPercent ?? 0} %` : "—";
  elements.resetProgress.disabled = !practice.progressKey || summary.attempts === 0;
  renderFragmentList(
    elements.fragmentList,
    chunks.map((chunk) => {
      const meta = chunkProgressMeta(practice.progress, chunk.id, chunk.name);
      const record = practice.progress.chunks?.[chunk.id];
      return {
        id: chunk.id,
        name: chunkDisplayName(chunk),
        state: meta.state,
        best: record?.attempts ? (record.bestAccuracy ?? 0) : null,
        current: chunk.id === selected.id,
      };
    }),
    (id) => {
      elements.chunkSelect.value = id;
      elements.chunkSelect.dispatchEvent(new Event("change"));
      updateProgressUi();
    },
  );
  syncPracticeControls();
}

function updateHarmonyUi() {
  const harmony = doc.harmony;
  if (!harmony) {
    elements.keyValue.textContent = "—";
    elements.chunkChordValue.textContent = "—";
    elements.chordStrip.textContent = "Аккорды появятся, когда вы откроете песню.";
    return;
  }
  const key = harmony.key;
  const chunk = selectedChunk();
  const isFull = chunk.id === "__full__";
  const chunkChords = isFull
    ? harmony.chords
    : harmony.chords.filter((chord) => chord.startBeat < chunk.endBeat && chord.startBeat + chord.durationBeats > chunk.startBeat);
  elements.keyValue.textContent = key ? `${key.tonic} ${key.mode === "minor" ? "минор" : key.mode === "major" ? "мажор" : key.mode}` : "—";
  elements.chunkChordValue.textContent = chunkChords.length > 0 ? formatChord(chunkChords[0]) : "—";
  elements.chordStrip.textContent = chunkChords.slice(0, 16).map(formatChord).join("  ·  ") || "Аккордов не найдено";
}

/**
 * The developer-facing "job JSON" status panel is gone from the UI; the
 * source recording of an imported song is still offered on the Song tab.
 */
function updateAudioJobUi() {
  updateAudioPreview();
}

function updateSaveWarning() {
  document.getElementById("saveWarning").hidden = !practice.unsaved && !hasPendingHistory(localStorage);
}
document.getElementById("retrySave").onclick = () => {
  practice.retrySave();
  retryHistory(localStorage);
  updateSaveWarning();
};
document.getElementById("backupNow").onclick = () => handleSaveProject("personal");

function resetProgress() {
  if (!practice.clearProgress()) {
    return;
  }
  updateSaveWarning();
  drafts.snapshot();
  updateUi();
}

const audio = new AudioEngine();
let layersDeferred = true;
function applyAudioPolicy() {
  audio.setSamplePolicy({defer: layersDeferred, economy: motion.economy});
}
function enablePerformanceSamples() {
  layersDeferred = false;
  applyAudioPolicy();
}
applyAudioPolicy();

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
    sources.push({ label: "Запись (выровненная громкость)", path: artifacts.normalizedAudio });
  }
  if (state.audioJob.source?.path) {
    sources.push({ label: "Оригинал", path: state.audioJob.source.path });
  }

  // Stems
  const stems = artifacts.stems;
  if (stems && typeof stems === "object") {
    for (const [name, path] of Object.entries(stems)) {
      if (path) {
        sources.push({ label: `Отдельно: ${STEM_NAMES[name] ?? name}`, path: String(path) });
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

// Auth UI handlers removed — auth button is removed

// -----------------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------------

window.addEventListener("resize", () => {
  renderer.invalidateLayout();
  draw();
});
window.addEventListener("orientationchange", () => renderer.invalidateLayout());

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
  loadExample,
  // Used by the production E2E to load a real import result from the server
  // without driving the dialog, so the job lifecycle and the app's handling of
  // its result are tested separately.
  loadAudioImportResult: (result) => loadAudioImportResultImpl(result),
};

// ===========================================================================
// UX pass (2026-12): practice-first interface
// ===========================================================================

const STEM_NAMES = { piano: "фортепиано", vocals: "вокал", drums: "ударные", bass: "бас", other: "остальное" };

/** "Фрагмент 2 · такты 9–16", from the bars the chunk covers. */
function chunkDisplayName(chunk) {
  const chunks = doc.arrangement?.practiceChunks ?? [];
  const index = chunks.findIndex((candidate) => candidate.id === chunk.id);
  if (index < 0) {
    return chunk.name;
  }
  const firstBar = barIndexAtBeat(chunk.startBeat);
  const lastBar = Math.max(firstBar, barIndexAtBeat(chunk.endBeat - 1e-6));
  return fragmentName(index, firstBar, lastBar);
}

function barRangeText(beat) {
  return `такт ${barIndexAtBeat(beat) + 1}`;
}

// --- practice bar: mode, hands, settings sheet ------------------------------

function setPracticeMode(mode) {
  if (!mode || elements.modeSelect.value === mode) {
    return;
  }
  elements.modeSelect.value = mode;
  elements.modeSelect.dispatchEvent(new Event("change"));
}

function setHandMode(mode) {
  if (elements.handModeSelect.value === mode) {
    return;
  }
  elements.handModeSelect.value = mode;
  elements.handModeSelect.dispatchEvent(new Event("change"));
}

function handleModeSegmentKeyDown(event) {
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
  if (!step) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const buttons = elements.modeButtons;
  const index = buttons.findIndex((button) => button.dataset.mode === elements.modeSelect.value);
  const next = buttons[(index + step + buttons.length) % buttons.length];
  setPracticeMode(next.dataset.mode);
  next.focus();
}

/** The hidden selects hold the state; the visible controls follow them. */
function syncPracticeControls() {
  const mode = elements.modeSelect.value;
  for (const button of elements.modeButtons) {
    const checked = button.dataset.mode === mode;
    button.setAttribute("aria-checked", String(checked));
    button.tabIndex = checked ? 0 : -1;
  }
  const hands = elements.handModeSelect.value;
  elements.handLeftChip.setAttribute("aria-pressed", String(hands !== "right"));
  elements.handRightChip.setAttribute("aria-pressed", String(hands !== "left"));
  view?.sync();
}

function togglePracticeSheet(force) {
  const open = force ?? !elements.practiceBar.classList.contains("sheetOpen");
  elements.practiceBar.classList.toggle("sheetOpen", open);
  elements.practiceSettingsButton.setAttribute("aria-expanded", String(open));
}

function openShortcuts() {
  if (!elements.shortcutsDialog.open) {
    elements.shortcutsDialog.showModal();
  }
}

// --- keyboard shortcuts ------------------------------------------------------

/** @returns {boolean} whether the key was a shortcut and is handled */
function handleShortcut(event) {
  if (event.defaultPrevented) {
    return false;
  }
  if (event.key === "?" || (event.code === "Slash" && event.shiftKey)) {
    event.preventDefault();
    openShortcuts();
    return true;
  }
  if (event.key === "Escape") {
    if (!elements.resultCard.hidden) {
      hideResultCard();
    } else if (state.selectedNoteId) {
      clearNoteSelection();
    } else if (state.playing || state.paused) {
      stopPlayback({ showPartial: true });
    } else if (elements.practiceBar.classList.contains("sheetOpen")) {
      togglePracticeSheet(false);
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  }
  const target = /** @type {HTMLElement|null} */ (event.target);
  const ownsArrows = Boolean(target && ["INPUT", "SELECT"].includes(target.tagName));
  if (state.selectedNoteId && !state.playing && !ownsArrows && NOTE_EDIT_KEYS.has(event.key)) {
    event.preventDefault();
    const step = event.shiftKey ? 12 : 1;
    switch (event.key) {
      case "ArrowUp":
        editSelected((arrangement, noteId) => transposeArrangementNote(arrangement, noteId, step));
        break;
      case "ArrowDown":
        editSelected((arrangement, noteId) => transposeArrangementNote(arrangement, noteId, -step));
        break;
      case "ArrowLeft":
        editSelected((arrangement, noteId) => (event.shiftKey
          ? resizeArrangementNote(arrangement, noteId, -0.25)
          : moveArrangementNote(arrangement, noteId, -0.25)));
        break;
      case "ArrowRight":
        editSelected((arrangement, noteId) => (event.shiftKey
          ? resizeArrangementNote(arrangement, noteId, 0.25)
          : moveArrangementNote(arrangement, noteId, 0.25)));
        break;
      default:
        deleteSelected();
    }
    return true;
  }
  // Physical keys, so the shortcuts also work with a Russian layout.
  switch (event.code) {
    case "BracketLeft":
      setTempoPercent(snapTempo(state.tempoPercent - 5));
      break;
    case "BracketRight":
      setTempoPercent(snapTempo(state.tempoPercent + 5));
      break;
    case "KeyR":
      toggleLoop();
      announce(loopEnabled() ? "Повтор фрагмента включён" : "Повтор фрагмента выключен");
      break;
    case "KeyM":
      elements.metronomeToggle.checked = !elements.metronomeToggle.checked;
      view?.sync();
      announce(elements.metronomeToggle.checked ? "Метроном включён" : "Метроном выключен");
      break;
    case "Digit1":
      setPracticeMode("demo");
      break;
    case "Digit2":
      setPracticeMode("practice");
      break;
    case "Digit3":
      setPracticeMode("wait");
      break;
    default:
      return false;
  }
  event.preventDefault();
  return true;
}

// --- what the player sees while playing --------------------------------------

function updatePracticeOverlay() {
  const mode = elements.modeSelect.value;
  const active = state.playing || state.paused;
  elements.practiceHud.hidden = !(active && mode !== "demo");
  elements.handLegend.hidden = !doc.arrangement;
  if (!(active && mode === "wait")) {
    elements.waitPrompt.hidden = true;
  }
  if (state.playing) {
    elements.noteToolbar.hidden = true;
  }
}

function clearExpectedKeys() {
  state.expectedKeySignature = "";
  for (const key of elements.keyboard.children) {
    key.classList.remove("expected", "expectedLeft", "waitTarget");
  }
  elements.waitPrompt.hidden = true;
}

/**
 * Light up the keys to press next in the hand's colour; in Ожидание also say
 * which notes the song is waiting for.  Runs on the transport tick, and only
 * touches the DOM when the set of keys changes.
 */
function fitWaitChord(force = false) {
  if (!motion.enabled || !doc.arrangement || elements.modeSelect.value !== "wait" || state.activePitches.size > 0) return;
  const chord = expectedNotesAtBeat(visibleNotes(), state.waitBeat);
  setPitchWindow(chordWindow(state.pitchWindow, chord, elements.keyboard.clientWidth, force));
}
elements.waitPrompt.addEventListener("click", () => fitWaitChord(true));

function updateExpectedKeys(beat) {
  const mode = elements.modeSelect.value;
  if (!state.playing || mode === "demo" || !doc.arrangement || transport.isCountingIn(clockSeconds)) {
    if (state.expectedKeySignature) {
      clearExpectedKeys();
    }
    return;
  }
  const chunk = selectedChunk();
  const judged = practice.judgedNotes;
  let pending;
  if (mode === "wait") {
    fitWaitChord();
    pending = expectedNotesAtBeat(visibleNotes(), state.waitBeat).filter((note) => !judged.has(note.id));
  } else {
    pending = doc.notesIn(Math.max(chunk.startBeat, beat - 0.15), Math.min(chunk.endBeat, beat + 0.5), elements.handModeSelect.value)
      .filter((note) => note.startBeat >= beat - 0.15 && !judged.has(note.id));
  }
  const signature = pending.map((note) => `${note.pitch}${note.hand === "left" ? "L" : "R"}`).sort().join(",");
  if (signature === state.expectedKeySignature) {
    return;
  }
  state.expectedKeySignature = signature;
  const left = new Set(pending.filter((note) => note.hand === "left").map((note) => note.pitch));
  const all = new Set(pending.map((note) => note.pitch));
  for (const key of elements.keyboard.children) {
    const pitch = Number(/** @type {HTMLElement} */ (key).dataset.pitch);
    key.classList.toggle("expected", all.has(pitch));
    key.classList.toggle("expectedLeft", left.has(pitch));
    key.classList.toggle("waitTarget", mode === "wait" && all.has(pitch));
  }
  if (mode === "wait" && pending.length > 0) {
    elements.waitPrompt.textContent = `Нажмите ${chordPrompt(pending.map((note) => note.pitch), pitchName)}`;
    elements.waitPrompt.hidden = false;
  } else {
    elements.waitPrompt.hidden = true;
  }
}

function flashKeyResult(pitch, result) {
  state.keyResults.set(pitch, result);
  updateKeyboard();
  setTimeout(() => {
    if (state.keyResults.get(pitch) === result) {
      state.keyResults.delete(pitch);
      updateKeyboard();
    }
  }, 260);
}

function flashHud(kind) {
  const className = kind === "bad" ? "flashBad" : "flashGood";
  elements.practiceHud.classList.add(className);
  setTimeout(() => elements.practiceHud.classList.remove(className), 260);
}

function rememberRecent(kind, idSource, payload, title = doc.song?.title ?? "Без названия") {
  const id = drafts.newId(recentId(kind, idSource));
  state.currentRecentId = id;
  drafts.snapshot();
  recent.remember({ id, kind, title, payload })
    .then(updateRecentProgress)
    .catch((error) => console.warn("Недавние: не удалось сохранить", error));
}

function updateRecentProgress() {
  if (!state.currentRecentId || !doc.arrangement) {
    return;
  }
  const summary = summarizeProgress(practice.progress, doc.arrangement.practiceChunks);
  recent.updateProgress(state.currentRecentId, { mastered: summary.mastered, total: summary.total }).catch(() => {});
}

async function openRecent(id) {
  try {
    const entry = (await recent.list()).find((candidate) => candidate.id === id);
    if (!entry) {
      notify("Этой песни больше нет в списке недавних.", { type: "error" });
      renderStartScreen();
      return;
    }
    if (!await drafts.allowChange()) return;
    const draft = await drafts.read(id);
    if (draft) {
      await drafts.restore(id, draft, seekToBeat, selectBarRange);
      await recent.remember(entry);
      updateModeHelp();
      updateUi();
      return;
    }
    switch (entry.kind) {
      case "example":
        loadExample(entry.payload?.exampleId);
        return;
      case "midi":
        loadMidiBuffer(entry.payload.slice(0), entry.title);
        if (doc.song) {
          doc.song.title = entry.title;
          updateUi();
        }
        rememberRecent("midi", entry.payload, entry.payload, entry.title);
        return;
      case "project":
      case "arrangement":
        await openJsonText(entry.payload);
        return;
      case "audio":
        loadAudioImportResultImpl(entry.payload);
        return;
      default:
        notify("Не получилось открыть эту запись.", { type: "error" });
    }
  } catch (error) {
    console.error(error);
    notify(`Не удалось открыть: ${error.message}`, { type: "error" });
  }
}

function renderStartScreen() {
  const examples = motion.enabled ? EXAMPLES : EXAMPLES.filter(example => example.id !== "clair");
  renderExamples(elements.exampleList, examples, async id => {
    if (await drafts.allowChange()) loadExample(id);
  });
  recent.list().then((entries) => {
    const [latest, ...rest] = entries;
    elements.continueCard.hidden = !latest;
    if (latest) {
      elements.continueTitle.textContent = latest.title;
      const progress = latest.progress?.total ? ` · освоено ${latest.progress.mastered ?? 0} из ${latest.progress.total}` : "";
      elements.continueMeta.textContent = `${relativeDay(latest.openedAt)}${progress}`;
      elements.continueButton.dataset.recent = latest.id;
    }
    renderRecent({ block: elements.recentBlock, list: elements.recentList }, rest, {
      onOpen: openRecent,
      onForget: async (forgetId) => {
        if ((await drafts.read(forgetId))?.dirty) {
          elements.confirmDialogOk.textContent = "Удалить черновик";
          elements.confirmDialogCancel.textContent = "Отмена";
          if (!await showConfirmDialog("Удалить правки?", "Эта пьеса содержит локальные изменения. Черновик будет удалён с устройства.")) return;
        }
        await drafts.forget(forgetId);
        await recent.forget(forgetId);
        renderStartScreen();
      },
    });
  }).catch(() => {
    elements.continueCard.hidden = true;
    elements.recentBlock.hidden = true;
  });
}

// --- note toolbar and guided review --------------------------------------------

function clearNoteSelection() {
  state.selectedNoteId = null;
  updateEditor();
  draw();
}

/** Keep the note toolbar next to the selected note, inside the roll. */
function positionNoteToolbar() {
  const note = doc.arrangement && state.selectedNoteId ? findArrangementNote(doc.arrangement, state.selectedNoteId) : null;
  if (!note) {
    return;
  }
  const { width, height, pxPerPitch, pxPerBeat, playheadOffset } = renderer.geometry(state.pitchWindow);
  const y = beatToRollY(note.startBeat, currentBeat(), pxPerBeat, height, playheadOffset);
  const top = y - noteVisualHeight(note, pxPerBeat);
  const lane = motion.enabled ? lanes(state.pitchWindow, width).get(note.pitch) : null;
  const x = lane?.x ?? (note.pitch - state.pitchWindow.low + .5) * pxPerPitch;
  const toolbar = elements.noteToolbar;
  const w = toolbar.offsetWidth || 360;
  const h = toolbar.offsetHeight || 44;
  const left = Math.max(8, Math.min(width - w - 8, x - w / 2));
  let toolbarTop = top - h - 10;
  if (toolbarTop < 8) {
    toolbarTop = y + 10;
  }
  toolbarTop = Math.max(8, Math.min(height - playheadOffset - h - 8, toolbarTop));
  toolbar.style.left = `${left}px`;
  toolbar.style.top = `${toolbarTop}px`;
}

function startReviewGuide() {
  if (!doc.arrangement || lowConfidenceNotes(doc.arrangement).length === 0) {
    notify("Сомнительных нот нет — всё распознано уверенно.", { type: "success" });
    return;
  }
  stopPlayback();
  state.reviewGuideActive = true;
  state.selectedNoteId = null;
  elements.reviewGuide.hidden = false;
  advanceReviewGuide();
}

function advanceReviewGuide() {
  if (!state.reviewGuideActive) {
    return;
  }
  const left = lowConfidenceNotes(doc.arrangement).length;
  if (left === 0) {
    endReviewGuide();
    notify("Проверка закончена — все сомнительные ноты просмотрены.", { type: "success" });
    return;
  }
  selectNextLowConfidence();
  const note = state.selectedNoteId ? findArrangementNote(doc.arrangement, state.selectedNoteId) : null;
  if (!note) {
    endReviewGuide();
    return;
  }
  // Bring the note into view, a beat above the hit line.
  state.beatAtStart = Math.max(selectedChunk().startBeat, note.startBeat - 1);
  state.waitBeat = state.beatAtStart;
  const confidence = Number.isFinite(note.confidence) ? ` Программа уверена на ${Math.round(note.confidence * 100)} %.` : "";
  elements.reviewGuideText.textContent =
    `Осталось проверить: ${left}. Нота ${pitchName(note.pitch)}, ${note.hand === "left" ? "левая" : "правая"} рука, ${barRangeText(note.startBeat)}.${confidence} Похоже на правду?`;
  updateEditor();
  draw();
  listenToSelectedNote();
}

/** Play the selected note with a beat of music around it. */
function listenToSelectedNote() {
  const note = doc.arrangement && state.selectedNoteId ? findArrangementNote(doc.arrangement, state.selectedNoteId) : null;
  if (!note) {
    return;
  }
  audio.resume().catch(() => {});
  const from = Math.max(0, note.startBeat - 1);
  const spb = secondsPerBeat(note.startBeat);
  for (const other of doc.notesIn(from, note.startBeat + 1, "both")) {
    if (other.startBeat < from) {
      continue;
    }
    const delay = (other.startBeat - from) * spb * 1000;
    setTimeout(() => {
      audio.playNote(other.pitch, Math.min(1.2, other.durationBeats * spb), other.id === note.id ? 110 : 60);
      if (other.id === note.id) {
        flashKey(other.pitch);
      }
    }, delay);
  }
}

function endReviewGuide() {
  state.reviewGuideActive = false;
  elements.reviewGuide.hidden = true;
}

// --- drag & drop, background import pill -----------------------------------------

function initDragAndDrop() {
  let depth = 0;
  const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes("Files");
  window.addEventListener("dragenter", (event) => {
    if (!hasFiles(event) || elements.audioImportDialog.open) {
      return;
    }
    depth += 1;
    elements.dropOverlay.hidden = false;
  });
  window.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) {
      elements.dropOverlay.hidden = true;
    }
  });
  window.addEventListener("dragover", (event) => {
    if (hasFiles(event)) {
      event.preventDefault();
    }
  });
  window.addEventListener("drop", (event) => {
    depth = 0;
    elements.dropOverlay.hidden = true;
    if (event.defaultPrevented || elements.audioImportDialog.open) {
      return;
    }
    const file = event.dataTransfer?.files?.[0];
    if (!file) {
      return;
    }
    event.preventDefault();
    openAnyFile(file);
  });
}

function updateImportPill(status) {
  if (!status) {
    elements.importPill.hidden = true;
    return;
  }
  const progress = Math.max(0, Math.min(100, Math.round(Number(status.progress) || 0)));
  elements.importPill.hidden = false;
  elements.importPillFill.style.width = `${progress}%`;
  elements.importPillText.textContent = `${status.text ?? "Распознаём ноты"} · ${progress} %`;
}

// --- start-up ---------------------------------------------------------------------

document.body.classList.toggle("noDocument", !doc.arrangement);
renderStartScreen();
renderHistoryUi();
// The roll follows its box, not only the window: opening the side panel or
// the settings sheet changes it too.
if (typeof ResizeObserver === "function") {
  new ResizeObserver(() => {
    renderer.invalidateLayout();
    if (state.playing) fitWaitChord();
    updateZoomUi();
    draw();
  }).observe(elements.rollArea);
}
syncPracticeControls();
updatePracticeOverlay();
setMidiStatus("Подключить клавиатуру", false, "Подключить MIDI-клавиатуру по USB или Bluetooth");

// The two layouts share the same document, audio clock and practice session.
view = installMotion({
  prefs: motion, elements, doc, state, audio, renderer, draw, currentBeat, seekToBeat, applyAudioPolicy,
  songEndBeat, togglePlayback, togglePause, stopPlayback, startPlayback, setPracticeMode, buildKeyboard,
  selectBarRange, resetBarSelection, setLoopEnabled, loopEnabled, selectedChunk,
  barIndexAtBeat, setTempoPercent, toggleSidebar, renderStartScreen,
  openAudioImportDialog, setAudioImportSource, openShortcuts, connectMidi,
  examples: EXAMPLES, updateTimelineUi, notify, importRunning: () => audioImport.isRunning(),
  preview() {
    if (doc.arrangement) return;
    loadExample("clair", false);
    if (!doc.arrangement) return;
    if (elements.rollArea.clientWidth > 810) setPitchWindow(createPitchWindow({ low: 36, high: 96 }));
    seekToBeat(48.18);
  },
});
view.start();
if (motion.enabled && drafts.last()) {
  const preview = doc.song;
  const resumeId = drafts.last();
  drafts.read(resumeId).then(async draft => {
    if (!draft || preview !== doc.song || state.playing || state.currentRecentId || document.querySelector("dialog[open]")) return;
    await drafts.restore(resumeId, draft, seekToBeat, selectBarRange);
    updateModeHelp();
    updateUi();
  }).catch(() => notify("Черновик не открылся. Выберите пьесу в библиотеке.", {type:"error"}));
}
