import { elements } from "./player/elements.js";
import { createStudio } from "./studio/panel.js";
import { pitchName } from "./piano-utils.js";
import { installMotion } from "./motion/studio.js";
import { EXAMPLES } from "./examples.js";
import { createPitchWindow } from "./pitch-window.js";
import { recentId } from "./recent-store.js";
import { createSession } from "./player/session.js";
import { createClock } from "./player/clock.js";
import { createScoreFiles } from "./player/scoreFiles.js";
import { createViewport } from "./player/viewport.js";
import { createPlayback } from "./player/playback.js";
import { createScheduler } from "./player/scheduler.js";
import { createEditing } from "./player/editing.js";
import { createGraphics } from "./player/graphics.js";
import { createKeys } from "./player/keys.js";
import { createSamples } from "./player/samples.js";
import { createLibrary } from "./player/library.js";
import { createPanels } from "./player/panels.js";
import { createDialogs } from "./player/dialogs.js";
import { createBindings } from "./player/bindings.js";
import { createListening } from "./player/listening.js";

// One player per page. Compose controllers before binding DOM events or opening a score.
const player = /** @type {import("./player/api.ts").Player} */ ({});
Object.assign(player, createSession(player));
Object.assign(player, createClock(player));
Object.assign(player, createScoreFiles(player));
Object.assign(player, createViewport(player));
Object.assign(player, createPlayback(player));
Object.assign(player, createScheduler(player));
Object.assign(player, createEditing(player));
Object.assign(player, createGraphics(player));
Object.assign(player, createKeys(player));
Object.assign(player, createSamples(player));
Object.assign(player, createLibrary(player));
Object.assign(player, createDialogs(player));
Object.assign(player, createPanels(player));
Object.assign(player, createListening(player));
createBindings(player);
const { renderer, audio, doc, transport, state, practice, recent, motion, notify } = player;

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
    inChunk: doc.arrangement ? player.visibleNotes().length : 0,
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
player.applyAudioPolicy();

player.schedulePreload();
player.installGestureResume();

// Auth UI handlers removed — auth button is removed

// -----------------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------------

