/**
 * Review panel tests (D1 followup).
 *
 * The sidebar's Review section used to be eleven functions scattered through
 * main.js, reachable only by driving the real DOM.  With one owner the
 * commands its buttons run can be checked directly against a real document
 * controller and a handful of fake elements — no browser needed.
 */

import assert from "node:assert/strict";
import { createDocumentController } from "../apps/web/src/document-controller.js";
import { createReviewPanel } from "../apps/web/src/review-panel.js";

/** A DOM element touches only textContent/className/disabled/value/hidden here. */
function fakeElement() {
  return { textContent: "", className: "", disabled: false, hidden: false, value: "" };
}

function fakeElements() {
  return {
    reviewSection: fakeElement(),
    reviewTitle: fakeElement(),
    reviewIntro: fakeElement(),
    startReview: fakeElement(),
    lowConfidenceCount: fakeElement(),
    lowChordCount: fakeElement(),
    noteConfidenceAvg: fakeElement(),
    chordConfidenceAvg: fakeElement(),
    reviewStatusValue: fakeElement(),
    selectedConfidence: fakeElement(),
    selectedChordConfidence: fakeElement(),
    nextLowConfidence: fakeElement(),
    nextLowChord: fakeElement(),
    acceptNote: fakeElement(),
    acceptChord: fakeElement(),
    acceptAllNotes: fakeElement(),
    acceptAllChords: fakeElement(),
    muteChord: fakeElement(),
    chordRootSelect: fakeElement(),
    chordQualitySelect: fakeElement(),
    applyChord: fakeElement(),
    chunkSelect: fakeElement(),
  };
}

/** Counts how many times each cross-panel callback ran, without doing anything. */
function fakeCallbacks() {
  const calls = { afterArrangementChanged: 0, rebuildArrangement: 0, updateUi: 0, updateEditor: 0, updateHarmonyUi: 0, updateProgressUi: 0, draw: 0 };
  return {
    calls,
    afterArrangementChanged: () => { calls.afterArrangementChanged += 1; },
    rebuildArrangement: () => { calls.rebuildArrangement += 1; },
    updateUi: () => { calls.updateUi += 1; },
    updateEditor: () => { calls.updateEditor += 1; },
    updateHarmonyUi: () => { calls.updateHarmonyUi += 1; },
    updateProgressUi: () => { calls.updateProgressUi += 1; },
    draw: () => { calls.draw += 1; },
  };
}

function setUp() {
  const doc = createDocumentController();
  doc.adoptArrangement({
    songId: "fixture",
    level: "faithful",
    options: {},
    rightHand: [
      { id: "doubtful", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80, hand: "right", confidence: 0.3 },
      { id: "confident", pitch: 64, startBeat: 4, durationBeats: 1, velocity: 80, hand: "right", confidence: 0.9 },
    ],
    leftHand: [],
    practiceChunks: [
      { id: "chunk-1", name: "1", startBeat: 0, endBeat: 2 },
      { id: "chunk-2", name: "2", startBeat: 2, endBeat: 6 },
    ],
    summary: {},
  });
  doc.setHarmony({ chords: [{ root: "C", quality: "maj", startBeat: 0, durationBeats: 2, confidence: 0.4 }] });
  const elements = fakeElements();
  const state = { selectedNoteId: null, selectedChordKey: null, beatAtStart: 0 };
  const callbacks = fakeCallbacks();
  const panel = createReviewPanel({ state, elements, doc, ...callbacks });
  return { doc, elements, state, panel, calls: callbacks.calls };
}

// --- D7: the panel hides itself when there is nothing to review ----------

{
  const doc = createDocumentController();
  doc.adoptArrangement({ rightHand: [{ id: "a", pitch: 60 }], leftHand: [], practiceChunks: [], summary: {} });
  const elements = fakeElements();
  const panel = createReviewPanel({ state: {}, elements, doc, ...fakeCallbacks() });
  panel.update();
  assert.equal(elements.reviewSection.hidden, true);
  assert.equal(elements.lowConfidenceCount.textContent, "", "the rest of the panel is left untouched while hidden");
}

// --- a MIDI song only has estimated chords: it is not called a recording --

{
  const doc = createDocumentController();
  doc.adoptArrangement({ rightHand: [{ id: "a", pitch: 60 }], leftHand: [], practiceChunks: [], summary: {} });
  doc.setHarmony({ chords: [{ root: "C", quality: "maj", startBeat: 0, durationBeats: 4, confidence: 0.4 }] });
  const elements = fakeElements();
  createReviewPanel({ state: {}, elements, doc, ...fakeCallbacks() }).update();
  assert.equal(elements.reviewSection.hidden, false);
  assert.equal(elements.reviewTitle.textContent, "Аккорды");
  assert.equal(elements.startReview.hidden, true);
  assert.ok(!elements.reviewIntro.textContent.includes("из записи"));
}

