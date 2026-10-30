// Audio transport (D3).
//
// The audio clock owns time.  rAF only displays what this transport already
// decided, so a late frame can shift what is drawn but never what is heard.
//
// Notes are scheduled ahead of the clock inside a lookahead window, each event
// carrying the generation token it was scheduled under.  Pause, stop, seek, a
// tempo change, a new time map and a new note list all bump that token, which
// is what lets the audio engine drop pending events and release sounding
// voices instead of playing stale music.
//
// A gap longer than the lookahead window (background tab, blocked main thread)
// must not turn into a burst of accumulated notes: the transport either
// reanchors on the real clock position and drops the backlog, or — for a long
// stall — auto-pauses at the beat the music had actually reached.
//
// Everything here is pure with respect to time: the caller passes `now` from
// AudioContext.currentTime, so the whole module is unit-testable.

const EPSILON = 1e-9;

/** How far ahead of the clock note events are scheduled. */
export const DEFAULT_LOOKAHEAD_SEC = 0.12;

/**
 * A gap longer than this pauses playback instead of reanchoring.  The
 * scheduler runs on a 25 ms timer, so a visible tab never reaches it; a hidden
 * tab, whose timers are throttled to about one tick per second, does — and
 * pausing is better there than playing music full of holes.
 */
export const DEFAULT_AUTO_PAUSE_SEC = 1;

/** Target release for voices cut off by pause/stop/seek (D3: ≤50 ms). */
export const DEFAULT_RELEASE_SEC = 0.05;

/**
 * @param {object} [options]
 * @param {object} [options.timeMap]      time map from musical-time.js
 * @param {number} [options.lookaheadSec]
 * @param {number} [options.autoPauseSec]
 * @param {number} [options.tempoScale]   1 = written tempo, 0.7 = 70 %
 * @returns {object} transport
 */
