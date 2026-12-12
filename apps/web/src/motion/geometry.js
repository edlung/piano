import { isBlackPitch } from "../piano-utils.js";
import { whitePitchesIn } from "../pitch-window.js";

// Shared by key placement, drawing, hit testing and the floating editor.
export function lanes(window, width, containEdges = true) {
  const white = whitePitchesIn(window, isBlackPitch);
  const unit = width / Math.max(1, white.length);
  const result = new Map();
  let i = 0;
  for (let pitch = window.low; pitch <= window.high; pitch++) {
    const black = isBlackPitch(pitch);
    const keyWidth = unit * (black ? 0.6 : 1);
    // A partial black key is clipped in the classic view. In the new view
    // keep the key and its falling note fully visible at both zoom edges.
    const center = (black ? i - 0.05 : i + 0.5) * unit;
    const x = containEdges ? Math.max(keyWidth / 2, Math.min(width - keyWidth / 2, center)) : center;
    const noteWidth = Math.max(4, Math.min(42, unit * (black ? 0.56 : width < 660 ? 0.86 : 0.78)));
    result.set(pitch, { x, keyWidth, noteWidth, unit, black });
    if (!black) i++;
  }
  return result;
}

export function lookAhead(height) {
  return height < 225 ? 5.2 : height < 350 ? 6.55 : Math.max(8.3, Math.min(11.8, height / 84));
}

// A stopped cursor may lie between chords, where wait mode cannot evaluate
// anything. Pick the current onset if close, otherwise the following one.
export function waitOnset(notes, beat) {
  const previous = notes.findLast((n) => n.startBeat <= beat + 0.0001);
  if (previous && beat - previous.startBeat <= 0.25) return previous.startBeat;
  return notes.find((n) => n.startBeat >= beat)?.startBeat ?? notes[0]?.startBeat ?? beat;
}
