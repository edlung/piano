import { elements } from "./elements.js";
import { normalizeRepeatCount, loopStatus } from "../loop-practice.js";
import { waitOnset } from "../motion/geometry.js";
import { handModeLabel } from "../hand-mode.js";
import { clampBeat } from "../piano-utils.js";
import { cancelLatencyCalibration } from "../latency-calibration.js";
import { expectedNotesAtBeat, allExpectedAtBeatJudged, nextExpectedBeat, restBetween } from "../wait-mode.js";

/** @param {import("./api.ts").Player} player */
export function createPlayback(player) {
  const { doc, state, notify, transport, toasts, audio, renderer, practice } = player;

  async function startPlayback({passes=1,leadIn=undefined}={}) {
    if (!doc.arrangement || state.playing) {
      return;
    }
    if (elements.modeSelect.value !== "demo" && !player.visibleNotes().length) {
      notify("В этом фрагменте нет нот для выбранной руки. Выберите другую партию или фрагмент.");
      return;
    }
    if (state.paused) {
      resumePlayback();
      return;
    }
    if (passes === 1) player.studio?.drill.clear();
    player.drafts.started();
    state.currentRepeat = 1;
    state.repeatCount = normalizeRepeatCount(loopEnabled() ? "infinite" : passes);
    // From the screen to an ordinary piano the hands need a bar's time.
    const reach = player.listening.on && elements.modeSelect.value === "practice" ? true : undefined;
    state.passCountIn = leadIn ?? player.studio?.memory.leadIn() ?? player.studio?.duet.leadIn() ?? player.studio?.guide.leadIn() ?? reach;
    player.enablePerformanceSamples();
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
    player.studio?.resetLesson({keepDuet:true});
    if (state.playing || state.paused) state.repeatCount = normalizeRepeatCount(enabled ? "infinite" : 1);
    elements.loopSelect.setAttribute("aria-pressed", enabled ? "true" : "false");
    player.view?.sync();
  }

  function handleTempoInput() {
    setTempoPercent(Number(elements.tempoSlider.value));
  }

  function setTempoPercent(value) {
    const min = Number(elements.tempoSlider.min);
    const max = Number(elements.tempoSlider.max);
    state.tempoPercent = Math.min(max, Math.max(min, Number(value) || min));
    player.studio?.workshop.changed(state.tempoPercent);
    elements.tempoSlider.value = String(state.tempoPercent);
    elements.tempoValue.textContent = `${state.tempoPercent} %`;
    elements.tempoSlider.setAttribute("aria-valuetext", `${state.tempoPercent} %`);
    for (const preset of elements.tempoPresets) {
      preset.setAttribute("aria-pressed", String(Number(preset.dataset.tempo) === state.tempoPercent));
    }

    // The transport re-anchors on the beat it is at, so the musical position
    // survives a tempo change; events scheduled at the old rate are released.
    const now = player.audioNow();
    const before = transport.generation;
    if(state.playing || state.paused)
      state.attempt.tempo(doc.timeMap,player.currentBeat(),state.tempoPercent);
    const generation = transport.setTempoScale(player.tempoScale(), now);
    if (generation !== before) {
      player.releaseScheduledAudio();
      state.audioGeneration = generation;
      if (transport.playing) {
        state.beatAtStart = transport.currentBeat(now);
      }
    }

    player.view?.sync();
    player.updateTimelineUi();
    player.scheduleDraw();
  }

  /** Start the sound and let the music wait for it: the first note must be heard. */
  function openSound() {
    audio.resume().catch(() => {
      notify("Браузер не дал включить звук — нажмите ▶ ещё раз.");
    });
    player.holdForSound();
  }

  async function beginChunkAttempt() {
    toasts.clearForPlayback();
    player.stopAddingNote();
    const chunk = player.selectedChunk();
    const inside = state.beatAtStart >= chunk.startBeat && state.beatAtStart < chunk.endBeat;
    const cursor = state.currentRepeat === 1 && inside ? state.beatAtStart : chunk.startBeat;
    const startBeat = elements.modeSelect.value === "wait" ? waitOnset(player.visibleNotes(), cursor) : cursor;
    openSound();
    player.hideResultCard();
    player.togglePracticeSheet(false);
    // One bar of count-in, following the meter at the start beat: 4 beats in
    // 4/4, 3 in 6/8.
    const countInBeats = (state.passCountIn ?? elements.countInToggle.checked) ? doc.timeMap.barLengthAtBeat(startBeat) : 0;
    const now = player.audioNow();
    // Each attempt is measured on its own: the frames spent loading a document
    // say nothing about how the roll renders while it plays.
    renderer.resetProfile();
    player.syncTransport(now);
    const generation = transport.start({ beat: startBeat, now, countInBeats });
    practice.beginAttempt();
    state.streak = 0;
    player.studio?.clock.start("play",countInBeats>0);
    state.attempt.begin(player.visibleNotes(), chunk, startBeat, countInBeats > 0);
    state.attempt.tempo(doc.timeMap,startBeat,state.tempoPercent);
    player.studio?.tools.recorder.begin(player.targetNotes());
    player.studio?.tools.feedback.clear();
    player.studio?.tools.midi.begin();
    player.studio?.memory.start();
    player.studio?.duet.restart();
    Object.assign(state, {
      playing: true,
      attemptClock: now,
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
    player.updateStats();
    player.updatePracticeOverlay();
    updatePlaybackButtons();
    player.startPlaybackLoops();
  }

  function seekToBeat(beat, options = {}) {
    if (!doc.arrangement) {
      return;
    }
    player.studio?.resetLesson();
    // Suppress the chunkSelect change handler so it doesn't reset beatAtStart
    state._seekInProgress = true;
    try {
      if (options.selectFullSong && elements.chunkSelect.value !== "__full__") {
        elements.chunkSelect.value = "__full__";
      }
    } finally {
      state._seekInProgress = false;
    }

    if (state.playing || state.paused) player.partialAttemptSummary();
    const cursor = clampBeat(beat, player.songEndBeat());
    const nextBeat = elements.modeSelect.value === "wait" && (state.paused || state.playing)
      ? waitOnset(player.visibleNotes(), cursor) : cursor;
    state.beatAtStart = nextBeat;
    state.waitBeat = nextBeat;
    state.pausedBeat = state.paused ? nextBeat : 0;
    state.selectedNoteId = null;

    // Seeking cancels everything already scheduled and re-anchors the clock.
    state.audioGeneration = transport.seek(nextBeat, player.audioNow());
    player.releaseScheduledAudio();
    state.waitRest = null;
    if (state.playing || state.paused) {
      player.resetActiveAttempt(nextBeat);
      state.lastMetronomeBeat = null;
    }
    player.updateHarmonyUi();
    player.updateProgressUi();
    player.updateTimelineUi();
    player.updateEditor();
    player.scheduleDraw();
  }

  /**
   * Stop and rewind.  `showPartial` is for the user's own Stop: what was
   * played so far is shown as an unfinished attempt (not recorded as progress).
   */
  function stopPlayback({ showPartial = false, keepSelection = false } = {}) {
    player.studio?.clock.stop();
    player.studio?.guide.clear();
    player.studio?.duet.clear();
    player.studio?.memory.clear();
    const recital=player.studio?.workshop.blind();
    if(recital && showPartial && (state.playing || state.paused))player.studio.workshop.interrupted();
    player.studio?.workshop.clear();
    player.studio?.tools.feedback.clear();
    player.studio?.tools.recorder.finish(true);
    player.studio?.tools.backing.pause();
    const partial = showPartial && (state.playing || state.paused) ? player.partialAttemptSummary(recital) : null;
    player.stopPlaybackLoops();
    player.clearFlashTimers();
    state.activePitches.clear();
    state.activeComputerKeys.clear();
    state.audioGeneration = transport.stop();
    player.releaseScheduledAudio();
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
      player.updateLatencyUi();
    }
    if (!keepSelection) player.resetBarSelection();
    player.updateTimelineUi(0);
    updatePlaybackButtons();
    player.clearExpectedKeys();
    player.updateKeyboard();
    player.updatePracticeOverlay();
    player.draw();
    if (partial) {
      player.showAttemptResult(partial);
    }
  }

  function togglePause() {
    if (!state.playing || state.paused) {
      return;
    }
    // Wait mode holds its own beat; otherwise the audio clock decides where the
    // music actually was when the pause landed.
    const inWaitMode = elements.modeSelect.value === "wait";
    player.studio?.clock.stop();
    state.attempt.pause();
    player.studio?.day.pause();
    player.studio?.pauseEdition?.();
    player.studio?.workshop.pause();
    player.studio?.tools.recorder.pause();
    player.studio?.tools.backing.pause();
    player.drafts.bookmark();
    player.studio?.library.schedule();
    const paused = transport.pause(player.audioNow());
    player.releaseScheduledAudio();
    state.audioGeneration = paused.generation;
    state.paused = true;
    state.pausedBeat = inWaitMode ? state.waitBeat : paused.beat;
    state.beatAtStart = state.pausedBeat;
    state.waitRest = null;
    state.playing = false;
    player.stopPlaybackLoops();
    // Cancel any pending flash-key timers so the highlighted key
    // stays lit while the user inspects the paused position.
    player.clearFlashTimers();
    state.activeComputerKeys.clear();
    elements.practiceSummary.textContent = "⏸ Пауза. Нажмите ▶ или пробел, чтобы продолжить.";
    updatePlaybackButtons();
    player.updateKeyboard();
    player.draw();
  }

  function resumePlayback() {
    toasts.clearForPlayback();
    player.studio?.clock.start();
    player.studio?.tools.recorder.resume();
    if (!state.countingIn) state.attempt.resume();
    const startBeat = elements.modeSelect.value === "wait"
      ? waitOnset(player.visibleNotes(), state.pausedBeat) : state.pausedBeat;
    // Clear any highlights held over from the paused state
    player.clearFlashTimers();
    state.activePitches.clear();
    openSound();
    const now = player.audioNow();
    player.syncTransport(now);
    const remaining=state.countingIn ? Math.max(0,state.attempt.start-startBeat) : 0;
    const generation = transport.start({ beat: startBeat+remaining, now, countInBeats:remaining });
    Object.assign(state, {
      playing: true,
      attemptClock: now,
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
    player.startPlaybackLoops();
  }

  function updatePlaybackButtons() {
    player.studio?.drill.update();
    player.studio?.duet.update();
    elements.play.disabled = !doc.arrangement;
    const pausedOrStopped = !state.playing;
    const icon = elements.play.querySelector(".transportIcon");
    icon.className = `transportIcon ${pausedOrStopped ? "playIcon" : "pauseIcon"}`;
    elements.play.setAttribute("aria-label", pausedOrStopped ? "Воспроизвести" : "Пауза");
    player.view?.sync();
    elements.play.title = pausedOrStopped ? "Воспроизвести (пробел)" : "Пауза (пробел)";
  }

  function advanceWaitMode() {
    if (elements.modeSelect.value !== "wait") {
      return;
    }
    const notesAtBeat = expectedNotesAtBeat(player.visibleNotes(), state.waitBeat);
    if (!allExpectedAtBeatJudged(notesAtBeat, practice.judgedNotes)) {
      return;
    }
    const notes = player.visibleNotes();
    const chunk = player.selectedChunk();
    const nextBeat = nextExpectedBeat(notes, state.waitBeat);
    if (nextBeat === null || nextBeat >= chunk.endBeat) {
      state.waitBeat = chunk.endBeat;
      state.waitRest = null;
      state.playing = false;
      state.audioGeneration = transport.stop();
      player.stopPlaybackLoops();
      player.clearExpectedKeys();
      updatePlaybackButtons();
      if (player.finishPractice()) {
        state.currentRepeat += 1;
        beginChunkAttempt();
        return;
      }
      player.updatePracticeOverlay();
      player.draw();
      return;
    }

    // A real rest is played out at tempo; a short gap between onsets advances
    // the playhead at once, as before.
    // Free exploration in the starter course. Wait for the next key even
    // when the student plays faster than the score's demonstration tempo.
    const rest = typeof doc.song?.exerciseKind==="string" && doc.song.exerciseKind.startsWith("course-") ? null
      : restBetween(notes, state.waitBeat, { nextBeat });
    if (rest) {
      const now = player.audioNow();
      state.waitRest = rest;
      player.syncTransport(now);
      state.audioGeneration = transport.start({ beat: rest.fromBeat, now });
      state.lastMetronomeBeat = null;
      player.draw();
      return;
    }

    state.waitBeat = nextBeat;
    player.draw();
  }

  function playMetronome(beat) {
    const countingIn = transport.isCountingIn(player.clockTime());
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

  return {
    setTempoPercent, stopPlayback, playMetronome, beginChunkAttempt,
    updatePlaybackButtons, seekToBeat, togglePlayback, advanceWaitMode,
    toggleLoop, loopEnabled, setLoopEnabled, startPlayback,
    handleTempoInput, togglePause,
  };
}
