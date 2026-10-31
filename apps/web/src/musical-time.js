// Musical time (D2) — canonical time is quarter-note beats.
//
// TempoMap and MeterMap are part of the first contract: a document may change
// tempo and meter at any beat and nothing may silently collapse either into
// "120 bpm, 4/4".  Bar length is `numerator * 4 / denominator` quarter beats,
// so 6/8 is 3 beats per bar and 3/8 is 1.5 — not 6 and 3.
//
// Pure functions and plain data only, so the whole map is unit-testable
// without an AudioContext or DOM.

/** Tempo used when a document carries no tempo event at all. */
export const DEFAULT_BPM = 120;

/** Hard bounds for a usable tempo; outside values are clamped, never dropped. */
export const MIN_BPM = 5;
export const MAX_BPM = 600;

/** Meter used when a document carries no meter event at all. */
export const DEFAULT_METER = { numerator: 4, denominator: 4 };

/** Denominators a MIDI time signature can express (2 ** power). */
const VALID_DENOMINATORS = new Set([1, 2, 4, 8, 16, 32, 64]);

/** Beats closer than this are the same position for map lookups. */
export const BEAT_EPSILON = 1e-9;

/**
 * Bar length in quarter-note beats for a meter.
 *
 * @param {{numerator: number, denominator: number}} meter
 * @returns {number} beats per bar (6/8 → 3, 3/8 → 1.5, 4/4 → 4)
 */
export function barLengthBeats(meter) {
  const { numerator, denominator } = normalizeMeter(meter);
  return (numerator * 4) / denominator;
}

/**
 * Validate and sort tempo events into a usable TempoMap.
 *
 * Non-finite entries are dropped, bpm is clamped to [MIN_BPM, MAX_BPM],
 * events at the same beat collapse to the last one, and the result always
 * starts at beat 0 so every lookup has a segment.
 *
 * @param {Array<{beat?: number, bpm?: number}>} events
 * @returns {Array<{beat: number, bpm: number}>}
 */
export function normalizeTempoEvents(events) {
  const byBeat = new Map();
  for (const event of events ?? []) {
    const beat = Number(event?.beat ?? 0);
    const bpm = Number(event?.bpm);
    if (!Number.isFinite(beat) || !Number.isFinite(bpm) || bpm <= 0) {
      continue;
    }
    byBeat.set(quantizeBeat(Math.max(0, beat)), clamp(bpm, MIN_BPM, MAX_BPM));
  }

  const sorted = [...byBeat.entries()]
    .map(([beat, bpm]) => ({ beat, bpm }))
    .sort((a, b) => a.beat - b.beat);

  if (sorted.length === 0 || sorted[0].beat > 0) {
    sorted.unshift({ beat: 0, bpm: sorted[0]?.bpm ?? DEFAULT_BPM });
  }
  return dropRepeats(sorted, (a, b) => a.bpm === b.bpm);
}

/**
 * Validate and sort meter events into a usable MeterMap.
 *
 * @param {Array<{beat?: number, numerator?: number, denominator?: number}>} events
 * @returns {Array<{beat: number, numerator: number, denominator: number}>}
 */
export function normalizeMeterEvents(events) {
  const byBeat = new Map();
  for (const event of events ?? []) {
    const beat = Number(event?.beat ?? 0);
    if (!Number.isFinite(beat)) {
      continue;
    }
    const meter = normalizeMeter(event, { strict: true });
    if (!meter) {
      continue;
    }
    byBeat.set(quantizeBeat(Math.max(0, beat)), meter);
  }

  const sorted = [...byBeat.entries()]
    .map(([beat, meter]) => ({ beat, ...meter }))
    .sort((a, b) => a.beat - b.beat);

  if (sorted.length === 0 || sorted[0].beat > 0) {
    const first = sorted[0];
    sorted.unshift({
      beat: 0,
      numerator: first?.numerator ?? DEFAULT_METER.numerator,
      denominator: first?.denominator ?? DEFAULT_METER.denominator,
    });
  }
  return dropRepeats(
    sorted,
    (a, b) => a.numerator === b.numerator && a.denominator === b.denominator,
  );
}

