import assert from "node:assert/strict";
import { keyboardKeyToPitch, keyboardLegend, octaveShiftForKey } from "../apps/web/src/keyboard-input.js";

// ===========================================================================
// keyboardKeyToPitch
// ===========================================================================

// --- White keys ---

assert.equal(keyboardKeyToPitch("a"), 60, "a → C4 (60)");
assert.equal(keyboardKeyToPitch("s"), 62, "s → D4 (62)");
assert.equal(keyboardKeyToPitch("d"), 64, "d → E4 (64)");
assert.equal(keyboardKeyToPitch("f"), 65, "f → F4 (65)");
assert.equal(keyboardKeyToPitch("g"), 67, "g → G4 (67)");
assert.equal(keyboardKeyToPitch("h"), 69, "h → A4 (69)");
assert.equal(keyboardKeyToPitch("j"), 71, "j → B4 (71)");
assert.equal(keyboardKeyToPitch("k"), 72, "k → C5 (72)");
assert.equal(keyboardKeyToPitch("l"), 74, "l → D5 (74)");
assert.equal(keyboardKeyToPitch(";"), 76, "; → E5 (76)");

// --- Black keys (sharps) ---

assert.equal(keyboardKeyToPitch("w"), 61, "w → C#4 (61)");
assert.equal(keyboardKeyToPitch("e"), 63, "e → D#4 (63)");
assert.equal(keyboardKeyToPitch("t"), 66, "t → F#4 (66)");
assert.equal(keyboardKeyToPitch("y"), 68, "y → G#4 (68)");
assert.equal(keyboardKeyToPitch("u"), 70, "u → A#4 (70)");
assert.equal(keyboardKeyToPitch("o"), 73, "o → C#5 (73)");
assert.equal(keyboardKeyToPitch("p"), 75, "p → D#5 (75)");

// --- Case insensitive ---

assert.equal(keyboardKeyToPitch("A"), 60, "Uppercase A → C4");
assert.equal(keyboardKeyToPitch("W"), 61, "Uppercase W → C#4");
assert.equal(keyboardKeyToPitch("K"), 72, "Uppercase K → C5");

// --- Unknown keys return null ---

assert.equal(keyboardKeyToPitch("x"), null, "x → null (not mapped)");
assert.equal(keyboardKeyToPitch("z"), null, "z → null (not mapped)");
assert.equal(keyboardKeyToPitch("1"), null, "1 → null");
assert.equal(keyboardKeyToPitch(""), null, "Empty string → null");
assert.equal(keyboardKeyToPitch(" "), null, "Space → null");
assert.equal(keyboardKeyToPitch("."), null, ". → null");

// ===========================================================================
// octave shift (Z / X)
// ===========================================================================

assert.equal(keyboardKeyToPitch("a", -1), 48, "a, an octave down → C3");
assert.equal(keyboardKeyToPitch(";", 1), 88, "; an octave up → E6");
assert.equal(keyboardKeyToPitch("q", 1), null, "an unmapped key stays unmapped");
assert.equal(octaveShiftForKey("z", 0), -1, "Z moves down");
assert.equal(octaveShiftForKey("X", 0), 1, "X moves up, in either case");
assert.equal(octaveShiftForKey("x", 3), 3, "and stops at the last octave");
assert.equal(octaveShiftForKey("a", 0), null, "a note letter is not a shift");
assert.equal(keyboardLegend(1)[0].pitch, 72, "the legend moves with the letters");

// ===========================================================================
// keyboardLegend
// ===========================================================================

const legend = keyboardLegend();

// --- Returns array of {key, pitch} ---

assert.ok(Array.isArray(legend), "Legend is an array");
assert.equal(legend.length, 17, "17 mapped keys");

// --- First and last entries ---

assert.equal(legend[0].key, "a", "First key is 'a'");
assert.equal(legend[0].pitch, 60, "First pitch is 60");
assert.equal(legend[legend.length - 1].pitch, 76, "Last pitch is 76");

// --- All entries have required shape ---

for (const entry of legend) {
  assert.equal(typeof entry.key, "string", `Entry has string key: ${entry.key}`);
  assert.equal(typeof entry.pitch, "number", `Entry has numeric pitch: ${entry.pitch}`);
  assert.ok(entry.pitch >= 60 && entry.pitch <= 76, `Pitch ${entry.pitch} in range 60-76`);
}

// --- Round-trip: every legend entry maps back ---

for (const entry of legend) {
  const pitch = keyboardKeyToPitch(entry.key);
  assert.equal(pitch, entry.pitch, `Legend key '${entry.key}' maps to ${entry.pitch}`);
}

// --- No duplicate pitches ---

const pitches = legend.map((e) => e.pitch);
const uniquePitches = new Set(pitches);
assert.equal(pitches.length, uniquePitches.size, "No duplicate pitches");

console.log("Keyboard input tests passed.");