window.addEventListener("resize", () => {
  renderer.invalidateLayout();
  player.draw();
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
  loadDemoSong:player.loadDemoSong,
  loadExample:player.loadExample,
  // Used by the production E2E to load a real import result from the server
  // without driving the dialog, so the job lifecycle and the app's handling of
  // its result are tested separately.
  loadAudioImportResult: (result) => player.loadAudioImportResultImpl(result),
  // A test that plays in time has to follow the clock of the music: beats since
  // the first one, negative in the count-in, nothing until the sound runs.
  beat: () => player.state.playing && !player.clockHeld()
    ? player.currentBeat() - player.transport.startBeat : -Infinity,
};

// --- start-up ---------------------------------------------------------------------

document.body.classList.toggle("noDocument", !doc.arrangement);
player.renderStartScreen();
player.renderHistoryUi();
player.updateLatencyUi();
// The roll follows its box, not only the window: opening the side panel or
// the settings sheet changes it too.
if (typeof ResizeObserver === "function") {
  new ResizeObserver(() => {
    renderer.invalidateLayout();
    if (state.playing) player.fitWaitChord();
    player.updateZoomUi();
    player.draw();
  }).observe(elements.rollArea);
}
player.syncPracticeControls();
player.updatePracticeOverlay();
player.setMidiStatus("Подключить клавиатуру", false, "Подключить MIDI-клавиатуру по USB или Bluetooth");

// The two layouts share the same document, audio clock and practice session.
player.studio = createStudio({
  doc,state,elements,drafts:player.drafts,practice,recent,motion,notify,confirm:player.showConfirmDialog,currentBeat:player.currentBeat,selectBarRange:player.selectBarRange,setHandMode:player.setHandMode,
  setTempoPercent:player.setTempoPercent,setLoopEnabled:player.setLoopEnabled,resetBarSelection:player.resetBarSelection,seekToBeat:player.seekToBeat,setPracticeMode:player.setPracticeMode,startPlayback:player.startPlayback,togglePause:player.togglePause,
  stopPlayback:player.stopPlayback,hideResultCard:player.hideResultCard,toggleSidebar:player.toggleSidebar,updateUi:player.updateUi,renderHistoryUi:player.renderHistoryUi,afterArrangementChanged:player.afterArrangementChanged,draw:player.draw,
  updateEditor:player.updateEditor,undoEdit:player.undoEdit,pitchName,openAudioImportDialog:player.openAudioImportDialog,downloadBlob:player.downloadBlob,audio,listening:player.listening,triggerInputPitch:player.triggerInputPitch,updateKeyboard:player.updateKeyboard,
  selectedChunk:player.selectedChunk,openRecent:player.openRecent,loopEnabled:player.loopEnabled,
  audioImport:player.audioImport,loadExample:player.loadExample,
  async study(bytes,title,exercise=null){
    if(!await player.drafts.allowChange()) return;
    player.studio.close();player.hideResultCard();
    const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
    player.loadMidiBuffer(buffer,title+".mid",exercise);
    player.rememberRecent("midi",buffer,buffer.slice(0),title,false,{shelve:false});
    if(exercise) player.setHandMode(exercise.side);
    player.setPracticeMode(exercise?.mode??"wait");
    player.setTempoPercent(exercise?100:80);
    const starter=exercise?.kind?.startsWith("course-");
    if(starter) player.setLoopEnabled(false);
    player.seekToBeat(0,{selectFullSong:starter});
    if(exercise) {
      if(starter) player.studio.course.begin(exercise);
      player.drafts.snapshot();
      player.startPlayback({leadIn:exercise.mode==="practice"});
    } else notify("Упражнение готово. Нажмите «Воспроизвести».");
    return true;
  },
  openResult:async result=>{if(await player.drafts.allowChange()){player.studio.close();player.loadAudioImportResultImpl(result);}},
});
player.view = installMotion({
  drafts:player.drafts,
  studio:player.studio,updateEditor:player.updateEditor,listenToSelectedNote:player.listenToSelectedNote,
  prefs: motion, elements, doc, state, audio, renderer, draw:player.draw, currentBeat:player.currentBeat, seekToBeat:player.seekToBeat, applyAudioPolicy:player.applyAudioPolicy,
  songEndBeat:player.songEndBeat, togglePlayback:player.togglePlayback, togglePause:player.togglePause, stopPlayback:player.stopPlayback, startPlayback:player.startPlayback, setPracticeMode:player.setPracticeMode, renameNotes:player.renameNotes, listening:()=>player.listening.on,
  selectBarRange:player.selectBarRange, resetBarSelection:player.resetBarSelection, setLoopEnabled:player.setLoopEnabled, loopEnabled:player.loopEnabled, selectedChunk:player.selectedChunk,
  barIndexAtBeat:player.barIndexAtBeat, beatAtBarIndex:player.beatAtBarIndex, fragments:player.fragments, setTempoPercent:player.setTempoPercent, toggleSidebar:player.toggleSidebar, renderStartScreen:player.renderStartScreen,
  openAudioImportDialog:player.openAudioImportDialog, setAudioImportSource:player.setAudioImportSource, openShortcuts:player.openShortcuts, connectMidi:player.connectMidi,
  examples: EXAMPLES, updateTimelineUi:player.updateTimelineUi, notify, importRunning: () => player.audioImport.isRunning(),
  preview() {
    if (doc.arrangement) return;
    player.loadExample("clair", false);
    if (!doc.arrangement) return;
    if (elements.rollArea.clientWidth > 810) player.setPitchWindow(createPitchWindow({ low: 36, high: 96 }));
    player.seekToBeat(48.18);
  },
});
player.view.start();
if (!motion.enabled || !player.drafts.last()) player.studio.library.flush();
if (motion.enabled && player.drafts.last()) {
  const preview = doc.song;
  const resumeId = player.drafts.last();
  player.drafts.read(resumeId).then(async draft => {
    if (preview !== doc.song || state.playing || state.currentRecentId || document.querySelector("dialog[open]")) return;
    if (draft) {await player.drafts.restore(resumeId, draft, player.seekToBeat, player.selectBarRange); player.studio.library.restore(resumeId);}
    else {
      // Reload may interrupt the first IndexedDB transaction. Unedited built-in
      // pieces can be recreated from the synchronous bookmark, including offline.
      const example = EXAMPLES.find(e => player.drafts.scopedId(recentId("example", e.id)) === resumeId);
      const pos = player.drafts.quickPosition(resumeId);
      if (!example || !pos || pos.dirty) return;
      player.loadExample(example.id, false);
      if (doc.song?.title !== example.title) return;
      player.setPracticeMode(pos.mode);
      player.setHandMode(pos.hand);
      player.drafts.restorePosition(resumeId,pos,player.seekToBeat,player.selectBarRange);
      player.studio.library.restore(resumeId);
      player.drafts.snapshot();
    }
    player.updateModeHelp();
    player.updateUi();
  }).catch(() => notify("Черновик не открылся. Выберите пьесу в библиотеке.", {type:"error"}))
    .finally(()=>player.studio.library.flush());
}
