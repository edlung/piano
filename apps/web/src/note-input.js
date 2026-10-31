// Input validation and sorting (D2).
//
// Every input format — MIDI, transcription output, an imported arrangement, a
// restored snapshot — passes through here before it becomes a document.  The
// rules are the same for all of them:
//
//   * unusable notes are dropped and reported, never kept as NaN;
//   * repairable fields (velocity, duration, negative onsets) are repaired and
//     reported, so a silent rewrite cannot hide behind a working playhead;
//   * notes come out sorted by onset, then pitch, then id;
//   * velocity, confidence and the user's verified flag stay separate values,
//     and unknown confidence stays unknown (null) instead of being invented
//     from velocity;
//   * tempo and meter are never silently collapsed into 120 bpm / 4/4 — a
//     missing map is reported as a default in the report's warnings.

import {
  DEFAULT_METER,
  createTimeMap,
  normalizeMeterEvents,
  normalizeTempoEvents,
} from "./musical-time.js";

/** Unknown confidence stays unknown — it is not derived from velocity. */
export const UNKNOWN_CONFIDENCE = null;

export const MIN_PITCH = 0;
export const MAX_PITCH = 127;
export const MIN_VELOCITY = 1;
export const MAX_VELOCITY = 127;
export const DEFAULT_VELOCITY = 76;

/** Shortest duration a note may keep (1/64 of a quarter note). */
export const MIN_DURATION_BEATS = 1 / 64;

/** Duration used when a note arrives without a usable one. */
export const DEFAULT_DURATION_BEATS = 1 / 8;

/**
 * Validate, repair and sort a list of notes.
 *
 * @param {Array<object>} rawNotes
 * @param {{assignIds?: boolean, idPrefix?: string}} options
 * @returns {{notes: Array<object>, report: object}}
 */
export function normalizeNotes(rawNotes, options = {}) {
  const { assignIds = false, idPrefix = "n" } = options;
  const input = Array.isArray(rawNotes) ? rawNotes : [];
  const report = createReport(input.length);
  const seenIds = new Set();
  const notes = [];

  for (let index = 0; index < input.length; index += 1) {
    const raw = input[index];
    if (!raw || typeof raw !== "object") {
      report.dropped.push({ index, reason: "not-an-object" });
      continue;
    }

    const pitch = Number(raw.pitch);
    if (!Number.isFinite(pitch)) {
      report.dropped.push({ index, reason: "pitch-not-finite", id: raw.id });
      continue;
    }
    const startBeat = Number(raw.startBeat);
    if (!Number.isFinite(startBeat)) {
      report.dropped.push({ index, reason: "startBeat-not-finite", id: raw.id });
      continue;
    }

    const note = { ...raw };

    const roundedPitch = clamp(Math.round(pitch), MIN_PITCH, MAX_PITCH);
    if (roundedPitch !== pitch) {
      report.repairs.pitch += 1;
    }
    note.pitch = roundedPitch;

    if (startBeat < 0) {
      report.repairs.startBeat += 1;
      note.startBeat = 0;
    } else {
      note.startBeat = startBeat;
    }

    const duration = Number(raw.durationBeats);
    if (!Number.isFinite(duration) || duration <= 0) {
      report.repairs.durationBeats += 1;
      note.durationBeats = DEFAULT_DURATION_BEATS;
    } else if (duration < MIN_DURATION_BEATS) {
      report.repairs.durationBeats += 1;
      note.durationBeats = MIN_DURATION_BEATS;
    } else {
      note.durationBeats = duration;
    }

    const velocity = Number(raw.velocity);
    if (!Number.isFinite(velocity)) {
      report.repairs.velocity += 1;
      note.velocity = DEFAULT_VELOCITY;
    } else {
      const clamped = clamp(Math.round(velocity), MIN_VELOCITY, MAX_VELOCITY);
      if (clamped !== velocity) {
        report.repairs.velocity += 1;
      }
      note.velocity = clamped;
    }

    // Confidence is a transcription estimate, not loudness: an unusable or
    // absent value stays unknown instead of borrowing velocity.
    const confidence = Number(raw.confidence);
    if (raw.confidence === null || raw.confidence === undefined) {
      note.confidence = UNKNOWN_CONFIDENCE;
      report.unknownConfidence += 1;
    } else if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
      report.repairs.confidence += 1;
      note.confidence = UNKNOWN_CONFIDENCE;
      report.unknownConfidence += 1;
    } else {
      note.confidence = confidence;
    }

    // The user's own check is a third, independent value.
    note.verified = raw.verified === true;

    if (raw.hand !== "left" && raw.hand !== "right") {
      delete note.hand;
    }

    if (note.id === null || note.id === undefined || note.id === "") {
      if (assignIds) {
        note.id = `${idPrefix}${index}`;
      } else {
        delete note.id;
      }
    } else {
      note.id = String(note.id);
    }

    if (note.id !== undefined) {
      if (seenIds.has(note.id)) {
        report.duplicateIds += 1;
        let suffix = 2;
        while (seenIds.has(`${note.id}#${suffix}`)) {
          suffix += 1;
        }
        note.id = `${note.id}#${suffix}`;
      }
      seenIds.add(note.id);
    }

    notes.push(note);
  }

  report.sortedInput = isSorted(notes);
  notes.sort(compareNotes);
  report.kept = notes.length;
  return { notes, report };
}

