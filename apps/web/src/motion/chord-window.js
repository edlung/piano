import { createPitchWindow } from "../pitch-window.js";

// Retain a hand-set zoom until it would hide a note in the next chord.
// On a small display, favour a stable two-octave view over moving per note.
export function chordWindow(current, notes, width, fit = false) {
  if (!notes.length) return current;
  const keys = notes.map(n => n.pitch);
  const lo = Math.min(...keys), hi = Math.max(...keys);
  const covered = lo >= current.low && hi <= current.high;
  if (!fit && covered && (width >= 660 || current.span <= Math.max(32, hi - lo + 5))) return current;
  // Tapping the prompt toggles a one-octave touch view on small screens.
  // A wide chord always wins over the requested zoom.
  const compact = width < 660 && (fit ? !current.compact : current.compact);
  const span = Math.max(hi - lo + 5, compact ? 12 : fit || width < 660 ? 24 : current.span);
  const low = Math.round((lo + hi + 1 - span) / 2);
  return createPitchWindow({low,high:low+span-1,compact});
}
