import { playingAids } from "../motion/playing-aids.js";
import { elements } from "./elements.js";
import { classicTimeline } from "../studio/timeline.js";
import { chunkProgressMeta } from "../progress-store.js";
import { createKeyboardControls } from "../keyboard-controls.js";
import { createAudioImportUI } from "../audio-import-ui.js";
import { createReviewPanel } from "../review-panel.js";
import { createTutorPanel } from "../tutor-panel.js";
import { createProjectPanel } from "../project-panel.js";
import { loadHistory, mergeHistory } from "../practice-history.js";
import { createLessonDrafts } from "../lesson-drafts.js";
import { createLessonResults } from "../lesson-results.js";
import { createMidiInput } from "../studio/midi-input.js";
import { pitchName } from "../piano-utils.js";

/** @param {import("./api.ts").Player} player */
export function createPanels(player) {
  const { state, motion, doc, practice, transport, notify } = player;

  const aids = playingAids({state,motion,elements,doc,setPitchWindow:player.setPitchWindow});
  const renderClassicTimeline=classicTimeline({
    state,doc,elements,practice,songEndBeat:player.songEndBeat,songBarCount:player.songBarCount,beatAtBarIndex:player.beatAtBarIndex,chunkProgressMeta,chunkDisplayName:player.chunkDisplayName,
  });
  const {buildKeyboard,printKeyLetters,renameNotes,handleKeyboardGroupKeyDown,toggleLatencyCalibration,resetLatency,handleLatencyTap,updateLatencyUi} =
    createKeyboardControls({
      state,elements,motion,triggerInputPitch:player.triggerInputPitch,setPitchWindow:player.setPitchWindow,handleVirtualKeyDown:player.handleVirtualKeyDown,handleVirtualKeySlide:player.handleVirtualKeySlide,handleVirtualKeyUp:player.handleVirtualKeyUp,
      updateKeyboard:player.updateKeyboard,currentBeat:player.currentBeat,secondsPerBeat:player.secondsPerBeat,isCountingIn:()=>transport.isCountingIn(player.clockTime()),
      releaseKey:pitch=>player.studio?.tools.release(pitch),
    });

  const audioImport = createAudioImportUI({
    state,
    elements,
    loadAudioImportResult: async (result) => {
      if (await drafts.allowChange()) player.loadAudioImportResultImpl(result);
      else notify("Импорт готов. Текущие правки сохранены на экране.", {
        action: { label: "Открыть", run: async () => { if (await drafts.allowChange()) player.loadAudioImportResultImpl(result); } },
      });
    },
    onBackground: player.updateImportPill,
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
    afterArrangementChanged:player.afterArrangementChanged,
    rebuildArrangement:player.rebuildArrangement,
    updateUi:player.updateUi,
    updateEditor:player.updateEditor,
    updateHarmonyUi:player.updateHarmonyUi,
    updateProgressUi:player.updateProgressUi,
    draw:player.draw,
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
    selectedChunk:player.selectedChunk,
    updateHarmonyUi:player.updateHarmonyUi,
    updateProgressUi:player.updateProgressUi,
    setTempoPercent:player.setTempoPercent,
    setLoopEnabled:player.setLoopEnabled,
    startPlayback:player.startPlayback,
    draw:player.draw,
    chunkDisplayName:player.chunkDisplayName,
    placeOf:(beat)=>`такт\u00a0${player.barIndexAtBeat(beat) + 1}`,
    selectBeats:(from,to)=>player.selectBarRange(player.barIndexAtBeat(from),player.barIndexAtBeat(Math.max(from,to-0.001))),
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
    claimDocumentOwnership:player.claimDocumentOwnership,
    stopPlayback:player.stopPlayback,
    resetBarSelection:player.resetBarSelection,
    adoptSong:player.adoptSong,
    finishLoadingArrangement:player.finishLoadingArrangement,
    downloadBlob:player.downloadBlob,
    notify,
    allowChange: () => drafts.allowChange(),
    onOpenFile: text => player.rememberRecent("project", text, text),
    saved: () => {
      practice.useDocument({song:doc.song, arrangement:doc.arrangement, identity:player.progressIdentity(), progress:practice.progress});
      drafts.saved();
    },
    allowDiary: async count => {
      elements.confirmDialogOk.textContent = "Добавить записи";
      elements.confirmDialogCancel.textContent = "Только пьеса";
      return Boolean(await player.showConfirmDialog("Объединить дневники?", "Записей в файле — " + count + ". Они могут относиться к другим песням. Пьеса откроется в любом случае."));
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
    doc, state, practice, controls: elements, currentBeat:player.currentBeat, panel: projectPanel, notify,
    registerFork:(id,project)=>player.recent.remember({id,kind:"project",title:project.song.title+" · другая вкладка",payload:JSON.stringify(project)}),
    registerPreview: () => player.rememberRecent("example", "clair", { exampleId: "clair" }),
  });

  const {
    finishPractice, partialAttemptSummary, showAttemptResult, hideResultCard,
    retryFromResult, playNextFragment, renderHistoryUi,
  } = createLessonResults({
    doc, state, elements, practice, motion, targetNotes:player.targetNotes, barIndexAtBeat:player.barIndexAtBeat, selectedChunk:player.selectedChunk,
    updatePracticeOverlay:player.updatePracticeOverlay, setTempoPercent:player.setTempoPercent, startPlayback:player.startPlayback, chunkDisplayName:player.chunkDisplayName, updateSaveWarning:player.updateSaveWarning,
    updateStats:player.updateStats, announce:player.announce, progressIdentity:player.progressIdentity, updateUi:player.updateUi, updateRecentProgress:player.updateRecentProgress, drafts, syncLibrary: () => player.studio?.library.schedule(),
    retryRecital:()=>player.studio?.workshop.retry(),
    inputs:()=>({midi:!!player.view?.midiConnected(),microphone:player.listening.on,touch:matchMedia("(hover: none)").matches,letters:motion.enabled}),
    onFinish:()=>{player.studio?.clock.stop();player.studio?.tools.recorder.finish();player.studio?.tools.backing.pause();player.studio?.duet.finish();},
    onResult:summary=>{
      player.studio?.drill.update();
      player.studio?.guide.result(summary);
      player.studio?.course.result(summary);
      player.studio?.duet.update();
      player.studio?.memory.result(summary);
      player.studio?.workshop.result(summary);
      player.studio?.tools.feedback.result(summary);
      player.studio?.day.outcome(summary);
      player.studio?.repair.outcome(summary);
      const course=player.studio?.course.report();
      const reason=player.studio?.day.retryReason(summary) || (course?.result===summary && course.reason);
      const take=summary.insight?.recital;
      if(!take&&player.studio?.repeatTransition(summary)){
        elements.resultTitle.textContent="Закрепим переход";
        elements.resultStars.hidden=true;
        elements.resultTip.hidden=true;
        return;
      }
      if(take) {
        elements.resultTitle.textContent=take.label;
        elements.resultTip.textContent=take.reason;
        elements.resultTip.hidden=false;
        elements.resultTempo.hidden=true;
        elements.resultStars.hidden=!take.qualified;
        if(take.qualified)player.studio?.tools.display.celebrate(summary);
        return;
      }
      elements.resultStars.hidden=false;
      if(reason || summary.extras) {
        if(reason && !summary.extras && !state.lastResult?.partial) {
          elements.resultTitle.textContent="Попробуем ещё раз";
          const stars=elements.resultStars;
          stars.lastElementChild?.classList.add("off");
          stars.setAttribute("aria-label",stars.querySelectorAll("span:not(.off)").length+" из 3 звёзд");
        }
        elements.resultTip.textContent=reason || "Сыграйте только подсвеченные ноты. При необходимости замедлите темп.";
        elements.resultTip.hidden=false;
      } else player.studio?.tools.display.celebrate(summary);
    },
    gradeLesson:(first,last,mode,hand)=>({
      ...(player.studio?.playingEdition()?{fixedEdition:true}:{}),
      ...player.studio?.repair.grade(player.targetNotes(),mode),...player.studio?.day.grade(),
      ...player.studio?.workshop.grade(player.targetNotes(),mode),...player.studio?.guide.grade(first,last,mode,hand),...player.studio?.duet.metadata(),...player.studio?.memory.metadata(),
    }),
    dayRecord:(summary,seconds,partial)=>player.studio?.day.record(summary,seconds,partial),
    onDismiss:()=>{player.studio?.dismissPhrase();player.studio?.repair.hide();player.studio?.day.hide();player.studio?.course.hide();player.studio?.drill.update();player.studio?.duet.update();player.studio?.memory.update();player.studio?.workshop.update();},
    onScore:(result,tempo,review)=>player.studio?.score(result,tempo,review),
  });
  const {connect:connectMidi,status:setMidiStatus}=createMidiInput({
    elements,state,refresh:player.updateKeyboard,play:(pitch,velocity)=>{
      if(!player.studio?.probe(pitch,velocity)) player.triggerInputPitch(pitch,velocity,false,true);
    },pitchName,notify,view:()=>player.view,
    onPorts:ports=>player.studio?.desk?.kit.ports(ports),
    onListen:()=>player.studio?.open("acoustic"),
    onLost:()=>player.studio?.desk?.lost(),onCommand:n=>player.studio?.desk?.command(n),
    onRelease:pitch=>{player.studio?.releaseProbe(pitch);player.studio?.tools?.release(pitch);},onPedal:down=>player.studio?.tools?.pedal(down),
  });

  return {
    drafts, openAudioImportDialog, audioImport, projectPanel,
    buildKeyboard, printKeyLetters, renameNotes, updateReviewUi, updateTutorUi, renderClassicTimeline,
    hideResultCard, partialAttemptSummary, updateLatencyUi, showAttemptResult,
    finishPractice, aids, selectNextLowConfidence, handleLatencyTap,
    closeAudioImportDialog, cancelAudioImport, generateAudioImport, setAudioImportSource,
    updateAudioImportForm, handleAudioImportFile, handleAudioDropOver, handleAudioDrop,
    retryFromResult, playNextFragment, acceptSelectedNote, handleKeyboardGroupKeyDown,
    connectMidi, toggleLatencyCalibration, resetLatency, selectNextLowChord, acceptSelectedChord,
    acceptAllNotes, acceptAllChords, muteSelectedChord, applySelectedChordEdit,
    selectTutorFocus, handleSaveProject, handleOpenProjectDialog, renderHistoryUi,
    setMidiStatus,
  };
}