// --- update() populates counts, averages and the selected note/chord -----

{
  const { doc, elements, state, panel } = setUp();
  state.selectedNoteId = "confident";
  state.selectedChordKey = null;
  panel.update();
  assert.equal(elements.reviewSection.hidden, false);
  assert.equal(elements.reviewTitle.textContent, "Проверка распознавания");
  assert.equal(elements.startReview.hidden, false);
  assert.equal(elements.lowConfidenceCount.textContent, "1");
  assert.equal(elements.lowChordCount.textContent, "1");
  assert.equal(elements.selectedConfidence.textContent, "90%");
  assert.equal(elements.acceptNote.disabled, false, "a note is selected");
  assert.equal(elements.acceptChord.disabled, true, "no chord is selected");
  assert.equal(elements.acceptAllNotes.disabled, false);
  assert.equal(doc.arrangement.rightHand.length, 2, "update() never mutates the document");
}

// --- selectNextLowConfidence jumps to the chunk and updates selection ----

{
  const { elements, state, panel, calls } = setUp();
  panel.selectNextLowConfidence();
  assert.equal(state.selectedNoteId, "doubtful");
  assert.equal(elements.chunkSelect.value, "chunk-1", "beat 0 falls in the first chunk");
  assert.equal(state.beatAtStart, 0);
  assert.equal(calls.updateEditor, 1);
  assert.equal(calls.updateHarmonyUi, 1);
  assert.equal(calls.updateProgressUi, 1);
  assert.equal(calls.draw, 1);
}

// --- selectNextLowChord jumps to the chunk the chord overlaps ------------

{
  const { elements, state, panel } = setUp();
  panel.selectNextLowChord();
  assert.equal(state.selectedChordKey, "C:maj:0:2");
  assert.equal(state.selectedNoteId, null, "selecting a chord clears the note selection");
  assert.equal(elements.chunkSelect.value, "chunk-1");
}

// --- acceptSelectedNote commits confidence=1 through doc.edit ------------

{
  const { doc, state, panel, calls } = setUp();
  state.selectedNoteId = "doubtful";
  panel.acceptSelectedNote();
  const note = doc.arrangement.rightHand.find((n) => n.id === "doubtful");
  assert.equal(note.confidence, 1);
  assert.equal(note.source, "manual");
  assert.equal(calls.afterArrangementChanged, 1);
  assert.equal(calls.updateUi, 1);
  assert.equal(calls.draw, 1);

  // Nothing left to select: a no-op, not a crash.
  state.selectedNoteId = null;
  panel.acceptSelectedNote();
  assert.equal(calls.updateUi, 1, "still 1 — the no-op never ran the callbacks again");
}

// --- acceptAllNotes / acceptAllChords clear every doubtful entry ---------

{
  const { doc, panel } = setUp();
  panel.acceptAllNotes();
  assert.deepEqual(doc.arrangement.rightHand.map((n) => n.confidence), [1, 0.9]);

  panel.acceptAllChords();
  assert.deepEqual(doc.harmony.chords.map((c) => c.confidence), [1]);
}

// --- muteSelectedChord silences it instead of guessing a replacement -----

{
  const { doc, state, panel, calls } = setUp();
  state.selectedChordKey = "C:maj:0:2";
  panel.muteSelectedChord();
  assert.equal(doc.harmony.chords[0].root, "N");
  assert.equal(doc.harmony.chords[0].quality, "unknown");
  assert.equal(state.selectedChordKey, null, "the muted chord cannot still be the selection");
  assert.equal(calls.rebuildArrangement, 1);
}

// --- applySelectedChordEdit reads the chord editor's own selects ---------

{
  const { doc, elements, state, panel, calls } = setUp();
  state.selectedChordKey = "C:maj:0:2";
  elements.chordRootSelect.value = "F";
  elements.chordQualitySelect.value = "min";
  panel.applySelectedChordEdit();
  assert.equal(doc.harmony.chords[0].root, "F");
  assert.equal(doc.harmony.chords[0].quality, "min");
  assert.equal(doc.harmony.chords[0].confidence, 1);
  assert.equal(state.selectedChordKey, "F:min:0:2", "the selection follows the chord it just renamed");
  assert.equal(calls.rebuildArrangement, 1);
}

console.log("Review panel tests passed.");
