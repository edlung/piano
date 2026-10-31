/**
 * Document controller tests (D1/D2/D3).
 *
 * The document used to be a dozen fields on main.js's `state` object, mutated
 * from everywhere and impossible to test without the DOM.  It now has one
 * owner with explicit commands, so the invariants that used to be spread over
 * rebuildArrangement / refreshArrangement / syncSampleRange can be checked
 * directly: the played view is always re-derived from the editable base, the
 * indexes follow the notes, and the memoised selection is dropped with them.
 */

import assert from "node:assert/strict";
import { createDocumentController } from "../apps/web/src/document-controller.js";

function song(overrides = {}) {
  return {
    title: "Fixture",
    durationBeats: 16,
    timeSignature: { numerator: 4, denominator: 4 },
    tempoEvents: [{ beat: 0, bpm: 120 }],
    tracks: [{ name: "Piano", role: "piano", notes: [] }],
    notes: [
      { id: "l1", pitch: 48, startBeat: 0, durationBeats: 1, velocity: 70, hand: "left" },
      { id: "r1", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80, hand: "right" },
      { id: "r2", pitch: 64, startBeat: 2, durationBeats: 1, velocity: 80, hand: "right" },
      { id: "r3", pitch: 67, startBeat: 8, durationBeats: 0.5, velocity: 80, hand: "right" },
    ],
    ...overrides,
  };
}

// --- adopting input (D2) --------------------------------------------------

{
  const doc = createDocumentController();
  // Unsorted input with one unusable note: the order is fixed, the junk is
  // dropped and counted, and nothing is invented.
  const adopted = doc.adopt(song({
    notes: [
      { pitch: 64, startBeat: 4, durationBeats: 1, velocity: 80 },
      { pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80 },
      { pitch: "nonsense", startBeat: 1, durationBeats: 1, velocity: 80 },
      { pitch: 999, startBeat: 2, durationBeats: 1, velocity: 80 },
    ],
  }));
  assert.deepEqual(adopted.song.notes.map((note) => note.startBeat), [0, 2, 4]);
  assert.deepEqual(adopted.report.dropped.map((drop) => drop.reason), ["pitch-not-finite"]);
  assert.equal(adopted.report.repairs.pitch, 1);
  assert.equal(
    adopted.song.notes.find((note) => note.startBeat === 2).pitch,
    127,
    "a pitch outside MIDI is clamped into it and counted, not dropped",
  );
  assert.equal(doc.inputReport, adopted.report);
  assert.equal(doc.song, adopted.song);
  assert.equal(doc.timeMap.bpmAtBeat(0), 120);
  // Nothing is derived yet: adopting input is not loading a document.
  assert.equal(doc.loaded, false);
  assert.equal(doc.arrangement, null);
}

// --- deriving the arrangement -------------------------------------------

{
  const doc = createDocumentController();
  assert.equal(doc.rebuild({ fromSource: true }), false, "no song, nothing to build");
  doc.adopt(song());
  assert.equal(doc.rebuild({ fromSource: true }), true);
  assert.equal(doc.loaded, true);
  assert.deepEqual(doc.arrangement.leftHand.map((note) => note.pitch), [48]);
  assert.deepEqual(doc.arrangement.rightHand.map((note) => note.pitch), [60, 64, 67]);
  assert.equal(doc.noteCount, 4);
  assert.equal(doc.canUndo, false);
}

// The played view is a transposition of the editable base, re-derived each
// time, so manual edits survive a change of transposition.
{
  const doc = createDocumentController();
  doc.adopt(song());
  doc.rebuild({ fromSource: true });
  doc.edit((base) => ({
    ...base,
    rightHand: base.rightHand.filter((note) => note.pitch !== 64),
  }));
  assert.deepEqual(doc.baseArrangement.rightHand.map((note) => note.pitch), [60, 67]);

  doc.setTranspose(2);
  assert.equal(doc.transpose, 2);
  assert.deepEqual(doc.arrangement.rightHand.map((note) => note.pitch), [62, 69]);
  assert.deepEqual(doc.baseArrangement.rightHand.map((note) => note.pitch), [60, 67],
    "the base is never transposed in place");

  doc.setTranspose(0);
  assert.deepEqual(doc.arrangement.rightHand.map((note) => note.pitch), [60, 67],
    "and the edit is still there after transposing back");
}