export function createTransport({
  timeMap,
  lookaheadSec = DEFAULT_LOOKAHEAD_SEC,
  autoPauseSec = DEFAULT_AUTO_PAUSE_SEC,
  tempoScale = 1,
} = {}) {
  let map = timeMap;
  let scale = usableScale(tempoScale);
  let notes = [];

  let generation = 1;
  let playing = false;
  let paused = false;

  // Anchor: the beat the clock was pinned to, and the audio time it was
  // pinned at.  Every beat ↔ time conversion goes through this pair.
  let anchorBeat = 0;
  let anchorSeconds = 0;
  let anchorTime = 0;

  let startBeat = 0;      // beat playback resumes at, after any count-in
  let pausedBeat = 0;
  let cursorBeat = 0;     // onset cursor: nothing before this is scheduled again
  let cursorIndex = 0;
  let lastTickTime = 0;

  function setAnchor(beat, now) {
    anchorBeat = beat;
    anchorSeconds = map.beatToSeconds(beat);
    anchorTime = now;
  }

  function beatAtTime(now) {
    if (!Number.isFinite(now)) {
      return anchorBeat;
    }
    return map.secondsToBeat(anchorSeconds + (now - anchorTime) * scale);
  }

  function timeAtBeat(beat) {
    return anchorTime + (map.beatToSeconds(beat) - anchorSeconds) / scale;
  }

  /** Current beat for display: the clock while playing, the held beat while not. */
  function currentBeat(now) {
    if (playing) {
      return beatAtTime(now);
    }
    return paused ? pausedBeat : anchorBeat;
  }

  function moveCursorTo(beat) {
    cursorBeat = beat;
    cursorIndex = lowerBound(notes, beat);
  }

  function countNotesInRange(fromBeat, toBeat) {
    let count = 0;
    for (let index = lowerBound(notes, fromBeat); index < notes.length; index += 1) {
      if (notes[index].startBeat > toBeat + EPSILON) {
        break;
      }
      count += 1;
    }
    return count;
  }

  /** Replace the note list; pending events for the old list are invalidated. */
  function setNotes(nextNotes) {
    notes = [...(nextNotes ?? [])]
      .filter((note) => Number.isFinite(note?.startBeat))
      .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
    cursorIndex = lowerBound(notes, cursorBeat);
    generation += 1;
    return generation;
  }

  function start({ beat = 0, now = 0, countInBeats = 0 } = {}) {
    generation += 1;
    playing = true;
    paused = false;
    startBeat = beat;
    pausedBeat = 0;
    // A count-in starts the clock below the first beat, so the same anchor
    // math covers "two bars of clicks" without a second timer.
    setAnchor(beat - Math.max(0, countInBeats), now);
    moveCursorTo(beat);
    lastTickTime = now;
    return generation;
  }

  function pause(now) {
    if (!playing) {
      return { beat: currentBeat(now), generation, changed: false };
    }
    const beat = Math.max(startBeat, beatAtTime(now));
    playing = false;
    paused = true;
    pausedBeat = beat;
    generation += 1;
    setAnchor(beat, now);
    moveCursorTo(beat);
    return { beat, generation, changed: true };
  }

  function resume(now) {
    return start({ beat: paused ? pausedBeat : anchorBeat, now });
  }

  function stop() {
    playing = false;
    paused = false;
    pausedBeat = 0;
    generation += 1;
    anchorBeat = 0;
    anchorSeconds = map.beatToSeconds(0);
    startBeat = 0;
    moveCursorTo(0);
    return generation;
  }

  function seek(beat, now) {
    const target = Number.isFinite(beat) ? beat : anchorBeat;
    generation += 1;
    setAnchor(target, now);
    moveCursorTo(target);
    startBeat = Math.min(startBeat, target);
    if (paused) {
      pausedBeat = target;
    }
    lastTickTime = now;
    return generation;
  }

  function setTempoScale(nextScale, now) {
    const next = usableScale(nextScale);
    if (next === scale) {
      return generation;
    }
    // Re-anchor on the current beat so the position survives the change, and
    // invalidate events that were scheduled at the old rate.
    const beat = currentBeat(now);
    scale = next;
    generation += 1;
    setAnchor(beat, now);
    moveCursorTo(beat);
    if (paused) {
      pausedBeat = beat;
    }
    lastTickTime = now;
    return generation;
  }

  function setTimeMap(nextMap, now) {
    if (!nextMap) {
      return generation;
    }
    const beat = currentBeat(now);
    map = nextMap;
    generation += 1;
    setAnchor(beat, now);
    moveCursorTo(beat);
    if (paused) {
      pausedBeat = beat;
    }
    lastTickTime = now;
    return generation;
  }

  /**
   * Schedule everything due inside the lookahead window.
   *
   * @param {number} now audio clock time
   * @param {{maxBeat?: number}} options stop scheduling past `maxBeat`
   * @returns {{events: Array, beat: number, generation: number,
   *            reanchored: boolean, autoPaused: boolean, skippedNotes: number}}
   */
  function tick(now, { maxBeat = Number.POSITIVE_INFINITY } = {}) {
    if (!playing) {
      return {
        events: [],
        beat: currentBeat(now),
        generation,
        reanchored: false,
        autoPaused: false,
        skippedNotes: 0,
      };
    }

    const gap = now - lastTickTime;

    if (gap > autoPauseSec) {
      // Long stall: continuing would either burst or silently skip a lot of
      // music, so stop at the beat the music had actually reached.
      const beat = Math.max(startBeat, beatAtTime(lastTickTime));
      const skipped = countNotesInRange(cursorBeat, beatAtTime(now));
      playing = false;
      paused = true;
      pausedBeat = beat;
      generation += 1;
      setAnchor(beat, now);
      moveCursorTo(beat);
      lastTickTime = now;
      return {
        events: [],
        beat,
        generation,
        reanchored: false,
        autoPaused: true,
        skippedNotes: skipped,
      };
    }

    let reanchored = false;
    let skippedNotes = 0;
    const beat = beatAtTime(now);

    if (gap > lookaheadSec && beat > cursorBeat + EPSILON) {
      // Gap longer than the scheduling window: drop the backlog rather than
      // firing it all at once.
      skippedNotes = countNotesInRange(cursorBeat, beat);
      moveCursorTo(beat);
      reanchored = true;
    }

    const windowEndBeat = Math.min(beatAtTime(now + lookaheadSec), maxBeat);
    const events = [];
    while (cursorIndex < notes.length) {
      const note = notes[cursorIndex];
      if (note.startBeat > windowEndBeat + EPSILON) {
        break;
      }
      // A chunk boundary is exclusive: the note standing on `maxBeat` is the
      // first note of the next chunk, not the last of this one.
      if (note.startBeat >= maxBeat - EPSILON) {
        break;
      }
      cursorIndex += 1;
      if (note.startBeat < cursorBeat - EPSILON) {
        continue;
      }
      const onsetTime = timeAtBeat(note.startBeat);
      events.push({
        note,
        beat: note.startBeat,
        generation,
        // A note whose onset is already in the past starts now rather than
        // being dropped: the browser cannot play it earlier anyway.
        time: Math.max(now, onsetTime),
        durationSec: Math.max(
          0,
          timeAtBeat(note.startBeat + note.durationBeats) - onsetTime,
        ),
      });
    }

    if (windowEndBeat > cursorBeat) {
      cursorBeat = windowEndBeat;
    }
    lastTickTime = now;

    return { events, beat, generation, reanchored, autoPaused: false, skippedNotes };
  }

  return {
    get generation() {
      return generation;
    },
    get playing() {
      return playing;
    },
    get paused() {
      return paused;
    },
    get tempoScale() {
      return scale;
    },
    get startBeat() {
      return startBeat;
    },
    get lookaheadSec() {
      return lookaheadSec;
    },
    get timeMap() {
      return map;
    },
    setNotes,
    start,
    pause,
    resume,
    stop,
    seek,
    setTempoScale,
    setTimeMap,
    tick,
    beatAtTime,
    timeAtBeat,
    currentBeat,
    /** Beats of count-in left at `now`, 0 once playback proper has started. */
    countInRemainingBeats: (now) => Math.max(0, startBeat - currentBeat(now)),
    isCountingIn: (now) => playing && currentBeat(now) < startBeat - EPSILON,
    /** Debug / test view of the internal clock state. */
    inspect: () => ({
      generation,
      playing,
      paused,
      anchorBeat,
      anchorTime,
      startBeat,
      pausedBeat,
      cursorBeat,
      cursorIndex,
      noteCount: notes.length,
      tempoScale: scale,
    }),
  };
}

/** Index of the first note at or after `beat` (notes are sorted by onset). */
function lowerBound(notes, beat) {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (notes[middle].startBeat < beat - EPSILON) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

function usableScale(value) {
  const scale = Number(value);
  if (!Number.isFinite(scale) || scale <= 0) {
    return 1;
  }
  return scale;
}
