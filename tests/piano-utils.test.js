import assert from "node:assert/strict";
import {
  pitchName,
  setNoteNaming,
  isBlackPitch,
  formatBeat,
  safeFileName,
  formatSemitones,
  clampBeat,
  velocityAlpha,
  themeRgbFromValue,
  colorWithAlpha,
  isFormControl,
  isTypingControl,
  notesInBeatRange,
  noteVisualHeight,
  beatToRollY,
  playheadY,
  barSelectionLabel,
  timelineStep,
  makeAudioUrl,
  canvasPoint,
  sameChordPosition,
  patchChordAtPosition,
  reviewedNote,
} from "../apps/web/src/piano-utils.js";

// ===========================================================================
// pitchName
// ===========================================================================

{
  assert.equal(pitchName(60), "C4", "MIDI 60 = C4");
  setNoteNaming("solfege");
  assert.equal(pitchName(60), "До4", "the same key in solfège");
  assert.equal(pitchName(68), "Соль#4");
  setNoteNaming("something else");
  assert.equal(pitchName(60), "C4", "an unknown naming falls back to letters");
  assert.equal(pitchName(61), "C#4", "MIDI 61 = C#4");
  assert.equal(pitchName(62), "D4", "MIDI 62 = D4");
  assert.equal(pitchName(63), "D#4", "MIDI 63 = D#4");
  assert.equal(pitchName(64), "E4", "MIDI 64 = E4");
  assert.equal(pitchName(65), "F4", "MIDI 65 = F4");
  assert.equal(pitchName(66), "F#4", "MIDI 66 = F#4");
  assert.equal(pitchName(67), "G4", "MIDI 67 = G4");
  assert.equal(pitchName(68), "G#4", "MIDI 68 = G#4");
  assert.equal(pitchName(69), "A4", "MIDI 69 = A4");
  assert.equal(pitchName(70), "A#4", "MIDI 70 = A#4");
  assert.equal(pitchName(71), "B4", "MIDI 71 = B4");
  assert.equal(pitchName(72), "C5", "MIDI 72 = C5");
}

{
  // Low / high range
  assert.equal(pitchName(21), "A0", "MIDI 21 = A0 (lowest piano)");
  assert.equal(pitchName(108), "C8", "MIDI 108 = C8 (highest piano)");
  assert.equal(pitchName(48), "C3", "MIDI 48 = C3");
  assert.equal(pitchName(0), "C-1", "MIDI 0 = C-1");
}

// ===========================================================================
// isBlackPitch
// ===========================================================================

{
  // Black keys
  assert.ok(isBlackPitch(61), "C#4 is black");   // 61 % 12 = 1
  assert.ok(isBlackPitch(63), "D#4 is black");   // 63 % 12 = 3
  assert.ok(isBlackPitch(66), "F#4 is black");   // 66 % 12 = 6
  assert.ok(isBlackPitch(68), "G#4 is black");   // 68 % 12 = 8
  assert.ok(isBlackPitch(70), "A#4 is black");   // 70 % 12 = 10

  // White keys
  assert.ok(!isBlackPitch(60), "C4 is white");   // 60 % 12 = 0
  assert.ok(!isBlackPitch(62), "D4 is white");   // 62 % 12 = 2
  assert.ok(!isBlackPitch(64), "E4 is white");   // 64 % 12 = 4
  assert.ok(!isBlackPitch(65), "F4 is white");   // 65 % 12 = 5
  assert.ok(!isBlackPitch(67), "G4 is white");   // 67 % 12 = 7
  assert.ok(!isBlackPitch(69), "A4 is white");   // 69 % 12 = 9
  assert.ok(!isBlackPitch(71), "B4 is white");   // 71 % 12 = 11
}

// ===========================================================================
// formatBeat
// ===========================================================================

{
  assert.equal(formatBeat(0), "0", "Integer 0");
  assert.equal(formatBeat(1), "1", "Integer 1");
  assert.equal(formatBeat(42), "42", "Integer 42");
  assert.equal(formatBeat(3.5), "3.50", "Fractional 3.5");
  assert.equal(formatBeat(0.25), "0.25", "Fractional 0.25");
  assert.equal(formatBeat(1.75), "1.75", "Fractional 1.75");
  assert.equal(formatBeat(10.0), "10", "10.0 = integer");
  assert.equal(formatBeat(-0), "0", "Negative zero → 0");
}

// ===========================================================================
// safeFileName
// ===========================================================================

