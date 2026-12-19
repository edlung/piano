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
// The metronome click is scheduled the same way — one event per integer beat
// inside the same lookahead window, at the audio time that beat falls on —
// rather than fired reactively whenever a tick happens to notice the beat
// already passed; the caller decides whether to actually sound a given click
// (metronome on, or count-in) from its `accent`/`beat` fields.
//
// A gap longer than the lookahead window (background tab, blocked main thread)
// must not turn into a burst of accumulated notes: the transport either
// reanchors on the real clock position and drops the backlog, or — for a long
// stall — auto-pauses at the beat the music had actually reached.
//
// Everything here is pure with respect to time: the caller passes `now` from
// AudioContext.currentTime, so the whole module is unit-testable.

const EPSILON = 1e-9;

/** Floating-point slack for "is this beat the first beat of a bar" checks. */
const ACCENT_EPSILON = 1e-6;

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
  let clickCursorBeat = 0; // next integer beat the metronome has not clicked yet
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

  /**
   * Reset both cursors after start/pause/seek/etc.  `clickBeat` defaults to
   * `beat` but differs during a count-in: notes resume scheduling from the
   * startBeat (count-in notes don't exist), while the metronome has to keep
   * clicking from the actual anchor, several beats earlier.
   */
  function moveCursorTo(beat, clickBeat = beat) {
    cursorBeat = beat;
    cursorIndex = lowerBound(notes, beat);
    // The metronome clicks on integer beats; after any reset the next click
    // is the first integer beat at or after the new position, never a
    // backlog of missed ones.  `+ 0` normalizes -0 (Math.ceil of a tiny
    // negative number near an integer) to 0, so a click beat is never a -0
    // that fails === 0 checks.
    clickCursorBeat = Math.ceil(clickBeat - EPSILON) + 0;
  }

  /** Whether `beat` (an integer beat) is the first beat of its bar — the click accent. */
  function isAccentBeat(beat) {
    const barLength = map.barLengthAtBeat(Math.max(0, beat));
    if (beat < startBeat - EPSILON) {
      // Count-in: accent follows the count-in bar, measured back from the
      // beat playback proper starts on, not from the document's own bars.
      return Math.abs((startBeat - beat) % barLength) < ACCENT_EPSILON;
    }
    return Math.abs(map.barAtBeat(Math.max(0, beat)).beatInBar) < ACCENT_EPSILON;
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
    const anchor = beat - Math.max(0, countInBeats);
    setAnchor(anchor, now);
    // Notes resume scheduling at the startBeat — there is nothing to play
    // during the count-in — but the metronome has to click through it, so
    // its cursor resets to the anchor instead.
    moveCursorTo(beat, anchor);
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

  /**
   * Another clock takes over: the moment the old one called `from` is `to` on
   * the new one.  This is not a seek — the position, the start beat and the
   * count-in stay — but events handed out on the old clock are void, so they
   * are scheduled again.
   */
  function rebase(from, to) {
    const beat = currentBeat(from);
    generation += 1;
    setAnchor(beat, to);
    moveCursorTo(Math.max(beat, startBeat), beat);
    lastTickTime = to;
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
   * @returns {{events: Array, clicks: Array, beat: number, generation: number,
   *            reanchored: boolean, autoPaused: boolean, skippedNotes: number}}
   */
  function tick(now, { maxBeat = Number.POSITIVE_INFINITY } = {}) {
    if (!playing) {
      return {
        events: [],
        clicks: [],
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
        clicks: [],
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

    // The metronome click is a beat event like a note onset: scheduled ahead
    // inside the same lookahead window, at the audio time the beat actually
    // falls on, instead of fired reactively when a tick happens to notice the
    // beat has already passed (which is what made it jitter by up to a frame).
    const clicks = [];
    while (clickCursorBeat <= windowEndBeat + EPSILON && clickCursorBeat < maxBeat - EPSILON) {
      const clickBeat = clickCursorBeat;
      clickCursorBeat += 1;
      const onsetTime = timeAtBeat(clickBeat);
      clicks.push({
        beat: clickBeat,
        generation,
        time: Math.max(now, onsetTime),
        accent: isAccentBeat(clickBeat),
      });
    }

    lastTickTime = now;

    return { events, clicks, beat, generation, reanchored, autoPaused: false, skippedNotes };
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
    rebase,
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