/**
 * Validate a whole song: notes, tempo map, meter map and duration.
 *
 * @param {object} rawSong
 * @param {{assignIds?: boolean}} options
 * @returns {{song: object, report: object, timeMap: object}}
 */
export function normalizeSong(rawSong, options = {}) {
  const source = rawSong && typeof rawSong === "object" ? rawSong : {};
  const { notes, report } = normalizeNotes(source.notes, options);

  const hadTempoEvents = usableEventCount(source.tempoEvents) > 0;
  const hadMeterEvents =
    usableEventCount(source.meterEvents) > 0 || isUsableMeter(source.timeSignature);
  const tempoEvents = normalizeTempoEvents(source.tempoEvents);
  const meterEvents = normalizeMeterEvents(
    usableEventCount(source.meterEvents) > 0
      ? source.meterEvents
      : isUsableMeter(source.timeSignature)
        ? [{ beat: 0, ...source.timeSignature }]
        : [],
  );

  if (!hadTempoEvents) {
    report.warnings.push("tempo-map-defaulted");
  }
  if (!hadMeterEvents) {
    report.warnings.push("meter-map-defaulted");
  }
  if (report.dropped.length > 0) {
    report.warnings.push("notes-dropped");
  }
  if (!report.sortedInput) {
    report.warnings.push("notes-resorted");
  }

  const notesEnd = notes.reduce(
    (end, note) => Math.max(end, note.startBeat + note.durationBeats),
    0,
  );
  const declaredDuration = Number(source.durationBeats);
  const durationBeats = Math.max(
    notesEnd,
    Number.isFinite(declaredDuration) && declaredDuration > 0 ? declaredDuration : 0,
  );

  const tracks = Array.isArray(source.tracks)
    ? source.tracks.map((track) => ({
        ...track,
        notes: normalizeNotes(track?.notes, options).notes,
      }))
    : source.tracks;

  const song = {
    ...source,
    notes,
    tracks,
    tempoEvents,
    meterEvents,
    // Kept for older readers; the meter map is the contract.
    timeSignature: {
      numerator: meterEvents[0]?.numerator ?? DEFAULT_METER.numerator,
      denominator: meterEvents[0]?.denominator ?? DEFAULT_METER.denominator,
    },
    durationBeats,
  };

  return { song, report, timeMap: createTimeMap(song) };
}

/** True when a report describes something the user should be told about. */
export function reportNeedsAttention(report) {
  return Boolean(
    report &&
      (report.dropped?.length > 0 ||
        report.duplicateIds > 0 ||
        Object.values(report.repairs ?? {}).some((count) => count > 0)),
  );
}

/** One short Russian line for the status area, or null when nothing happened. */
export function describeReport(report) {
  if (!reportNeedsAttention(report)) {
    return null;
  }
  const parts = [];
  if (report.dropped.length > 0) {
    parts.push(`отброшено ${report.dropped.length}`);
  }
  const repaired = Object.values(report.repairs).reduce((sum, count) => sum + count, 0);
  if (repaired > 0) {
    parts.push(`исправлено полей: ${repaired}`);
  }
  if (report.duplicateIds > 0) {
    parts.push(`повторных id: ${report.duplicateIds}`);
  }
  return `Входные ноты: ${parts.join(", ")}.`;
}

function createReport(total) {
  return {
    total,
    kept: 0,
    dropped: [],
    duplicateIds: 0,
    unknownConfidence: 0,
    sortedInput: true,
    repairs: {
      pitch: 0,
      startBeat: 0,
      durationBeats: 0,
      velocity: 0,
      confidence: 0,
    },
    warnings: [],
  };
}

function compareNotes(a, b) {
  return (
    a.startBeat - b.startBeat ||
    a.pitch - b.pitch ||
    String(a.id ?? "").localeCompare(String(b.id ?? ""))
  );
}

function isSorted(notes) {
  for (let index = 1; index < notes.length; index += 1) {
    if (compareNotes(notes[index - 1], notes[index]) > 0) {
      return false;
    }
  }
  return true;
}

function usableEventCount(events) {
  if (!Array.isArray(events)) {
    return 0;
  }
  return events.filter((event) => event && Number.isFinite(Number(event.beat ?? 0))).length;
}

function isUsableMeter(meter) {
  const numerator = Number(meter?.numerator);
  const denominator = Number(meter?.denominator);
  return Number.isFinite(numerator) && numerator >= 1 && Number.isFinite(denominator) && denominator >= 1;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