/**
 * Build the time map for a document.
 *
 * `beatToSeconds` / `secondsToBeat` are exact inverses of each other within
 * floating-point error (round-trip well under 1e-6 beat), including across
 * tempo changes and for negative beats (count-in), which extrapolate with the
 * first tempo segment.
 *
 * @param {{tempoEvents?: Array, meterEvents?: Array, timeSignature?: object}} source
 * @returns {object} time map
 */
export function createTimeMap(source = {}) {
  const tempoEvents = normalizeTempoEvents(source.tempoEvents);
  const meterEvents = normalizeMeterEvents(
    source.meterEvents ?? legacyMeterEvents(source.timeSignature),
  );

  // Tempo segments carry the elapsed seconds at their start beat, so a lookup
  // is one binary search plus one multiplication.
  const tempoSegments = [];
  let elapsedSeconds = 0;
  for (let index = 0; index < tempoEvents.length; index += 1) {
    const event = tempoEvents[index];
    const previous = tempoSegments[index - 1];
    if (previous) {
      elapsedSeconds += (event.beat - previous.beat) * previous.secondsPerBeat;
    }
    tempoSegments.push({
      beat: event.beat,
      bpm: event.bpm,
      secondsPerBeat: 60 / event.bpm,
      startSeconds: elapsedSeconds,
    });
  }

  // Meter segments carry the bar index at their start beat.  A meter change
  // starts a new bar, so an incomplete bar before it still counts as a bar.
  const meterSegments = [];
  let startBar = 0;
  for (let index = 0; index < meterEvents.length; index += 1) {
    const event = meterEvents[index];
    const previous = meterSegments[index - 1];
    if (previous) {
      const span = event.beat - previous.beat;
      startBar += Math.max(1, Math.ceil((span - BEAT_EPSILON) / previous.barLengthBeats));
    }
    meterSegments.push({
      beat: event.beat,
      numerator: event.numerator,
      denominator: event.denominator,
      barLengthBeats: barLengthBeats(event),
      startBar,
    });
  }

  function tempoSegmentAtBeat(beat) {
    return tempoSegments[segmentIndex(tempoSegments, beat, (s) => s.beat)];
  }

  function tempoSegmentAtSeconds(seconds) {
    return tempoSegments[segmentIndex(tempoSegments, seconds, (s) => s.startSeconds)];
  }

  function meterSegmentAtBeat(beat) {
    return meterSegments[segmentIndex(meterSegments, beat, (s) => s.beat)];
  }

  function beatToSeconds(beat) {
    const value = Number(beat);
    if (!Number.isFinite(value)) {
      return 0;
    }
    const segment = tempoSegmentAtBeat(value);
    return segment.startSeconds + (value - segment.beat) * segment.secondsPerBeat;
  }

  function secondsToBeat(seconds) {
    const value = Number(seconds);
    if (!Number.isFinite(value)) {
      return 0;
    }
    const segment = tempoSegmentAtSeconds(value);
    return segment.beat + (value - segment.startSeconds) / segment.secondsPerBeat;
  }

  function meterAtBeat(beat) {
    const segment = meterSegmentAtBeat(Number(beat) || 0);
    return {
      numerator: segment.numerator,
      denominator: segment.denominator,
      barLengthBeats: segment.barLengthBeats,
    };
  }

  function barAtBeat(beat) {
    const value = Number(beat) || 0;
    const segment = meterSegmentAtBeat(value);
    const offset = Math.max(0, value - segment.beat);
    const barsInto = Math.floor((offset + BEAT_EPSILON) / segment.barLengthBeats);
    const barStartBeat = segment.beat + barsInto * segment.barLengthBeats;
    return {
      bar: segment.startBar + barsInto,
      beatInBar: value - barStartBeat,
      barStartBeat,
      barLengthBeats: segment.barLengthBeats,
      meter: { numerator: segment.numerator, denominator: segment.denominator },
    };
  }

  function beatAtBar(bar) {
    const target = Math.max(0, Math.floor(Number(bar) || 0));
    let segment = meterSegments[0];
    for (const candidate of meterSegments) {
      if (candidate.startBar <= target) {
        segment = candidate;
      } else {
        break;
      }
    }
    return segment.beat + (target - segment.startBar) * segment.barLengthBeats;
  }

  function barCount(endBeat) {
    const end = Number(endBeat) || 0;
    if (end <= BEAT_EPSILON) {
      return 1;
    }
    // Bars cover [0, endBeat): a document ending exactly on a bar start does
    // not include that empty bar.
    const last = barAtBeat(end);
    return last.beatInBar <= BEAT_EPSILON ? last.bar : last.bar + 1;
  }

  /** Bars whose start falls in [fromBeat, toBeat] — for the piano roll. */
  function barsInRange(fromBeat, toBeat) {
    const from = Math.max(0, Number(fromBeat) || 0);
    const to = Number(toBeat) || 0;
    if (to < from) {
      return [];
    }
    const bars = [];
    for (let bar = barAtBeat(from).bar; ; bar += 1) {
      const beat = beatAtBar(bar);
      if (beat > to + BEAT_EPSILON) {
        break;
      }
      if (beat >= from - BEAT_EPSILON) {
        bars.push({ bar, beat, meter: meterAtBeat(beat) });
      }
    }
    return bars;
  }

  function barStarts(endBeat) {
    const end = Number(endBeat) || 0;
    const starts = [];
    for (let bar = 0; bar < barCount(end); bar += 1) {
      const beat = beatAtBar(bar);
      if (beat > end + BEAT_EPSILON) {
        break;
      }
      starts.push({ bar, beat, meter: meterAtBeat(beat) });
    }
    return starts;
  }

  return {
    tempoEvents,
    meterEvents,
    hasTempoChanges: tempoEvents.length > 1,
    hasMeterChanges: meterEvents.length > 1,
    bpmAtBeat: (beat) => tempoSegmentAtBeat(Number(beat) || 0).bpm,
    secondsPerBeatAt: (beat) => tempoSegmentAtBeat(Number(beat) || 0).secondsPerBeat,
    beatToSeconds,
    secondsToBeat,
    meterAtBeat,
    barLengthAtBeat: (beat) => meterAtBeat(beat).barLengthBeats,
    barAtBeat,
    beatAtBar,
    barCount,
    barStarts,
    barsInRange,
    durationSeconds: (endBeat) => beatToSeconds(Math.max(0, Number(endBeat) || 0)),
  };
}