// Rebuilding from the source is the one thing that drops manual edits.
{
  const doc = createDocumentController();
  doc.adopt(song());
  doc.rebuild({ fromSource: true });
  doc.edit((base) => ({ ...base, rightHand: [] }));
  assert.equal(doc.canUndo, true);

  doc.rebuild();
  assert.deepEqual(doc.arrangement.rightHand.map((note) => note.pitch), [],
    "a plain rebuild keeps the edited base");

  doc.rebuild({ fromSource: true });
  assert.deepEqual(doc.arrangement.rightHand.map((note) => note.pitch), [60, 64, 67]);
  assert.equal(doc.canUndo, false, "the undo history belongs to the edits it undid");
}

// --- undo ----------------------------------------------------------------

{
  const doc = createDocumentController();
  doc.adopt(song());
  doc.rebuild({ fromSource: true });
  assert.equal(doc.undo(), false, "nothing to undo");
  assert.equal(doc.edit((base) => ({ ...base, rightHand: [] })), true);
  assert.equal(doc.arrangement.rightHand.length, 0);
  assert.equal(doc.undo(), true);
  assert.equal(doc.arrangement.rightHand.length, 3, "undo re-derives the view too");
  assert.equal(doc.canUndo, false);

  const empty = createDocumentController();
  assert.equal(empty.edit((base) => base), false, "no arrangement, no edit");
}

// --- indexes and the memoised selection (D3/D6) -------------------------

{
  const doc = createDocumentController();
  doc.adopt(song());
  doc.rebuild({ fromSource: true });
  const version = doc.version;

  const first = doc.onsetsIn(0, 4, "both");
  assert.deepEqual(first.map((note) => note.pitch), [48, 60, 64]);
  assert.equal(doc.onsetsIn(0, 4, "both"), first, "the same question gives the same array");
  assert.notEqual(doc.onsetsIn(0, 8, "both"), first, "a different window does not");

  assert.deepEqual(doc.onsetsIn(0, 4, "right").map((note) => note.pitch), [60, 64]);
  assert.deepEqual(doc.onsetsIn(0, 4, "left").map((note) => note.pitch), [48]);
  assert.deepEqual(
    doc.onsetsIn(0, 4, "nonsense").map((note) => note.pitch),
    [48, 60, 64],
    "an unknown hand mode falls back to both hands",
  );

  doc.edit((base) => base);
  assert.ok(doc.version > version, "every change to the notes bumps the version");
  assert.notEqual(doc.onsetsIn(0, 4, "both"), first, "and drops what was derived from them");
}

// A long hold that started before the window is still in it (interval
// intersection), which an onset query would miss.
{
  const doc = createDocumentController();
  doc.adopt(song({
    notes: [
      { id: "pedal", pitch: 36, startBeat: 0, durationBeats: 12, velocity: 60, hand: "left" },
      { id: "late", pitch: 72, startBeat: 9, durationBeats: 1, velocity: 80, hand: "right" },
    ],
  }));
  doc.rebuild({ fromSource: true });
  assert.deepEqual(doc.notesIn(8, 10, "both").map((note) => note.id).sort(), ["late", "pedal"]);
  assert.deepEqual(doc.onsetsIn(8, 10, "both").map((note) => note.id), ["late"]);
  assert.deepEqual(doc.notesIn(0, 4, "both").map((note) => note.id), ["pedal"]);
}

{
  const doc = createDocumentController();
  assert.equal(doc.noteIndexFor("both"), null, "no document, no index");
  assert.deepEqual(doc.onsetsIn(0, 4, "both"), []);
  assert.deepEqual(doc.notesIn(0, 4, "both"), []);
  assert.deepEqual(doc.allNotes(), []);
  assert.equal(doc.noteCount, 0);
}

