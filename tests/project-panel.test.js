/**
 * Project panel tests (D1 followup).
 *
 * project-store.js already holds the pure save/restore shape; this module
 * is the DOM glue "Save"/"Open" run. Checked here against a real document
 * controller and practice session — a full save -> open round trip,
 * without a browser or a file dialog.
 */

import assert from "node:assert/strict";
import { createDocumentController } from "../apps/web/src/document-controller.js";
import { createPracticeSession } from "../apps/web/src/practice-session.js";
import { createProjectPanel } from "../apps/web/src/project-panel.js";

function fakeTransposeSelect() {
  return {
    value: "0",
    options: [{ value: "0" }, { value: "2" }, { value: "-2" }],
    append(option) { this.options.push(option); },
  };
}

function fakeElements() {
  return { songMeta: { textContent: "" }, transposeSelect: fakeTransposeSelect() };
}

const SONG = {
  title: "Fixture",
  sourceType: "midi",
  format: "mid",
  ticksPerBeat: 480,
  timeSignature: { numerator: 4, denominator: 4 },
  tempoEvents: [{ beat: 0, bpm: 120 }],
  tracks: [{ name: "Piano", role: "piano", notes: [] }],
  notes: [
    { id: "r1", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80, hand: "right" },
    { id: "l1", pitch: 48, startBeat: 0, durationBeats: 1, velocity: 70, hand: "left" },
  ],
};

/** A fresh document, panel and the calls its injected callbacks recorded. */
function setUp() {
  const doc = createDocumentController();
  const practice = createPracticeSession({ storage: null });
  const elements = fakeElements();
  const state = { audioJob: null };
  const calls = { claimed: 0, stopped: 0, barReset: 0, finished: [], downloaded: null };
  const panel = createProjectPanel({
    state,
    elements,
    doc,
    practice,
    claimDocumentOwnership: () => { calls.claimed += 1; },
    stopPlayback: () => { calls.stopped += 1; },
    resetBarSelection: () => { calls.barReset += 1; },
    adoptSong: (rawSong) => doc.adopt(rawSong).song,
    finishLoadingArrangement: (options) => { calls.finished.push(options); },
    downloadBlob: (data, fileName, type) => { calls.downloaded = { data, fileName, type }; },
  });
  return { doc, practice, elements, state, panel, calls };
}

// --- save(): nothing to save yet is a no-op, not an error -----------------

{
  const { panel, calls } = setUp();
  panel.save();
  assert.equal(calls.downloaded, null);
}

// --- save(): writes a snapshot and gives the document its own identity ----

{
  const { doc, elements, panel, calls } = setUp();
  doc.adopt(SONG);
  doc.setSourceType("midi");
  doc.rebuild({ fromSource: true });
  assert.equal(doc.documentId, null, "no identity until something gives it one");

  panel.save();
  assert.ok(calls.downloaded, "a file was written");
  assert.equal(calls.downloaded.fileName, "fixture.piano.json");
  assert.equal(calls.downloaded.type, "application/json");
  const snapshot = JSON.parse(calls.downloaded.data);
  assert.equal(snapshot.song.title, "Fixture");
  assert.equal(snapshot.arrangement.rightHand.length, 1);
  assert.ok(doc.documentId, "save() gives a brand-new document its own id");
  assert.equal(doc.revision, snapshot.revision);
  assert.ok(elements.songMeta.textContent.includes("Сохранено"), elements.songMeta.textContent);
}

// --- loadObject(): a full save -> open round trip through the real doc ----

{
  // Write once from a first document...
  const writer = setUp();
  writer.doc.adopt(SONG);
  writer.doc.setSourceType("midi");
  writer.doc.rebuild({ fromSource: true });
  writer.panel.save();
  const snapshot = JSON.parse(writer.calls.downloaded.data);

  // ...and open it into a second, unrelated one.
  const reader = setUp();
  await reader.panel.loadObject(snapshot);

  assert.equal(reader.calls.claimed, 1);
  assert.equal(reader.calls.stopped, 1);
  assert.equal(reader.calls.barReset, 1);
  assert.equal(reader.doc.song.title, "Fixture");
  assert.equal(reader.doc.arrangement.rightHand.length, 1);
  assert.equal(reader.doc.documentId, snapshot.documentId, "the saved identity, not a new one");
  assert.equal(reader.doc.revision, snapshot.revision);
  assert.deepEqual(reader.state.audioJob, snapshot.audioJob);
  assert.equal(reader.elements.songMeta.textContent, "Fixture · Загружено из проекта");

  assert.equal(reader.calls.finished.length, 1);
  assert.deepEqual(reader.calls.finished[0], { progress: snapshot.progress },
    "the saved progress is adopted verbatim, not re-keyed from scratch");
}

// --- loadObject(): the transpose select gains an option it didn't have ---

{
  const writer = setUp();
  writer.doc.adopt(SONG);
  writer.doc.setSourceType("midi");
  writer.doc.rebuild({ fromSource: true });
  writer.doc.setTranspose(5); // not one of the fixture select's preset options
  writer.panel.save();
  const snapshot = JSON.parse(writer.calls.downloaded.data);

  const reader = setUp();
  // Adding the missing <option> is the one place this panel touches the
  // DOM directly rather than through an injected element.
  globalThis.document = /** @type {any} */ ({ createElement: () => ({}) });
  try {
    await reader.panel.loadObject(snapshot);
  } finally {
    delete globalThis.document;
  }
  assert.equal(reader.elements.transposeSelect.value, "5");
  assert.ok(reader.elements.transposeSelect.options.some((option) => option.value === "5"),
    "a transposition outside the preset list gets its own option instead of being dropped");
}

// --- loadObject(): a bare song with no saved progress still works --------

{
  const reader = setUp();
  await reader.panel.loadObject({
    version: 3,
    documentId: "doc-1",
    revision: 1,
    song: SONG,
    baseArrangement: { rightHand: [], leftHand: [], practiceChunks: [], summary: {} },
  });
  assert.equal(reader.calls.finished[0].progress.version, 1, "falls back to an empty progress record");
}

console.log("Project panel tests passed.");
