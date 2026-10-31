// Piano roll view helpers — adaptive scaling for responsive piano roll.
// Pure functions so they can be unit-tested without DOM dependencies.

// ---------------------------------------------------------------------------
// Adaptive visible beats
// ---------------------------------------------------------------------------

/** Minimum beats visible on the smallest screens. */
export const MIN_VISIBLE_BEATS = 4;

/** Maximum beats visible on desktop / tall viewports. */
export const MAX_VISIBLE_BEATS = 16;

/** Preferred beat-window steps (keeps beat counts round). */
const BEAT_STEPS = [4, 6, 8, 10, 12, 14, 16];

/**
 * Return the number of beats that should be visible on the piano roll
 * given a canvas size.
 *
 * The goal is to keep pxPerBeat ≥ ~28 px so grid labels, bar numbers and
 * note rectangles stay readable at every viewport size.
 *
 * @param {number} _width  - canvas client width (reserved for future use)
 * @param {number} height — canvas client height in CSS pixels
 * @returns {number} beat count snapped to the nearest preferred step
 */
export function visibleBeatsForSize(_width, height) {
  if (!height || height < 1) {
    return MAX_VISIBLE_BEATS;
  }

  // floor(height / 28) is the max number of beats we can fit while keeping
  // at least 28 px per beat.
  const ideal = Math.floor(height / 28);

  // Clamp to the allowed range.
  const clamped = Math.max(MIN_VISIBLE_BEATS, Math.min(MAX_VISIBLE_BEATS, ideal));

  // Snap down to the nearest preferred step so the count is one of
  // [6, 8, 10, 12, 14, 16] — no weird fractional-step counts.
  let best = BEAT_STEPS[0];
  for (const step of BEAT_STEPS) {
    if (step <= clamped) {
      best = step;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Adaptive playhead offset
// ---------------------------------------------------------------------------

/** Default playhead bottom offset (matches desktop keyboard height 80px). */
export const DEFAULT_PLAYHEAD_OFFSET = 80;

/**
 * Return the playhead bottom offset, ideally matching the live height of
 * the on-screen keyboard element.
 *
 * @param {HTMLElement|null} keyboardEl — the `.keyboard` DOM element
 * @returns {number} offset in CSS pixels
 */
export function playheadBottomOffset(keyboardEl) {
  if (!keyboardEl) {
    return DEFAULT_PLAYHEAD_OFFSET;
  }
  try {
    const h = keyboardEl.getBoundingClientRect().height;
    if (h > 0) {
      return h;
    }
  } catch (_) {
    // getBoundingClientRect may throw on detached / display:none elements
  }
  return DEFAULT_PLAYHEAD_OFFSET;
}