// --- musical time (D2) ---------------------------------------------------

{
  const doc = createDocumentController();
  doc.adopt(song());
  doc.rebuild({ fromSource: true });
  assert.equal(doc.beatsPerBar(0), 4);
  assert.equal(doc.endBeat(), 16);
  assert.equal(doc.barCount(), 4);
  assert.equal(doc.barIndexAtBeat(5), 1);
  assert.equal(doc.barIndexAtBeat(-3), 0, "before the start is still the first bar");
  assert.equal(doc.beatAtBarIndex(2), 8);
  assert.deepEqual([...doc.barsInRange(0, 9)].map((bar) => bar.beat), [0, 4, 8]);
}

{
  // 6/8: a bar is three quarter-note beats, not six (D2).
  const doc = createDocumentController();
  doc.adopt(song({
    durationBeats: 12,
    timeSignature: { numerator: 6, denominator: 8 },
  }));
  doc.rebuild({ fromSource: true });
  assert.equal(doc.beatsPerBar(0), 3);
  assert.equal(doc.barCount(), 4);
  assert.equal(doc.beatAtBarIndex(3), 9);
  assert.equal(doc.barIndexAtBeat(9), 3);
}

// --- arrangements that arrive ready-made --------------------------------

{
  const doc = createDocumentController();
  doc.adopt(song());
  const ready = {
    songId: "Fixture",
    level: "faithful",
    options: { mode: "faithful" },
    rightHand: [{ id: "x", pitch: 72, startBeat: 1, durationBeats: 1, velocity: 80, hand: "right" }],
    leftHand: [],
    practiceChunks: [{ id: "chunk-1", name: "1", startBeat: 0, endBeat: 4 }],
    summary: { durationBeats: 4 },
  };
  doc.adoptArrangement(ready);
  assert.equal(doc.arrangement, ready, "used as given, not re-derived");
  assert.equal(doc.baseArrangement, ready);
  assert.deepEqual(doc.onsetsIn(0, 4, "right").map((note) => note.pitch), [72]);
  assert.equal(doc.canUndo, false);
}

// A note outside the instrument's playable range (21-108) must not reach the
// document this way: createFaithfulArrangement (the MIDI-import path) already
// clamps it, but an arrangement that arrives ready-made — an arrangement
// file, a restored project — skipped that step, so a note at e.g. pitch 127
// used to sit in the document forever: counted, but never drawn, never on a
// key, never sampled.
{
  const doc = createDocumentController();
  const outOfRange = {
    rightHand: [
      { id: "too-high", pitch: 127, startBeat: 0, durationBeats: 1, velocity: 80, hand: "right" },
      { id: "fine", pitch: 60, startBeat: 1, durationBeats: 1, velocity: 80, hand: "right" },
    ],
    leftHand: [{ id: "too-low", pitch: 0, startBeat: 0, durationBeats: 1, velocity: 70, hand: "left" }],
  };
  doc.adoptArrangement(outOfRange);
  assert.deepEqual(
    doc.arrangement.rightHand.map((note) => note.pitch),
    [108, 60],
    "clamped to the instrument's highest key instead of staying off-screen",
  );
  assert.deepEqual(doc.arrangement.leftHand.map((note) => note.pitch), [21]);
  assert.equal(doc.baseArrangement, doc.arrangement);

  // An arrangement already within range is used as given, not copied —
  // adoptArrangement's existing "used as given" guarantee still holds.
  const inRange = {
    rightHand: [{ id: "ok", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80, hand: "right" }],
    leftHand: [],
  };
  doc.adoptArrangement(inRange);
  assert.equal(doc.arrangement, inRange, "nothing needed clamping, so no copy was made");
}

// --- identity and snapshots (D5) ----------------------------------------