{
  assert.equal(safeFileName("My Song"), "my-song", "Basic name");
  assert.equal(safeFileName("Hello, World!"), "hello-world", "Punctuation removed");
  assert.equal(safeFileName("  spaces  "), "spaces", "Trimmed");
  assert.equal(safeFileName("test.mid"), "test-mid", "Dot → hyphen");
  assert.equal(safeFileName(""), "song", "Empty → 'song'");
  assert.equal(safeFileName("Привет мир"), "привет-мир", "Cyrillic preserved");
  assert.equal(safeFileName("Café"), "caf", "Accented chars not in allowed set → removed");
  assert.equal(safeFileName("song_name_v2"), "song_name_v2", "Underscores preserved");
  // Hyphens are in the allowed set, so they pass through. Only one leading + one trailing hyphen removed.
  assert.equal(safeFileName("---hello---"), "--hello--", "Hyphens pass through, one leading/trailing removed");
}

// ===========================================================================
// formatSemitones
// ===========================================================================

{
  assert.equal(formatSemitones(0), "0", "Zero");
  assert.equal(formatSemitones(5), "+5", "Positive 5");
  assert.equal(formatSemitones(-3), "-3", "Negative 3");
  assert.equal(formatSemitones(12), "+12", "Positive 12");
  assert.equal(formatSemitones(-12), "-12", "Negative 12");
}

// ===========================================================================
// clampBeat
// ===========================================================================

{
  assert.equal(clampBeat(5, 100), 5, "Within range");
  assert.equal(clampBeat(-5, 100), 0, "Negative → 0");
  assert.equal(clampBeat(150, 100), 100, "Above → endBeat");
  assert.equal(clampBeat(0, 64), 0, "At lower bound");
  assert.equal(clampBeat(64, 64), 64, "At upper bound");
  assert.equal(clampBeat(Infinity, 100), 0, "Infinity → 0");
  assert.equal(clampBeat(-Infinity, 100), 0, "-Infinity → 0");
  assert.equal(clampBeat(NaN, 100), 0, "NaN → 0");
  assert.equal(clampBeat(undefined, 100), 0, "undefined → 0");
  assert.equal(clampBeat(0, 0), 0, "Zero range");
}

// ===========================================================================
// velocityAlpha
// ===========================================================================

{
  assert.ok(velocityAlpha(127) > velocityAlpha(1), "Higher velocity → higher alpha");
  assert.ok(velocityAlpha(72) >= 0.45, "Default velocity gives >= 0.45 alpha");
  assert.ok(velocityAlpha(72) <= 1, "Default velocity gives <= 1 alpha");
  assert.ok(velocityAlpha(1) >= 0.45, "Min velocity gives >= 0.45 alpha");
  assert.ok(velocityAlpha(127) <= 1, "Max velocity gives <= 1 alpha");

  // Default parameter
  assert.equal(velocityAlpha(), velocityAlpha(76), "Default velocity is 76");

  // Clamping: negative velocity → treated as 0 (then clamped)
  assert.ok(velocityAlpha(-999) >= 0.45, "Negative velocity clamped");
  assert.ok(velocityAlpha(999) <= 1, "Very high velocity clamped");
}

// ===========================================================================
// themeRgbFromValue
// ===========================================================================

{
  // Hex colors
  assert.deepEqual(themeRgbFromValue("#ff0000", null), [255, 0, 0], "#ff0000 → red");
  assert.deepEqual(themeRgbFromValue("#00ff00", null), [0, 255, 0], "#00ff00 → green");
  assert.deepEqual(themeRgbFromValue("#0000ff", null), [0, 0, 255], "#0000ff → blue");
  assert.deepEqual(themeRgbFromValue("#ffffff", null), [255, 255, 255], "#ffffff → white");
  assert.deepEqual(themeRgbFromValue("#000000", null), [0, 0, 0], "#000000 → black");

  // Short hex
  assert.deepEqual(themeRgbFromValue("#f00", null), [255, 0, 0], "#f00 → red");
  assert.deepEqual(themeRgbFromValue("#0f0", null), [0, 255, 0], "#0f0 → green");
  assert.deepEqual(themeRgbFromValue("#abc", null), [170, 187, 204], "#abc expanded");

  // RGB format
  assert.deepEqual(themeRgbFromValue("rgb(10, 20, 30)", null), [10, 20, 30], "rgb()");
  assert.deepEqual(themeRgbFromValue("rgba(100, 150, 200, 0.5)", null), [100, 150, 200], "rgba()");
  // Decimals preserved as-is (no rounding in function)
  const rgbDec = themeRgbFromValue("rgb(255.7, 128.3, 0.1)", null);
  assert.deepEqual(rgbDec, [255.7, 128.3, 0.1], "rgb() with decimals preserved");

  // Fallback
  assert.deepEqual(themeRgbFromValue("", [1, 2, 3]), [1, 2, 3], "Empty string → fallback");
  assert.deepEqual(themeRgbFromValue("banana", [9, 8, 7]), [9, 8, 7], "Invalid → fallback");
  assert.deepEqual(themeRgbFromValue("rgb()", [5, 5, 5]), [5, 5, 5], "Empty rgb → fallback");
}