/** A meter map built from the legacy single `timeSignature` field. */
function legacyMeterEvents(timeSignature) {
  const meter = normalizeMeter(timeSignature, { strict: true });
  return meter ? [{ beat: 0, ...meter }] : [];
}

/**
 * @param {object} meter
 * @param {{strict?: boolean}} options strict mode returns null for unusable input
 */
function normalizeMeter(meter, { strict = false } = {}) {
  const numerator = Math.round(Number(meter?.numerator));
  const denominator = Math.round(Number(meter?.denominator));
  const validNumerator = Number.isFinite(numerator) && numerator >= 1 && numerator <= 64;
  const validDenominator = VALID_DENOMINATORS.has(denominator);
  if (validNumerator && validDenominator) {
    return { numerator, denominator };
  }
  return strict ? null : { ...DEFAULT_METER };
}

/** Index of the last segment at or before `value`. */
function segmentIndex(segments, value, keyOf) {
  let low = 0;
  let high = segments.length - 1;
  let found = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (keyOf(segments[middle]) <= value + BEAT_EPSILON) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function dropRepeats(events, isSame) {
  return events.filter((event, index) => index === 0 || !isSame(events[index - 1], event));
}

/** Collapse beats that differ only by float noise onto one map position. */
function quantizeBeat(beat) {
  return Math.round(beat * 1e6) / 1e6;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