{
  const doc = createDocumentController();
  doc.adopt(song());
  doc.setHarmony({ chords: [{ beat: 0, root: 0, quality: "maj" }], key: null });
  doc.rebuild({ fromSource: true });

  const identity = doc.beginDocument("midi");
  assert.ok(identity.documentId, "a new document gets an id of its own");
  assert.equal(identity.revision, 0);
  assert.equal(identity.provenance.sourceType, "midi");
  assert.equal(identity.provenance.sourceUnavailable, false);

  const other = createDocumentController().beginDocument("midi");
  assert.notEqual(other.documentId, identity.documentId, "two documents are not the same document");

  const fields = doc.snapshotFields();
  assert.deepEqual(Object.keys(fields).sort(), [
    "arrangement", "baseArrangement", "baseHarmony", "documentId",
    "harmony", "provenance", "revision", "song",
  ]);
  assert.equal(fields.documentId, identity.documentId);

  doc.setIdentity({ documentId: "saved-id", revision: 7, provenance: { sourceType: "project" } });
  assert.equal(doc.documentId, "saved-id");
  assert.equal(doc.revision, 7);
  assert.equal(doc.provenance.sourceType, "project");

  doc.setIdentity({});
  assert.equal(doc.documentId, null);
  assert.equal(doc.revision, 0);
}

// Restoring a project keeps both views exactly as they were saved.
{
  const doc = createDocumentController();
  doc.adopt(song());
  const base = { rightHand: [{ id: "b", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80 }], leftHand: [] };
  const played = { rightHand: [{ id: "b", pitch: 62, startBeat: 0, durationBeats: 1, velocity: 80 }], leftHand: [] };
  doc.restore({
    baseArrangement: base,
    arrangement: played,
    harmony: { chords: [], key: null },
    baseHarmony: null,
    transposeSemitones: 2,
  });
  assert.equal(doc.arrangement, played);
  assert.equal(doc.baseArrangement, base);
  assert.equal(doc.transpose, 2);
  assert.deepEqual(doc.onsetsIn(0, 1, "right").map((note) => note.pitch), [62],
    "the index follows the view that is played");
  assert.deepEqual(doc.baseHarmony, { chords: [], key: null },
    "a project without a saved base harmony falls back to the played one");
}

// restore() goes through the same instrument-range guard as adoptArrangement:
// a legacy or hand-edited project file can carry a note outside 21-108 too.
{
  const doc = createDocumentController();
  doc.adopt(song());
  const base = { rightHand: [{ id: "b", pitch: 127, startBeat: 0, durationBeats: 1, velocity: 80 }], leftHand: [] };
  doc.restore({ baseArrangement: base, arrangement: null, harmony: null, baseHarmony: null });
  assert.deepEqual(doc.baseArrangement.rightHand.map((note) => note.pitch), [108]);
  assert.deepEqual(doc.arrangement.rightHand.map((note) => note.pitch), [108],
    "arrangement falls back to the (clamped) base when none was saved separately");
}

// --- harmony -------------------------------------------------------------

{
  const doc = createDocumentController();
  doc.adopt(song());
  doc.setHarmony({ chords: [{ beat: 0, root: 0, quality: "maj", confidence: 0.4 }], key: null });
  doc.rebuild({ fromSource: true });

  doc.patchChords((harmony) => ({
    ...harmony,
    chords: harmony.chords.map((chord) => ({ ...chord, confidence: 1 })),
  }));
  assert.equal(doc.harmony.chords[0].confidence, 1);
  assert.equal(doc.baseHarmony.chords[0].confidence, 1, "the base is patched with the view");
}

// --- clearing ------------------------------------------------------------

{
  const doc = createDocumentController();
  doc.adopt(song());
  doc.rebuild({ fromSource: true });
  doc.clear();
  assert.equal(doc.song, null);
  assert.equal(doc.arrangement, null);
  assert.equal(doc.loaded, false);
  assert.equal(doc.noteIndexFor("both"), null);
  assert.equal(doc.endBeat(), 0);
  // Still usable: the next document loads into the same controller.
  doc.adopt(song());
  assert.equal(doc.rebuild({ fromSource: true }), true);
  assert.equal(doc.noteCount, 4);
}

console.log("Document controller tests passed.");
