import { elements } from "./elements.js";
import { loopStatus } from "../loop-practice.js";
import { handModeLabel } from "../hand-mode.js";
import { sustainedDuration } from "../motion/playing-aids.js";

/** @param {import("./api.ts").Player} player */
export function createScheduler(player) {
  const { state, transport, audio, doc, practice } = player;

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
    player.updateTimelineUi();
    if (state.ticker !== null) {
      clearInterval(state.ticker);
      state.ticker = null;
    }
    cancelAnimationFrame(state.animation);
    state.animation = null;
  }

  function renderLoop() {
    player.draw();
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
    const now = player.audioNow();
    const recorder = player.studio?.tools.recorder;
    if (player.clockHeld()) {
      // The sound is still starting and the music stands at its first beat:
      // show the keys, but play and record nothing yet.
      recorder?.pause();
      player.updateExpectedKeys(currentBeat());
      return;
    }
    recorder?.resume();
    const chunk = player.selectedChunk();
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
      } else if (result.events.length) {
        player.studio?.duet.play(result.events);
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
        player.announce(`Пропущено ${result.skippedNotes} нот: приложение отстало от звука.`);
      }
    }

    const beat = currentBeat();

    // The timeline is a readout, not part of the frame: refreshing it writes to
    // the DOM, so it runs at ~10 Hz instead of once per rendered frame.
    if (mode !== "wait" && !player.studio?.memory.active() && !player.studio?.workshop.blind()) player.aids.follow(beat);
    player.studio?.tools.backing.sync(beat);
    if (now - lastTimelineUpdate >= TIMELINE_UPDATE_SEC) {
      lastTimelineUpdate = now;
      player.updateTimelineUi(beat);
    }

    if (state.countingIn && !transport.isCountingIn(player.clockTime())) {
      // The count-in bar is over — say so instead of leaving "Отсчёт..." up.
      state.countingIn = false;
      player.studio?.clock.start("play",false);
      state.attempt.resume();
      recorder?.align();
      const status = loopStatus(state.currentRepeat, state.repeatCount);
      elements.practiceSummary.textContent = `${status} · ${handModeLabel(elements.handModeSelect.value)} · Играем.`;
    }
    if (mode === "wait") {
      // Wait mode never calls transport.tick() (there is nothing to schedule
      // ahead while the playhead is simply held), so its clicks stay on the
      // older reactive path instead of the audio-clock lookahead above.
      player.playMetronome(beat);
    }
    if (mode === "practice") {
      player.studio?.memory.tick(beat);
      player.studio?.duet.tick(beat);
      markMisses(beat);
    }
    player.updateExpectedKeys(beat);
    if (beat >= chunk.endBeat && !player.listening.stillHearing(beat)) {
      state.playing = false;
      // Everything still queued belongs to this chunk (the scheduler never looks
      // past its end), so the queue is left to drain instead of being cut.
      transport.pause(now);
      const continueLoop = player.finishPractice();
      player.draw();
      if (continueLoop) {
        state.currentRepeat += 1;
        player.beginChunkAttempt();  // fire-and-forget async: ok, sets state.playing=true
      } else {
        stopPlaybackLoops();
        player.updatePlaybackButtons();
      }
    }
  }

  /** Hand one scheduled note to the audio engine and flash its key on time. */
  function scheduleNoteEvent(event, now) {
    audio.scheduleNoteAt(event.note.pitch, {
      startTime: event.time,
      durationSec: sustainedDuration(doc.song.pedalEvents,event.note,event.durationSec,doc.timeMap,player.tempoScale(),player.selectedChunk().endBeat),
      velocity: event.note.velocity,
      generation: event.generation,
    });
    player.flashKeyAt(event.note.pitch, (event.time - now) * 1000);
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
    if (!player.soundRuns()) {
      // Wall-clock time means nothing to a silent output: it would sound the
      // click in the middle of the music once its own clock gets that far.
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
    state.attempt.pause();
    player.studio?.pauseEdition?.();
    player.studio?.workshop.pause();
    player.studio?.tools.recorder.pause();
    player.studio?.tools.backing.pause();
    player.releaseScheduledAudio();
    state.playing = false;
    stopPlaybackLoops();
    player.clearFlashTimers();
    state.activeComputerKeys.clear();
    state.audioGeneration = result.generation;
    state.paused = true;
    state.pausedBeat = result.beat;
    state.beatAtStart = result.beat;
    state.waitRest = null;
    elements.practiceSummary.textContent = "⏸ Пауза: приложение отстало от звука. Нажмите ▶, чтобы продолжить.";
    player.announce("Воспроизведение приостановлено: приложение отстало от звука.");
    player.updatePlaybackButtons();
    player.updateKeyboard();
    player.draw();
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
    if (transport.isCountingIn(player.clockTime())) {
      return;
    }
    // On the same clock as the key presses: with a measured delay a press made
    // in time arrives later and must not find its note already missed.
    // Through a microphone a note is known a moment after it was struck.
    const { evaluation } = practice;
    evaluation.missAfterBeats = evaluation.toleranceBeats + player.listening.patience(beat);
    const missed = practice.missesAt(player.targetNotes(), player.judgedBeat(beat));
    if (missed.length > 0) {
      player.studio?.memory.missed(missed.length);
      state.streak = 0;
      player.flashHud("bad");
      player.updateStats();
    }
  }

  function currentBeat() {
    if (elements.modeSelect.value === "wait") {
      return waitModeBeat();
    }
    if (transport.playing) {
      return transport.currentBeat(player.audioNow());
    }
    return state.paused ? state.pausedBeat : state.beatAtStart;
  }

  /** In wait mode the playhead holds, except while a rest is playing out. */
  function waitModeBeat() {
    if (state.waitRest && transport.playing) {
      return Math.min(state.waitRest.toBeat, transport.currentBeat(player.audioNow()));
    }
    return state.waitBeat;
  }

  /**
   * Real seconds per quarter note at `beat`, following the tempo map and the
   * practice tempo.  Used for latency correction and note durations, never for
   * the playback clock itself.
   */
  function secondsPerBeat(beat = state.beatAtStart) {
    return doc.timeMap.secondsPerBeatAt(beat) / player.tempoScale();
  }

  return {
    currentBeat, startPlaybackLoops, stopPlaybackLoops, secondsPerBeat,
  };
}