// ===========================================================================
// colorWithAlpha
// ===========================================================================

{
  const result = colorWithAlpha("#ff0000", 0.5);
  assert.equal(result, "rgba(255, 0, 0, 0.5)", "Hex with alpha");

  const result2 = colorWithAlpha("#00ff00", 0.8);
  assert.equal(result2, "rgba(0, 255, 0, 0.8)", "Another hex with alpha");

  // Fallback for unknown colors
  const result3 = colorWithAlpha("", 0.3);
  assert.match(result3, /rgba\(\d+, \d+, \d+, 0\.3\)/, "Fallback with alpha");
}

// ===========================================================================
// isFormControl
// ===========================================================================

{
  assert.ok(isFormControl({ tagName: "INPUT" }), "INPUT is form control");
  assert.ok(isFormControl({ tagName: "SELECT" }), "SELECT is form control");
  assert.ok(isFormControl({ tagName: "BUTTON" }), "BUTTON is form control");
  assert.ok(isFormControl({ tagName: "TEXTAREA" }), "TEXTAREA is form control");

  assert.ok(!isFormControl({ tagName: "DIV" }), "DIV is not form control");
  assert.ok(!isFormControl({ tagName: "SPAN" }), "SPAN is not form control");
  assert.ok(!isFormControl({ tagName: "A" }), "A is not form control");
  assert.ok(!isFormControl(null), "null is not form control");
  assert.ok(!isFormControl(undefined), "undefined is not form control");
  assert.ok(!isFormControl({}), "empty object is not form control");
}

// ===========================================================================
// isTypingControl
// ===========================================================================

{
  assert.ok(isTypingControl({ tagName: "INPUT" }), "INPUT is typing control");
  assert.ok(isTypingControl({ tagName: "SELECT" }), "SELECT is typing control");
  assert.ok(isTypingControl({ tagName: "TEXTAREA" }), "TEXTAREA is typing control");

  assert.ok(!isTypingControl({ tagName: "BUTTON" }), "BUTTON is not typing control");
  assert.ok(!isTypingControl({ tagName: "DIV" }), "DIV is not typing control");
  assert.ok(!isTypingControl(null), "null is not typing control");
}

// ===========================================================================
// notesInBeatRange
// ===========================================================================

{
  const notes = [
    { id: "a", startBeat: 0, durationBeats: 1, pitch: 60 },
    { id: "b", startBeat: 1, durationBeats: 1, pitch: 62 },
    { id: "c", startBeat: 2, durationBeats: 2, pitch: 64 },
    { id: "d", startBeat: 5, durationBeats: 1, pitch: 67 },
    { id: "e", startBeat: 8, durationBeats: 1, pitch: 69 },
  ];

  // Exact range
  assert.deepEqual(
    notesInBeatRange(notes, 0, 4).map((n) => n.id),
    ["a", "b", "c"],
    "Range 0-4 catches a, b, c"
  );

  // Empty range
  assert.deepEqual(
    notesInBeatRange(notes, 10, 12).map((n) => n.id),
    [],
    "Range 10-12 is empty"
  );

  // Single note
  assert.deepEqual(
    notesInBeatRange(notes, 5, 6).map((n) => n.id),
    ["d"],
    "Range 5-6 catches d only"
  );

  // Note spanning across range start
  assert.deepEqual(
    notesInBeatRange(notes, 3, 4).map((n) => n.id),
    ["c"],
    "Long note c (2-4) overlaps with 3-4"
  );

  // Complete range
  assert.deepEqual(
    notesInBeatRange(notes, 0, 100).map((n) => n.id),
    ["a", "b", "c", "d", "e"],
    "Full range catches all"
  );

  // Note b (spans beat 1-2) overlaps range 1.5-2, and note c starts at exactly 2
  assert.deepEqual(
    notesInBeatRange(notes, 1.5, 2).map((n) => n.id),
    ["b", "c"],
    "Range 1.5-2: b overlaps, c starts at 2 (not > 2, so included)"
  );

  // Note c (spans beat 2-4) overlaps range 3.5-4
  assert.deepEqual(
    notesInBeatRange(notes, 3.5, 4).map((n) => n.id),
    ["c"],
    "Range 3.5-4: c overlaps (end=4 >= 3.5, start=2 <= 4)"
  );
}

