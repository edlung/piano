import { elements } from "./elements.js";
import { startImportRecovery } from "../audio-import.js";
import { snapTempo, toggleHand } from "../ux-format.js";
import { initTabs } from "../app-ui.js";
import { waitOnset } from "../motion/geometry.js";
import { panPitchWindow } from "../pitch-window.js";
import { transposeArrangementNote, moveArrangementNote, resizeArrangementNote, switchArrangementNoteHand } from "../editor.js";
import { retryHistory } from "../practice-history.js";

/** @param {import("./api.ts").Player} player */
export function createBindings(player) {
  const { state, doc, renderer, EMPTY_ROLL_TEXT, notify, transport, practice } = player;

  // Every way the import dialog closes (Escape, backdrop, native cancel, the
  // close/cancel buttons, script) ends in this event: the import controller
  // abandons the running import there, so no late result can apply later.
  elements.audioImportDialog?.addEventListener("close", () => player.audioImport.handleDialogClosed());
  // Recovery policy: imports left behind by a page that is gone (closed tab,
  // crash, lost response) and explicit pending cancellations are cancelled —
  // at load and periodically while the app is open; unstarted reservations
  // never run.  Imports owned by a live page are left alone.
  startImportRecovery();

  // ---------------------------------------------------------------------------
  // Accessibility: Canvas keyboard shortcuts
  // ---------------------------------------------------------------------------

  elements.canvas.addEventListener("keydown", (event) => {
    // Only handle when canvas is focused (not bubbling from children)
    if (event.target !== elements.canvas) return;
    // With a note selected the arrows edit it (handled on window).
    if (state.selectedNoteId && !state.playing && player.NOTE_EDIT_KEYS.has(event.key)) return;

    if (event.key === " " || event.code === "Space") {
      event.preventDefault();
      event.stopPropagation(); // prevent window handler from double-firing
      if (doc.arrangement) {
        player.togglePlayback();
      }
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      // Seek relative to where the playhead is now, not to where the attempt
      // started: during playback those are different beats.
      player.seekToBeat(player.currentBeat() - 1, { selectFullSong: true });
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      player.seekToBeat(player.currentBeat() + 1, { selectFullSong: true });
    }
  });

  player.buildKeyboard();
  player.updateZoomUi();
  renderer.drawEmpty(EMPTY_ROLL_TEXT);
  player.initKeyboardToggle();
  elements.countInToggle.checked = false;
  elements.metronomeToggle.checked = false;
  // P9: initialize mode help text
  player.updateModeHelp();

  elements.toggleSidebar.addEventListener("click", player.toggleSidebar);
  // P13: Sidebar skip-link — expand sidebar when target is hidden
  elements.file.addEventListener("change", player.handleFile);
  elements.startMidiFile.addEventListener("change", player.handleFile);
  elements.audioImportButton.addEventListener("click", player.openAudioImportDialog);
  elements.startImportButton.addEventListener("click", player.openAudioImportDialog);
  elements.importPill.addEventListener("click", player.openAudioImportDialog);
  elements.audioImportMinimize.addEventListener("click", () => player.audioImport.minimizeAudioImport());
  elements.audioImportClose.addEventListener("click", () => {
    // The cross keeps a running import going in the background; Cancel stops it.
    if (player.audioImport.isRunning()) {
      player.audioImport.minimizeAudioImport();
    } else {
      player.closeAudioImportDialog();
    }
  });
  elements.audioImportCancel.addEventListener("click", player.cancelAudioImport);
  elements.audioImportGenerate.addEventListener("click", player.generateAudioImport);
  elements.audioImportYoutubeTab.addEventListener("click", () => player.setAudioImportSource("youtube"));
  elements.audioImportFileTab.addEventListener("click", () => player.setAudioImportSource("file"));
  elements.youtubeUrlInput.addEventListener("input", player.updateAudioImportForm);
  elements.youtubeUrlInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !elements.audioImportGenerate.disabled) {
      event.preventDefault();
      player.generateAudioImport();
    }
  });
  elements.audioUploadInput.addEventListener("change", player.handleAudioImportFile);
  elements.audioDropzone.addEventListener("dragover", player.handleAudioDropOver);
  elements.audioDropzone.addEventListener("drop", player.handleAudioDrop);
  elements.arrangementFile.addEventListener("change", player.handleArrangementFile);
  elements.play.addEventListener("click", player.togglePlayback);
  elements.stop.addEventListener("click", () => player.stopPlayback({ showPartial: true }));
  elements.loopSelect.addEventListener("click", player.toggleLoop);
  elements.tempoSlider.addEventListener("input", player.handleTempoInput);
  elements.tempoDown.addEventListener("click", () => player.setTempoPercent(snapTempo(state.tempoPercent - 5)));
  elements.tempoUp.addEventListener("click", () => player.setTempoPercent(snapTempo(state.tempoPercent + 5)));
  for (const preset of elements.tempoPresets) {
    preset.addEventListener("click", () => player.setTempoPercent(Number(preset.dataset.tempo)));
  }
  for (const button of elements.modeButtons) {
    button.addEventListener("click", () => player.setPracticeMode(button.dataset.mode));
  }
  elements.modeButtons[0]?.parentElement?.addEventListener("keydown", player.handleModeSegmentKeyDown);
  elements.handLeftChip.addEventListener("click", () => player.setHandMode(toggleHand(/** @type {any} */ (elements.handModeSelect.value), "left")));
  elements.handRightChip.addEventListener("click", () => player.setHandMode(toggleHand(/** @type {any} */ (elements.handModeSelect.value), "right")));
  elements.practiceSettingsButton.addEventListener("click", () => player.togglePracticeSheet());
  document.addEventListener("pointerdown", (event) => {
    if (elements.practiceBar.classList.contains("sheetOpen") && !elements.practiceBar.contains(/** @type {Node} */ (event.target))) {
      player.togglePracticeSheet(false);
    }
  });
  elements.shortcutsButton.addEventListener("click", player.openShortcuts);
  elements.shortcutsClose.addEventListener("click", () => elements.shortcutsDialog.close());
  elements.continueButton.addEventListener("click", () => {
    const id = elements.continueButton.dataset.recent;
    if (id) {
      player.openRecent(id);
    }
  });
  elements.resultClose.addEventListener("click", player.hideResultCard);
  elements.resultRetryButton.addEventListener("click", () => player.retryFromResult());
  elements.resultSlowerButton.addEventListener("click", () => player.retryFromResult({ slower: true }));
  elements.resultNextButton.addEventListener("click", player.playNextFragment);
  elements.resultTempoUndo.addEventListener("click", () => {
    const change = state.lastResult?.tempoChange;
    if (change) {
      player.setTempoPercent(change.from);
      elements.resultTempo.hidden = true;
    }
  });
  elements.resultWeakButton.addEventListener("click", () => {
    const spot = state.lastResult?.weakSpots?.[0];
    player.hideResultCard();
    if (spot) {
      player.selectBarRange(spot.firstBar, spot.lastBar);
      player.setLoopEnabled(true);
      notify(`Выбраны ${elements.chunkSelect.selectedOptions[0]?.textContent?.toLowerCase() ?? "такты"} — нажмите ▶, они будут повторяться.`);
    }
  });
  elements.noteToolbarClose.addEventListener("click", player.clearNoteSelection);
  elements.startReview.addEventListener("click", player.startReviewGuide);
  elements.reviewGuideListen.addEventListener("click", player.listenToSelectedNote);
  elements.reviewGuideKeep.addEventListener("click", () => {
    player.acceptSelectedNote();
    player.advanceReviewGuide();
  });
  elements.reviewGuideDelete.addEventListener("click", () => {
    player.deleteSelected();
    player.advanceReviewGuide();
  });
  elements.reviewGuideSkip.addEventListener("click", player.advanceReviewGuide);
  elements.reviewGuideDone.addEventListener("click", player.endReviewGuide);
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
  player.initDragAndDrop();
  initTabs(elements.panelTabs);
  elements.chunkSelect.addEventListener("change", () => {
    if (state._seekInProgress) {
      return;  // beatAtStart is set by seekToBeat
    }
    if (state.playing || state.paused) player.partialAttemptSummary();
    player.studio?.resetLesson();
    player.hideResultCard();
    const start = player.selectedChunk().startBeat;
    state.beatAtStart = elements.modeSelect.value === "wait" ? waitOnset(player.visibleNotes(), start) : start;
    state.waitBeat = state.beatAtStart;
    if (state.paused) state.pausedBeat = state.beatAtStart;
    if (state.paused || state.playing) player.resetActiveAttempt(state.beatAtStart);
    else state.attempt.clear();
    player.updateTimelineUi();
    if (transport.playing || transport.paused) {
      transport.setNotes(player.visibleNotes());
      transport.seek(state.beatAtStart, player.audioNow());
      player.releaseScheduledAudio();
    }
    player.updateHarmonyUi();
    player.updateProgressUi();
    player.draw();
  });
  elements.handModeSelect.addEventListener("change", () => {
    // Close the old interval while it still belongs to its daily block.
    if (state.playing || state.paused) player.partialAttemptSummary();
    player.studio?.resetLesson();
    if (state.playing || state.paused) player.resetActiveAttempt(player.currentBeat());
    else state.attempt.clear();
    // Hands are part of the progress identity, and of what the transport plays.
    player.refreshProgressKey();
    if (transport.playing || transport.paused) {
      transport.setNotes(player.visibleNotes());
      player.releaseScheduledAudio({ pendingOnly: true });
    }
    player.updateProgressUi();
    if ((state.playing || state.paused) && elements.modeSelect.value === "wait") {
      if (state.playing && !player.visibleNotes().length) player.togglePause();
      player.seekToBeat(state.waitBeat);
    }
    player.updateStats();
    player.syncPracticeControls();
    player.draw();
  });
  elements.zoomIn.addEventListener("click", () => player.zoomPitch(0.6));
  elements.zoomOut.addEventListener("click", () => player.zoomPitch(1 / 0.6));
  elements.zoomFit.addEventListener("click", player.fitPitchWindowToSong);
  elements.keyboard.addEventListener("keydown", player.handleKeyboardGroupKeyDown);
  elements.keyboard.addEventListener("wheel", (event) => {
    if (!event.deltaY) {
      return;
    }
    // Wheel over the keys pans the shared pitch window; with Shift, by octaves.
    event.preventDefault();
    player.setPitchWindow(panPitchWindow(state.pitchWindow, Math.sign(event.deltaY) * (event.shiftKey ? 12 : 2)));
  }, { passive: false });
  elements.midiButton.addEventListener("click", player.connectMidi);
  elements.midiStatusButton.addEventListener("click", player.connectMidi);

  // D8: a new service worker waits until the user accepts it, so an update
  // cannot replace the app in the middle of a practice attempt.
  let waitingWorker = null;

  window.addEventListener("piano:update-ready", (event) => {
    waitingWorker = /** @type {any} */ (event).detail?.worker ?? null;
    if (!waitingWorker) {
      return;
    }
    elements.updateBanner.hidden = false;
    player.announce("Доступна новая версия приложения.");
  });

  elements.updateApply.addEventListener("click", async () => {
    if (!waitingWorker) {
      elements.updateBanner.hidden = true;
      return;
    }
    if (!await player.drafts.allowChange()) return;
    // Stop first: the switch reloads the page, and playback should not be cut
    // off mid-note by a reload the user just asked for.
    player.stopPlayback();
    elements.updateBannerText.textContent = "Обновляем...";
    /** @type {any} */ (window).__pianoUpdateAccepted = true;
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  });

  elements.updateDismiss.addEventListener("click", () => {
    elements.updateBanner.hidden = true;
    player.announce("Обновление отложено.");
  });
  elements.transposeSelect.addEventListener("change", player.rebuildArrangement);
  elements.exportMidi.addEventListener("click", player.exportMidi);
  elements.exportJson.addEventListener("click", player.exportJson);
  elements.exportReport.addEventListener("click", player.exportReport);
  elements.timelineTrack.addEventListener("pointerdown", player.handleTimelinePointerDown);
  window.addEventListener("pointermove", player.handleTimelinePointerMove);
  window.addEventListener("pointerup", player.handleRangePointerUp);
  elements.canvas.addEventListener("click", player.selectNoteAtPointer);
  elements.canvas.addEventListener("pointerdown", player.handleRollPointerDown);
  elements.canvas.addEventListener("pointermove", player.handleRollPointerMove);
  elements.canvas.addEventListener("pointerup", player.handleRollPointerUp);
  elements.canvas.addEventListener("wheel", player.handleRollWheel, { passive: false });
  elements.pitchDown.addEventListener("click", () => player.editSelected((arrangement, noteId) => transposeArrangementNote(arrangement, noteId, -1)));
  elements.pitchUp.addEventListener("click", () => player.editSelected((arrangement, noteId) => transposeArrangementNote(arrangement, noteId, 1)));
  elements.timeBack.addEventListener("click", () => player.editSelected((arrangement, noteId) => moveArrangementNote(arrangement, noteId, -0.25)));
  elements.timeForward.addEventListener("click", () => player.editSelected((arrangement, noteId) => moveArrangementNote(arrangement, noteId, 0.25)));
  elements.shorter.addEventListener("click", () => player.editSelected((arrangement, noteId) => resizeArrangementNote(arrangement, noteId, -0.25)));
  elements.longer.addEventListener("click", () => player.editSelected((arrangement, noteId) => resizeArrangementNote(arrangement, noteId, 0.25)));
  elements.deleteNote.addEventListener("click", player.deleteSelected);
  elements.switchHand.addEventListener("click", () => player.editSelected(switchArrangementNoteHand));
  elements.addNote.addEventListener("click", () => {
    // On a phone the panel lies over the roll that has to be pressed.
    if (matchMedia("(max-width: 900px)").matches && !elements.shell.classList.contains("sidebarCollapsed")) player.toggleSidebar();
    player.startAddingNote();
  });
  elements.undo.addEventListener("click", player.undoEdit);
  elements.resetProgress.addEventListener("click", player.resetProgress);
  elements.latencyButton.addEventListener("click", player.toggleLatencyCalibration);
  elements.latencyReset.addEventListener("click", player.resetLatency);
  elements.nextLowConfidence.addEventListener("click", player.selectNextLowConfidence);
  elements.nextLowChord.addEventListener("click", player.selectNextLowChord);
  elements.acceptNote.addEventListener("click", player.acceptSelectedNote);
  elements.acceptChord.addEventListener("click", player.acceptSelectedChord);
  elements.acceptAllNotes.addEventListener("click", player.acceptAllNotes);
  elements.acceptAllChords.addEventListener("click", player.acceptAllChords);
  elements.muteChord.addEventListener("click", player.muteSelectedChord);
  elements.applyChord.addEventListener("click", player.applySelectedChordEdit);
  elements.focusChunk.addEventListener("click", player.selectTutorFocus);
  elements.saveProject.addEventListener("click", () => player.handleSaveProject());
  document.getElementById("personalCopy").onclick = () => player.handleSaveProject("personal");
  document.getElementById("shareCopy").onclick = () => player.handleSaveProject("share");
  elements.loadProject.addEventListener("click", player.handleOpenProjectDialog);
  elements.modeSelect.addEventListener("change", () => {
    player.studio?.resetLesson();
    player.clearExpectedKeys();
    if (state.playing || state.paused) {
      // A duet may have used the partner's notes before the mode switch.
      transport.setNotes(player.visibleNotes());
      player.seekToBeat(state.paused ? state.pausedBeat : player.currentBeat());
    } else state.attempt.clear();
    // The evaluation mode is part of the progress identity.
    player.refreshProgressKey();
    player.updateProgressUi();
    player.updateModeHelp();
    player.draw();
  });
  // Auth events removed
  window.addEventListener("keydown", player.handleComputerKeyDown);
  window.addEventListener("keyup", player.handleComputerKeyUp);
  document.getElementById("retrySave").onclick = () => {
    practice.retrySave();
    retryHistory(localStorage);
    player.updateSaveWarning();
  };
  document.getElementById("backupNow").onclick = () => player.handleSaveProject("personal");
  elements.waitPrompt.addEventListener("click", () => player.fitWaitChord(true));
}
