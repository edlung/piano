import { createBeginnerArrangement } from "./arranger.js";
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
import { assignFingering } from "./fingering.js";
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
  buildProjectSnapshot,
  deleteProject,
  listProjects,
  loadProject,
  restoreProjectState,
  saveProject,
} from "./project-store.js";

const LOW_NOTE = 21;
const HIGH_NOTE = 108;
const VISIBLE_BEATS = 16;
const NOTE_VISUAL_SCALE = 0.42;
const MAX_NOTE_VISUAL_BEATS = 0.72;
const PLAYHEAD_BOTTOM_OFFSET = 1;

const elements = {
  shell: document.querySelector(".shell"),
  toggleSidebar: document.querySelector("#toggleSidebarButton"),
  file: document.querySelector("#midiFile"),
  audioJobFile: document.querySelector("#audioJobFile"),
  audioFile: document.querySelector("#audioFile"),
  mockAudioJob: document.querySelector("#mockAudioJobButton"),
  arrangementFile: document.querySelector("#arrangementFile"),
  demoSong: document.querySelector("#demoSongButton"),
  songMeta: document.querySelector("#songMeta"),
  play: document.querySelector("#playButton"),
  pause: document.querySelector("#pauseButton"),
  stop: document.querySelector("#stopButton"),
  modeSelect: document.querySelector("#modeSelect"),
  tempoSlider: document.querySelector("#tempoSlider"),
  tempoValue: document.querySelector("#tempoValue"),
  levelSelect: document.querySelector("#levelSelect"),
  transposeSelect: document.querySelector("#transposeSelect"),
  leftStyleSelect: document.querySelector("#leftStyleSelect"),
  leftSourceSelect: document.querySelector("#leftSourceSelect"),
  chunkSelect: document.querySelector("#chunkSelect"),
  loopSelect: document.querySelector("#loopSelect"),
  handModeSelect: document.querySelector("#handModeSelect"),
  countInToggle: document.querySelector("#countInToggle"),
  metronomeToggle: document.querySelector("#metronomeToggle"),
  fingeringToggle: document.querySelector("#fingeringToggle"),
  midiButton: document.querySelector("#midiButton"),
  exportMidi: document.querySelector("#exportMidiButton"),
  exportJson: document.querySelector("#exportJsonButton"),
  exportReport: document.querySelector("#exportReportButton"),
  canvas: document.querySelector("#rollCanvas"),
  timelineBar: document.querySelector(".timelineBar"),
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
  audioFile: null,
  evaluation: createEvaluationSession(),
  latency: createLatencyProfile(),
  stats: { hits: 0, misses: 0, extras: 0 },
};

buildKeyboard();
drawEmpty();

elements.toggleSidebar.addEventListener("click", toggleSidebar);
elements.file.addEventListener("change", handleFile);
elements.audioJobFile.addEventListener("change", handleAudioJobFile);
elements.audioFile.addEventListener("change", handleAudioFile);
elements.mockAudioJob.addEventListener("click", loadMockAudioJob);
elements.arrangementFile.addEventListener("change", handleArrangementFile);
elements.demoSong.addEventListener("click", loadDemoSong);
elements.play.addEventListener("click", startPlayback);
elements.pause.addEventListener("click", togglePause);
elements.stop.addEventListener("click", stopPlayback);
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
elements.fingeringToggle.addEventListener("change", draw);
elements.midiButton.addEventListener("click", connectMidi);
elements.levelSelect.addEventListener("change", rebuildArrangement);
elements.transposeSelect.addEventListener("change", rebuildArrangement);
elements.leftStyleSelect.addEventListener("change", rebuildArrangement);
elements.leftSourceSelect.addEventListener("change", rebuildArrangement);
elements.exportMidi.addEventListener("click", exportMidi);
elements.exportJson.addEventListener("click", exportJson);
elements.exportReport.addEventListener("click", exportReport);
elements.timelineSlider.addEventListener("input", handleTimelineSeek);
elements.timelineBar.addEventListener("pointerdown", handleTimelinePointer);
elements.canvas.addEventListener("click", selectNoteAtPointer);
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

async function handleAudioFile(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }
  state.audioFile = file;
  const plan = createAudioPipelineCommand(file.name);
  elements.audioCommandPanel.hidden = false;
  elements.audioCommandStatus.textContent = `Audio selected: ${file.name}. Пробую local audio API...`;
  elements.audioCommandText.textContent = plan.command;
  await runSelectedAudioFile();
}