// Empty array
{
  const result = notesInBeatRange([], 0, 100);
  assert.deepEqual(result, [], "Empty notes → empty result");
}

// Notes past rangeEnd break early
{
  const notes = [
    { id: "x", startBeat: 0, durationBeats: 1, pitch: 60 },
    { id: "y", startBeat: 20, durationBeats: 1, pitch: 72 },
  ];
  const result = notesInBeatRange(notes, 0, 4);
  assert.deepEqual(result.map((n) => n.id), ["x"], "Stops at first note past rangeEnd");
}

// ===========================================================================
// noteVisualHeight
// ===========================================================================

{
  assert.equal(noteVisualHeight({ durationBeats: 1 }, 40), 40, "1 beat * 40px = 40");
  assert.equal(noteVisualHeight({ durationBeats: 0.5 }, 40), 20, "0.5 beat * 40px = 20");
  assert.equal(noteVisualHeight({ durationBeats: 0.1 }, 10), 8, "Min height is 8 (0.1*10=1, clamped to 8)");
  assert.equal(noteVisualHeight({ durationBeats: 2 }, 100), 200, "2 beats * 100px = 200");
  assert.equal(noteVisualHeight({ durationBeats: 0 }, 100), 8, "Zero duration → min 8");
}

// ===========================================================================
// beatToRollY
// ===========================================================================

{
  // At nowBeat, y = height - playheadOffset
  assert.equal(beatToRollY(10, 10, 40, 600, 1), 599, "At nowBeat: height-1");
  assert.equal(beatToRollY(10, 10, 40, 600, 2), 598, "At nowBeat with offset 2");

  // Above nowBeat (in future) → smaller y (higher on screen)
  const futureY = beatToRollY(14, 10, 40, 600, 1);
  const nowY = beatToRollY(10, 10, 40, 600, 1);
  assert.ok(futureY < nowY, "Future beat is higher on screen (smaller y)");

  // Below nowBeat (in past) → larger y (lower on screen)
  const pastY = beatToRollY(6, 10, 40, 600, 1);
  assert.ok(pastY > nowY, "Past beat is lower on screen (larger y)");
}

// ===========================================================================
// playheadY
// ===========================================================================

{
  assert.equal(playheadY(600), 599, "Default offset 1: 600-1=599");
  assert.equal(playheadY(600, 2), 598, "Offset 2: 600-2=598");
  assert.equal(playheadY(100, 0), 100, "Offset 0: 100-0=100");
}

// ===========================================================================
// barSelectionLabel
// ===========================================================================

{
  assert.equal(
    barSelectionLabel({ startBeat: 0, endBeat: 4 }, 4),
    "Такт 1",
    "First bar"
  );
  assert.equal(
    barSelectionLabel({ startBeat: 4, endBeat: 8 }, 4),
    "Такт 2",
    "Second bar"
  );
  assert.equal(
    barSelectionLabel({ startBeat: 0, endBeat: 16 }, 4),
    "Такты 1–4",
    "Multi-bar selection"
  );
  assert.equal(
    barSelectionLabel({ startBeat: 8, endBeat: 12 }, 4),
    "Такт 3",
    "Single bar from beats 8-12"
  );
}

// With explicit startBar/endBar
{
  assert.equal(
    barSelectionLabel({ startBar: 0, endBar: 0 }, 4),
    "Такт 1",
    "Explicit bar 0-0"
  );
  assert.equal(
    barSelectionLabel({ startBar: 2, endBar: 5 }, 4),
    "Такты 3–6",
    "Explicit bars 2-5"
  );
}

// ===========================================================================
// timelineStep
// ===========================================================================

{
  assert.equal(timelineStep(0), 0.125, "0 beats → 0.125");
  assert.equal(timelineStep(16), 0.125, "16 beats → 0.125");
  assert.equal(timelineStep(64), 0.125, "64 beats → 0.125");
  assert.equal(timelineStep(65), 65 / 1600, "65 beats → 65/1600");
  assert.ok(timelineStep(1600) >= 0.01, "Large value ≥ 0.01");
  assert.equal(timelineStep(1600), 1, "1600 beats → 1600/1600 = 1");
}

