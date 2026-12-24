

/** The longest step of the audio clock that is bridged, in seconds. */
const STEP_LIMIT = 0.25;

/**
 * The audio clock moves in steps: one buffer of the output at a time.  That is
 * a few milliseconds on most devices and over a tenth of a second on some,
 * where the notes would move in jerks, a key pressed in time would be judged
 * late, and a step longer than the scheduling window would drop what is in it.
 * So the wall clock carries the time from one step to the next.
 *
 * @returns {(seconds: number, wall: number) => number} the audio time at `wall`,
 *   when the audio clock reads `seconds`; never earlier than it said before
 */
export function steadyClock() {
  let read = NaN;
  let lead = NaN; // how far the audio clock is ahead of the wall clock
  let last = -Infinity;
  return (seconds, wall) => {
    if (seconds !== read) {
      if (seconds < read) last = -Infinity; // a new context counts from zero
      read = seconds;
      const now = seconds - wall;
      // A step seen late says too little, never too much: follow the earliest
      // ones, and give way slowly after the sound has stuttered.  After a sleep
      // the old lead means nothing.
      const near = Math.abs(now - lead) <= STEP_LIMIT;
      lead = near && now < lead ? lead + (now - lead) * 0.1 : now;
    }
    const ahead = wall + lead - read;
    // A clock that stands still for longer has stopped, and the music with it.
    last = Math.max(last, ahead > 1e-6 ? read + Math.min(ahead, STEP_LIMIT) : read);
    return last;
  };
}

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
  let steady = steadyClock();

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
    if (source === "audio" && clockSource !== "audio") steady = steadyClock();
    const seconds = source === "audio" ? steady(audio.context.currentTime, wall) : wall;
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