async function runSelectedAudioFile() {
  if (!state.audioFile) {
    return;
  }
  const plan = createAudioPipelineCommand(state.audioFile.name, {
    realTranscription: elements.realAudioUpload.checked && !elements.mockAudioUpload.checked,
    mockTranscription: elements.mockAudioUpload.checked,
  });
  elements.audioCommandPanel.hidden = false;
  elements.audioCommandText.textContent = plan.command;
  elements.runAudioUpload.disabled = true;
  elements.audioJobStatus.textContent = "Audio upload: запускаю local worker...";
  elements.audioCommandStatus.textContent = `Uploading ${state.audioFile.name} to local audio API.`;
  try {
    const response = await uploadAudioJob(state.audioFile, {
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
    state.song = parsed.song;
    state.baseHarmony = parsed.harmony;
    state.harmony = parsed.harmony;
    state.audioJob = null;
    state.arrangement = assignFingering(parsed.arrangement);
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
  const baseArrangement = createBeginnerArrangement(state.song, {
    level: elements.levelSelect.value,
    leftHandStyle: elements.leftStyleSelect.value,
    leftHandSource: elements.leftSourceSelect.value,
    chords: state.harmony?.chords ?? [],
  });
  state.arrangement = assignFingering(transposeArrangement(baseArrangement, transposeSemitones));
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

function updateUi() {
  const { song, arrangement } = state;
  elements.songMeta.textContent = `${song.title} · ${Math.round(song.durationBeats)} beats · ${song.tracks.length} tracks`;
  elements.play.disabled = false;
  elements.pause.disabled = !state.playing;
  elements.stop.disabled = false;
  elements.chunkSelect.disabled = false;
  elements.exportMidi.disabled = false;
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
  for (const chunk of arrangement.practiceChunks) {
    const option = document.createElement("option");
    option.value = chunk.id;
    option.textContent = chunkLabel(chunk, state.progress);
    elements.chunkSelect.append(option);
  }
  if (currentChunkId && (currentChunkId === "__full__" || arrangement.practiceChunks.some((chunk) => chunk.id === currentChunkId))) {
    elements.chunkSelect.value = currentChunkId;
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
  elements.pause.disabled = true;
  elements.stop.disabled = true;
  elements.chunkSelect.disabled = true;
  elements.exportMidi.disabled = true;
  elements.exportJson.disabled = true;
  elements.exportReport.disabled = true;
  elements.saveProject.disabled = true;
  elements.timelineSlider.disabled = true;
  elements.timelineSlider.value = "0";
  elements.timelineSlider.max = "0";
  elements.timelineValue.textContent = "0 / 0 beat";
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
  state.repeatCount = normalizeRepeatCount(elements.loopSelect.value);
  await beginChunkAttempt();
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
  const startBeat = elements.chunkSelect.value === "__full__" ? clampBeat(state.beatAtStart) : chunk.startBeat;
  await audio.resume();
  state.playing = true;
  state.paused = false;
  state.pausedBeat = 0;
  state.scheduledNotes.clear();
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

function handleTimelineSeek() {
  seekToBeat(Number(elements.timelineSlider.value), { selectFullSong: true });
}

function handleTimelinePointer(event) {
  if (!state.arrangement || event.button !== 0) {
    return;
  }
  const rect = elements.timelineSlider.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right) {
    return;
  }
  const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
  seekToBeat(songEndBeat() * ratio, { selectFullSong: true });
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
  const nextBeat = clampBeat(beat);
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
  cancelAnimationFrame(state.animation);
  state.activePitches.clear();
  state.activeComputerKeys.clear();
  state.scheduledNotes.clear();
  state.judgedNotes.clear();
  state.evaluation = createEvaluationSession();
  state.lastMetronomeBeat = null;
  state.currentRepeat = 1;
  state.repeatCount = 1;
  if (state.latency.active) {
    state.latency = cancelLatencyCalibration(state.latency);
    updateLatencyUi();
  }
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
  state.paused = false;
  state.pausedBeat = 0;
  const status = loopStatus(state.currentRepeat, state.repeatCount);
  const hands = handModeLabel(elements.handModeSelect.value);
  elements.practiceSummary.textContent = `${status} · ${hands} · Играем.`;
  updatePlaybackButtons();
  scheduleLoop();
}

function updatePlaybackButtons() {
  elements.pause.disabled = !state.playing;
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
  for (const note of visibleNotes()) {
    if (state.scheduledNotes.has(note.id)) {
      continue;
    }
    if (note.startBeat <= beat) {
      state.scheduledNotes.add(note.id);
      audio.playNote(note.pitch, note.durationBeats * secondsPerBeat(), note.velocity);
      flashKey(note.pitch);
    }
  }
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
  if (elements.chunkSelect.value === "__full__") {
    const dur = state.arrangement?.practiceChunks?.length
      ? state.arrangement.practiceChunks[state.arrangement.practiceChunks.length - 1].endBeat
      : state.song?.durationBeats ?? 16;
    return { id: "__full__", startBeat: 0, endBeat: dur };
  }
  const chunks = state.arrangement?.practiceChunks ?? [{ startBeat: 0, endBeat: 16 }];
  return chunks.find((chunk) => chunk.id === elements.chunkSelect.value) ?? chunks[0];
}

function songEndBeat() {
  return Math.max(0, state.song?.durationBeats ?? state.arrangement?.summary?.durationBeats ?? 0);
}

function clampBeat(beat) {
  const endBeat = songEndBeat();
  if (!Number.isFinite(beat)) {
    return 0;
  }
  return Math.max(0, Math.min(endBeat, beat));
}

function updateTimelineUi() {
  if (!state.arrangement) {
    elements.timelineSlider.disabled = true;
    elements.timelineSlider.max = "0";
    elements.timelineSlider.value = "0";
    elements.timelineValue.textContent = "0 / 0 beat";
    return;
  }
  const endBeat = songEndBeat();
  const beat = clampBeat(currentBeat());
  elements.timelineSlider.disabled = false;
  elements.timelineSlider.max = String(Math.max(0, endBeat));
  elements.timelineSlider.step = String(timelineStep(endBeat));
  elements.timelineSlider.value = String(beat);
  elements.timelineValue.textContent = `${formatBeat(beat)} / ${formatBeat(endBeat)} beat`;
}

function timelineStep(endBeat = songEndBeat()) {
  if (endBeat <= 64) {
    return 0.125;
  }
  return Math.max(0.01, endBeat / 1600);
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

function notesInBeatRange(notes, rangeStart, rangeEnd) {
  const result = [];
  for (const note of notes) {
    if (note.startBeat > rangeEnd) {
      break;
    }
    if (note.startBeat + note.durationBeats >= rangeStart && note.startBeat <= rangeEnd) {
      result.push(note);
    }
  }
  return result;
}

function exportMidi() {
  if (!state.song || !state.arrangement) {
    return;
  }
  const bytes = writeArrangementMidi(state.song, state.arrangement);
  downloadBlob(bytes, `${safeFileName(state.song.title)}-beginner.mid`, "audio/midi");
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

function safeFileName(value) {
  return value.replace(/[^a-z0-9а-яё_-]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "song";
}

function selectedTransposeSemitones() {
  if (elements.transposeSelect.value === "auto") {
    return recommendTranspose(state.baseHarmony?.key);
  }
  return Number(elements.transposeSelect.value);
}

function formatSemitones(value) {
  return value > 0 ? `+${value}` : String(value);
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
  ctx.fillStyle = "#15181b";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#a9b1ba";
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
  const pxPerPitch = width / (HIGH_NOTE - LOW_NOTE + 1);
  const pxPerBeat = height / VISIBLE_BEATS;

  ctx.fillStyle = "#15181b";
  ctx.fillRect(0, 0, width, height);
  drawGrid(width, height, pxPerPitch, pxPerBeat, nowBeat);
  drawCountIn(width, height);

  for (const note of visibleRollNotes(nowBeat)) {
    const y = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height);
    const noteHeight = noteVisualHeight(note, pxPerBeat);
    if (y + noteHeight < -40 || y > height + 80) {
      continue;
    }
    const x = (note.pitch - LOW_NOTE) * pxPerPitch;
    ctx.fillStyle = note.hand === "left" ? "#f2b84b" : "#58c7f3";
    ctx.fillRect(x + 1, y - noteHeight, Math.max(4, pxPerPitch - 2), noteHeight);
    drawConfidenceMarker(note, x, y, noteHeight, pxPerPitch);
    drawFingering(note, x, y, noteHeight, pxPerPitch);
    if (note.id === state.selectedNoteId) {
      ctx.strokeStyle = "#eef1f3";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y - noteHeight, Math.max(4, pxPerPitch - 2), noteHeight);
    }
  }

  ctx.strokeStyle = "#70d47b";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, playheadY(height));
  ctx.lineTo(width, playheadY(height));
  ctx.stroke();
}

function drawGrid(width, height, pxPerPitch, pxPerBeat, nowBeat) {
  ctx.strokeStyle = "#242a30";
  ctx.lineWidth = 1;
  for (let pitch = LOW_NOTE; pitch <= HIGH_NOTE; pitch += 1) {
    const x = (pitch - LOW_NOTE) * pxPerPitch;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }

  ctx.strokeStyle = "#343c44";
  const firstBeat = Math.floor(nowBeat);
  for (let beat = firstBeat; beat < firstBeat + VISIBLE_BEATS + 2; beat += 1) {
    const y = beatToRollY(beat, nowBeat, pxPerBeat, height);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function playheadY(height) {
  return height - PLAYHEAD_BOTTOM_OFFSET;
}

function beatToRollY(beat, nowBeat, pxPerBeat, height) {
  return playheadY(height) - (beat - nowBeat) * pxPerBeat;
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

function noteVisualHeight(note, pxPerBeat) {
  const beats = Math.min(note.durationBeats * NOTE_VISUAL_SCALE, MAX_NOTE_VISUAL_BEATS);
  return Math.max(8, beats * pxPerBeat);
}

function buildKeyboard() {
  const whitePitches = [];
  const isBlack = (pitch) => [1, 3, 6, 8, 10].includes(pitch % 12);
  for (let pitch = LOW_NOTE; pitch <= HIGH_NOTE; pitch += 1) {
    if (!isBlack(pitch)) {
      whitePitches.push(pitch);
    }
  }

  for (let pitch = LOW_NOTE; pitch <= HIGH_NOTE; pitch += 1) {
    const key = document.createElement("div");
    key.dataset.pitch = String(pitch);
    const black = isBlack(pitch);
    key.className = `key playable ${black ? "black" : "white"}`;
    const whiteIndex = whitePitches.findIndex((candidate) => candidate >= pitch) - (black ? 0.35 : 0);
    const whiteWidth = 100 / whitePitches.length;
    key.style.left = `${whiteIndex * whiteWidth}%`;
    key.style.width = `${black ? whiteWidth * 0.6 : whiteWidth}%`;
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
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || isFormControl(event.target)) {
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

function isFormControl(target) {
  return ["INPUT", "SELECT", "BUTTON", "TEXTAREA"].includes(target?.tagName);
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
    ? `${note.hand === "left" ? "Левая" : "Правая"} · ${pitchName(note.pitch)} · finger ${note.finger ?? "-"} · beat ${formatBeat(note.startBeat)} · ${formatBeat(note.durationBeats)} beats · conf ${confidenceLabel(note.confidence)}`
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
  elements.loopSelect.value = String(exercise.recommendedLoops || 1);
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

function reviewedNote(note) {
  return { ...note, confidence: 1, source: "manual" };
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

function patchChordAtPosition(harmony, chord, patch) {
  if (!harmony) {
    return harmony;
  }
  return {
    ...harmony,
    chords: (harmony.chords ?? []).map((candidate) => sameChordPosition(candidate, chord)
      ? { ...candidate, ...patch }
      : candidate),
  };
}

function sameChordPosition(a, b) {
  return a.startBeat === b.startBeat && a.durationBeats === b.durationBeats;
}

function drawConfidenceMarker(note, x, y, noteHeight, pxPerPitch) {
  if (typeof note.confidence !== "number" || note.confidence >= 0.6) {
    return;
  }
  ctx.strokeStyle = note.confidence < 0.45 ? "#ff6b6b" : "#f2b84b";
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y - noteHeight, Math.max(4, pxPerPitch - 2), noteHeight);
  ctx.fillStyle = note.confidence < 0.45 ? "#ff6b6b" : "#f2b84b";
  ctx.fillRect(x + 1, y - noteHeight, Math.max(4, pxPerPitch - 2), 3);
}

function drawFingering(note, x, y, noteHeight, pxPerPitch) {
  if (!elements.fingeringToggle.checked || !note.finger) {
    return;
  }
  ctx.fillStyle = "#111315";
  ctx.font = "12px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(String(note.finger), x + pxPerPitch / 2, y - Math.max(4, noteHeight / 2) + 4);
  ctx.textAlign = "start";
}

function pitchName(pitch) {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  return `${names[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
}

function formatBeat(beat) {
  return beat % 1 === 0 ? String(beat) : beat.toFixed(2);
}

class AudioEngine {
  constructor() {
    this.context = null;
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

  playNote(pitch, durationSec, velocity = 72) {
    this.resume();
    if (!this.context) return;
    const now = this.context.currentTime;
    const frequency = 440 * 2 ** ((pitch - 69) / 12);
    const noteLength = Math.max(0.12, durationSec);
    const releaseLength = Math.min(1.8, Math.max(0.55, noteLength * 0.9));
    const totalLength = noteLength + releaseLength;
    const velocityGain = Math.min(0.34, Math.max(0.08, velocity / 380));
    const output = this.context.createGain();
    const toneFilter = this.context.createBiquadFilter();

    toneFilter.type = "lowpass";
    toneFilter.frequency.setValueAtTime(Math.max(1600, 5200 - pitch * 28), now);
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

function makeAudioUrl(path) {
  // Convert absolute filesystem path to a relative URL the static server serves.
  // storage/generated/... -> /storage/generated/...
  const normalized = String(path).replace(/\\/g, "/");
  const storageIdx = normalized.indexOf("storage/");
  if (storageIdx >= 0) {
    return "/" + normalized.slice(storageIdx);
  }
  // Fallback: use basename only
  const parts = normalized.split("/");
  return "/storage/generated/" + parts[parts.length - 1];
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