// ===========================================================================
// makeAudioUrl
// ===========================================================================

{
  assert.equal(makeAudioUrl("storage/generated/song.mp3"), "/storage/generated/song.mp3", "Relative path");
  assert.equal(makeAudioUrl("/absolute/storage/generated/song.wav"), "/storage/generated/song.wav", "Absolute path with storage/");
  assert.equal(makeAudioUrl("C:\\Users\\storage\\generated\\song.mp3"), "/storage/generated/song.mp3", "Windows path");
  assert.equal(makeAudioUrl("some/random/path/file.mp3"), "/storage/generated/file.mp3", "Fallback: basename only");
  assert.equal(makeAudioUrl("just-a-file.wav"), "/storage/generated/just-a-file.wav", "Fallback: plain filename");
  assert.equal(makeAudioUrl(""), "/storage/generated/", "Empty string");
}

// ===========================================================================
// canvasPoint
// ===========================================================================

{
  const mockEvent = {
    clientX: 150,
    clientY: 250,
    target: {
      getBoundingClientRect: () => ({ left: 50, top: 100, right: 350, bottom: 400 }),
    },
  };
  const point = canvasPoint(mockEvent);
  assert.deepEqual(point, { x: 100, y: 150 }, "canvasPoint subtracts rect offset");
}

// No target
{
  const mockEvent = { clientX: 10, clientY: 20 };
  const point = canvasPoint(mockEvent);
  assert.deepEqual(point, { x: 10, y: 20 }, "No target → raw coordinates");
}

// ===========================================================================
// sameChordPosition
// ===========================================================================

{
  assert.ok(
    sameChordPosition(
      { startBeat: 0, durationBeats: 4 },
      { startBeat: 0, durationBeats: 4 }
    ),
    "Same position"
  );
  assert.ok(
    !sameChordPosition(
      { startBeat: 0, durationBeats: 4 },
      { startBeat: 1, durationBeats: 4 }
    ),
    "Different startBeat"
  );
  assert.ok(
    !sameChordPosition(
      { startBeat: 0, durationBeats: 4 },
      { startBeat: 0, durationBeats: 2 }
    ),
    "Different durationBeats"
  );
}

// ===========================================================================
// patchChordAtPosition
// ===========================================================================

{
  const harmony = {
    key: { tonic: "C", mode: "major" },
    chords: [
      { root: "C", quality: "maj", startBeat: 0, durationBeats: 4, confidence: 0.5 },
      { root: "F", quality: "maj", startBeat: 4, durationBeats: 4, confidence: 0.7 },
      { root: "G", quality: "maj", startBeat: 8, durationBeats: 4, confidence: 0.6 },
    ],
  };

  const patched = patchChordAtPosition(
    harmony,
    { startBeat: 4, durationBeats: 4 },
    { confidence: 1, source: "manual" }
  );

  assert.equal(patched.chords[0].confidence, 0.5, "Unpatched chord unchanged");
  assert.equal(patched.chords[1].confidence, 1, "Patched chord updated");
  assert.equal(patched.chords[1].source, "manual", "Patched chord source updated");
  assert.equal(patched.chords[1].root, "F", "Patched chord root unchanged");
  assert.equal(patched.chords[2].confidence, 0.6, "Other chord unchanged");
  assert.equal(patched.key.tonic, "C", "Key preserved");
}

// Null harmony
{
  assert.equal(patchChordAtPosition(null, { startBeat: 0, durationBeats: 4 }, {}), null, "Null harmony → null");
}

// Harmony with no chords
{
  const empty = patchChordAtPosition(
    { key: null, chords: undefined },
    { startBeat: 0, durationBeats: 4 },
    { confidence: 1 }
  );
  assert.deepEqual(empty.chords, [], "undefined chords → empty array");
}

// ===========================================================================
// reviewedNote
// ===========================================================================

{
  const original = { id: "n1", pitch: 60, startBeat: 0, durationBeats: 1, confidence: 0.5, source: "audio" };
  const reviewed = reviewedNote(original);

  assert.equal(reviewed.id, "n1", "ID preserved");
  assert.equal(reviewed.pitch, 60, "Pitch preserved");
  assert.equal(reviewed.confidence, 1, "Confidence set to 1");
  assert.equal(reviewed.source, "manual", "Source set to manual");

  // Original not mutated
  assert.equal(original.confidence, 0.5, "Original not mutated (confidence)");
  assert.equal(original.source, "audio", "Original not mutated (source)");
}

console.log("Piano utils tests passed.");
