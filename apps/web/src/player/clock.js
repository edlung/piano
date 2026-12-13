

/** @param {import("./api.ts").Player} player */
export function createClock(player) {
  const { audio, transport, state, doc } = player;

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
    // A duet sounds the partner's part. The player's targets remain visibleNotes().
    transport.setNotes(player.studio?.duet.notes() ?? player.visibleNotes());
  }

  function clearFlashTimers() {
    for (const timerId of state.flashTimers) {
      clearTimeout(timerId);
    }
    state.flashTimers.clear();
  }

  return {
    audioNow, releaseScheduledAudio, tempoScale, syncTransport,
    clearFlashTimers, clockTime: () => clockSeconds,
  };
}
