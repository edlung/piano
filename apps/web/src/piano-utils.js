/**
 * Pure utility functions extracted from main.js.
 *
 * These were previously inline in main.js and untestable.
 * Now they're importable and fully unit-tested via piano-utils.test.js.
 */

// ---------------------------------------------------------------------------
// Pitch & note helpers
// ---------------------------------------------------------------------------

const NOTE_NAMES = {
  latin: ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"],
  solfege: ["До", "До#", "Ре", "Ре#", "Ми", "Фа", "Фа#", "Соль", "Соль#", "Ля", "Ля#", "Си"],
};
let noteNames = NOTE_NAMES.latin;
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

/**
 * How notes are called everywhere on screen: "latin" (C D E) or "solfege"
 * (До Ре Ми).  One setting for the whole page, so the falling notes, the keys
 * and the prompts can never disagree.
 */
export function setNoteNaming(naming) {
  noteNames = NOTE_NAMES[naming] ?? NOTE_NAMES.latin;
}

/**
 * Convert a MIDI pitch number to a human-readable note name.
 * Examples: 60 → "C4", 61 → "C#4", 48 → "C3"; with solfège 60 → "До4".
 */
export function pitchName(pitch) {
  return `${noteNames[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
}

/**
 * Check if a MIDI pitch is a black key.
 */
export function isBlackPitch(pitch) {
  return BLACK_PITCH_CLASSES.has(pitch % 12);
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/**
 * Format a beat number: integers shown as-is, fractional beats to 2 decimal places.
 */
export function formatBeat(beat) {
  return beat % 1 === 0 ? String(beat) : beat.toFixed(2);
}

/**
 * Sanitize a string for use as a safe file name.
 * Replaces non-alphanumeric chars with hyphens, collapses, lowercases.
 */
export function safeFileName(value) {
  return value.replace(/[^a-z0-9а-яё_-]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "song";
}

/**
 * Format a semitone offset for display: positive gets "+" prefix.
 */
export function formatSemitones(value) {
  return value > 0 ? `+${value}` : String(value);
}

// ---------------------------------------------------------------------------
// Math / clamping
// ---------------------------------------------------------------------------

/**
 * Clamp a beat value to [0, endBeat].
 */
export function clampBeat(beat, endBeat) {
  if (!Number.isFinite(beat)) {
    return 0;
  }
  return Math.max(0, Math.min(endBeat, beat));
}

/**
 * Map note velocity to a display alpha value in [0.45, 1.0].
 */
export function velocityAlpha(velocity = 76) {
  const normalized = Math.max(0, Math.min(1, ((Number(velocity) || 76) - 1) / 126));
  return Math.max(0.45, Math.min(1, 0.42 + normalized * 0.58));
}

// ---------------------------------------------------------------------------
// CSS color helpers
// ---------------------------------------------------------------------------

/**
 * Parse a CSS color value into [r, g, b] array.
 * Handles hex (#rgb, #rrggbb) and rgb(r,g,b) formats.
 */
export function themeRgbFromValue(value, fallback) {
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const raw = hex[1].length === 3
      ? hex[1].split("").map((char) => char + char).join("")
      : hex[1];
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ];
  }
  const rgb = value.match(/\d+(\.\d+)?/g);
  return rgb && rgb.length >= 3 ? rgb.slice(0, 3).map(Number) : fallback;
}

/**
 * Create an rgba() string from a CSS color value and an alpha multiplier.
 */
export function colorWithAlpha(value, alpha) {
  const rgb = themeRgbFromValue(value, [238, 241, 243]);
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

// ---------------------------------------------------------------------------
// DOM helpers (no DOM access needed — pure predicate)
// ---------------------------------------------------------------------------

/**
 * Check if a target element is a form control (input, select, button, textarea).
 */
export function isFormControl(target) {
  return ["INPUT", "SELECT", "BUTTON", "TEXTAREA"].includes(target?.tagName);
}

/**
 * Check if a target element accepts text input (used for keyboard event filtering).
 */
export function isTypingControl(target) {
  return ["INPUT", "SELECT", "TEXTAREA"].includes(target?.tagName);
}

// ---------------------------------------------------------------------------
// Note filtering / range
// ---------------------------------------------------------------------------

/**
 * Filter notes that overlap with a beat range [rangeStart, rangeEnd).
 * Notes are assumed to be sorted by startBeat.
 */
export function notesInBeatRange(notes, rangeStart, rangeEnd) {
  const result = [];
  for (const note of notes) {
    if (note.startBeat > rangeEnd) {
      break;
    }
    if (note.startBeat + note.durationBeats >= rangeStart && note.startBeat <= rangeEnd) {
      result.push(note);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Piano roll geometry (pure math, no canvas/DOM)
// ---------------------------------------------------------------------------

/**
 * Calculate the visual height of a note on the piano roll (in pixels).
 */
export function noteVisualHeight(note, pxPerBeat) {
  return Math.max(8, note.durationBeats * pxPerBeat);
}

/**
 * Convert a beat position to a Y coordinate on the piano roll.
 * Higher beats appear higher on screen (toward the playhead).
 */
export function beatToRollY(beat, nowBeat, pxPerBeat, height, playheadOffset = 1) {
  return (height - playheadOffset) - (beat - nowBeat) * pxPerBeat;
}

/**
 * Y-coordinate of the playhead line.
 */
export function playheadY(height, offset = 1) {
  return height - offset;
}

// ---------------------------------------------------------------------------
// Timeline helpers
// ---------------------------------------------------------------------------

/**
 * Create a human-readable label for a bar selection.
 */
export function barSelectionLabel(selection, beatsPerBar = 4) {
  const startBar = selection.startBar ?? Math.floor(selection.startBeat / beatsPerBar);
  const endBar = selection.endBar ?? Math.max(startBar, Math.ceil(selection.endBeat / beatsPerBar) - 1);
  return startBar === endBar ? `Такт ${startBar + 1}` : `Такты ${startBar + 1}–${endBar + 1}`;
}

/**
 * Calculate the step size for the timeline slider based on song length.
 */
export function timelineStep(endBeat = 0) {
  if (endBeat <= 64) {
    return 0.125;
  }
  return Math.max(0.01, endBeat / 1600);
}

// ---------------------------------------------------------------------------
// Audio / URL helpers
// ---------------------------------------------------------------------------

/**
 * Convert an absolute filesystem path to a relative URL the static server can serve.
 * Example: "storage/generated/song.mp3" → "/storage/generated/song.mp3"
 */
export function makeAudioUrl(path) {
  const normalized = String(path).replace(/\\/g, "/");
  const storageIdx = normalized.indexOf("storage/");
  if (storageIdx >= 0) {
    return "/" + normalized.slice(storageIdx);
  }
  // Fallback: use basename only
  const parts = normalized.split("/");
  return "/storage/generated/" + parts[parts.length - 1];
}

// ---------------------------------------------------------------------------
// Event helpers
// ---------------------------------------------------------------------------

/**
 * Extract a {x, y} point from a mouse/pointer event relative to the target element.
 */
export function canvasPoint(event) {
  const rect = event.target?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

// ---------------------------------------------------------------------------
// Chord helpers
// ---------------------------------------------------------------------------

/**
 * Check if two chord events occupy the same position (startBeat + durationBeats).
 */
export function sameChordPosition(a, b) {
  return a.startBeat === b.startBeat && a.durationBeats === b.durationBeats;
}

/**
 * Apply a patch to all chords at a given position in the harmony.
 */
export function patchChordAtPosition(harmony, chord, patch) {
  if (!harmony) {
    return harmony;
  }
  return {
    ...harmony,
    chords: (harmony.chords ?? []).map((candidate) =>
      sameChordPosition(candidate, chord) ? { ...candidate, ...patch } : candidate
    ),
  };
}

/**
 * Return a reviewed version of a note (confidence=1, source=manual).
 */
export function reviewedNote(note) {
  return { ...note, confidence: 1, source: "manual" };
}

/** Write a text or an attribute only when it differs: most ticks change nothing. */
export function putText(node, text) {
  if (node.textContent !== text) {
    node.textContent = text;
  }
}

export function putAttribute(node, name, value) {
  if (node.getAttribute(name) !== value) {
    node.setAttribute(name, value);
  }
}
