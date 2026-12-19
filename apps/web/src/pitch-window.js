// Shared pitch geometry (D7).
//
// The piano roll and the on-screen keys used to each spread all 88 pitches
// across whatever width they had: on a 390 px phone that is a 4 px key, which
// is unusable for input and illegible on the roll.  Both now read the same
// pitch window, which can be zoomed and panned, and which defaults to the
// range the piece actually uses.
//
// Pure math, so the geometry is testable without a canvas or DOM.

/** Lowest and highest MIDI pitch the app shows (A0..C8). */
export const LOWEST_PITCH = 21;
export const HIGHEST_PITCH = 108;

/** Narrowest window: two octaves still shows both hands of most pieces. */
export const MIN_SPAN = 24;

/** Widest window: the whole instrument. */
export const MAX_SPAN = HIGHEST_PITCH - LOWEST_PITCH + 1;

/** Key width (CSS px) below which a white key is too small to hit reliably. */
export const MIN_TOUCH_KEY_PX = 18;

/**
 * @param {{low?: number, high?: number, compact?: boolean}} window
 * @returns {{low: number, high: number, span: number, compact?: boolean}}
 */
export function createPitchWindow({ low = LOWEST_PITCH, high = HIGHEST_PITCH, compact = false } = {}) {
  let lowPitch = Math.round(Number(low));
  let highPitch = Math.round(Number(high));
  if (!Number.isFinite(lowPitch)) {
    lowPitch = LOWEST_PITCH;
  }
  if (!Number.isFinite(highPitch)) {
    highPitch = HIGHEST_PITCH;
  }
  if (highPitch < lowPitch) {
    [lowPitch, highPitch] = [highPitch, lowPitch];
  }

  // Clamp the request into the instrument first, then grow it to a span that
  // is still playable, then slide it back inside.
  lowPitch = Math.max(LOWEST_PITCH, Math.min(HIGHEST_PITCH, lowPitch));
  highPitch = Math.max(LOWEST_PITCH, Math.min(HIGHEST_PITCH, highPitch));
  let span = Math.max(compact ? 12 : MIN_SPAN, Math.min(MAX_SPAN, highPitch - lowPitch + 1));
  if (lowPitch + span - 1 > HIGHEST_PITCH) {
    lowPitch = HIGHEST_PITCH - span + 1;
  }
  lowPitch = Math.max(LOWEST_PITCH, lowPitch);
  highPitch = Math.min(HIGHEST_PITCH, lowPitch + span - 1);
  span = highPitch - lowPitch + 1;
  return { low: lowPitch, high: highPitch, span, ...(span<MIN_SPAN?{compact:true}:{}) };
}

/** The whole instrument. */
export function fullPitchWindow() {
  return createPitchWindow({ low: LOWEST_PITCH, high: HIGHEST_PITCH });
}

/**
 * Window that fits a piece's pitch range, with a little air around it.
 *
 * @param {{minPitch: number, maxPitch: number}|null} range
 * @param {{pad?: number}} options
 */
export function fitPitchWindow(range, { pad = 2 } = {}) {
  if (!range || !Number.isFinite(range.minPitch) || !Number.isFinite(range.maxPitch)) {
    return fullPitchWindow();
  }
  return createPitchWindow({
    low: range.minPitch - pad,
    high: range.maxPitch + pad,
  });
}

/**
 * Zoom around a centre pitch.  factor < 1 narrows the window (zoom in).
 *
 * @param {{low: number, high: number}} window
 * @param {number} factor
 * @param {{center?: number}} options
 */
export function zoomPitchWindow(window, factor, { center } = {}) {
  const current = createPitchWindow(window);
  const scale = Number(factor);
  if (!Number.isFinite(scale) || scale <= 0) {
    return current;
  }
  const middle = Number.isFinite(center) ? center : (current.low + current.high) / 2;
  const span = Math.max(MIN_SPAN, Math.min(MAX_SPAN, Math.round(current.span * scale)));
  const low = Math.round(middle - (span - 1) * ((middle - current.low) / Math.max(1, current.span - 1)));
  return createPitchWindow({ low, high: low + span - 1 });
}

/** Slide the window without changing its span; it stops at the ends. */
export function panPitchWindow(window, semitones) {
  const current = createPitchWindow(window);
  const shift = Math.round(Number(semitones) || 0);
  const low = Math.max(
    LOWEST_PITCH,
    Math.min(HIGHEST_PITCH - current.span + 1, current.low + shift),
  );
  return createPitchWindow({ low, high: low + current.span - 1,compact:current.compact });
}

/** Move the window so `pitch` is inside it, keeping the span. */
export function revealPitch(window, pitch) {
  const current = createPitchWindow(window);
  const value = Math.round(Number(pitch));
  if (!Number.isFinite(value) || (value >= current.low && value <= current.high)) {
    return current;
  }
  if (value < current.low) {
    return createPitchWindow({ low: value, high: value + current.span - 1,compact:current.compact });
  }
  return createPitchWindow({ low: value - current.span + 1, high: value,compact:current.compact });
}

export function pitchWindowContains(window, pitch) {
  const current = createPitchWindow(window);
  return pitch >= current.low && pitch <= current.high;
}

/** White pitches inside the window, low to high. */
export function whitePitchesIn(window, isBlack) {
  const current = createPitchWindow(window);
  const white = [];
  for (let pitch = current.low; pitch <= current.high; pitch += 1) {
    if (!isBlack(pitch)) {
      white.push(pitch);
    }
  }
  return white;
}

/**
 * Width of one white key in CSS pixels for a given viewport width, and whether
 * that is still large enough to play (D7: a usable key size).
 */
export function keyMetrics(window, pixels, isBlack) {
  const white = whitePitchesIn(window, isBlack);
  const width = white.length > 0 ? Number(pixels) / white.length : 0;
  return {
    whiteKeys: white.length,
    whiteKeyPx: width,
    playable: width >= MIN_TOUCH_KEY_PX,
  };
}
