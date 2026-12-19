

/** @param {import("./api.ts").Player} player */
export function createClock(player) {
  const { audio, transport, state, doc } = player;

  /**
   * How long a start waits for the sound, in seconds.  A phone or a Bluetooth
   * output wakes up in a fraction of a second; where the sound never comes the
   * music still has to start.
   */
  const SOUND_LIMIT = 1.5;

  // The audio clock owns time whenever it is running.  While the browser is
  // still starting it, a start holds the clock, so that no note passes unheard.
  // When the browser blocks audio outright practice still has to work, so the
  // wall clock stands in.  The transport is re-anchored on every switch, so the
  // playhead cannot jump between the time bases.
  let clockSource = null;
  let clockSeconds = 0;
  let heldUntil = 0;
  let soundRefused = false;

  function audioClockRunning() {
    const context = audio.context;
    return Boolean(context && context.state === "running");
  }

  /** Keep the music at its first beat until the sound runs, or for SOUND_LIMIT. */
  function holdForSound() {
    if (!audioClockRunning() && !soundRefused) {
      heldUntil = performance.now() / 1000 + SOUND_LIMIT;
    }
  }

  function readSource(wall) {
    if (audioClockRunning()) {
      heldUntil = 0;
      soundRefused = false;
      return "audio";
    }
    if (heldUntil && wall >= heldUntil) {
      // Waited in vain once: the next passes do not wait again.
      heldUntil = 0;
      soundRefused = true;
    }
    return heldUntil ? "held" : "wall";
  }

  function audioNow() {
    const wall = performance.now() / 1000;
    const source = readSource(wall);
    if (source === "held" && clockSource === "held") {
      return clockSeconds;
    }
    const seconds = source === "audio" ? audio.context.currentTime : wall;
    if (clockSource !== null && source !== clockSource) {
      transport.rebase(clockSeconds, seconds);
      releaseScheduledAudio();
    }
    clockSource = source;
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
    holdForSound, clockHeld: () => clockSource === "held", soundRuns: audioClockRunning,
  };
}
