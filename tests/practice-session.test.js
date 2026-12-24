/**
 * Practice session tests (D1/D2).
 *
 * The attempt used to be five fields on main.js's `state` that had to be kept
 * in step by hand — the evaluation, the set of judged notes, the running
 * counts, the progress key and the record itself.  With one owner the rules
 * can be checked directly: judging updates the counts, an attempt starts
 * clean, and progress recorded under one identity is never read under another.
 */

import { attemptCount } from "../apps/web/src/progress-store.js";
import assert from "node:assert/strict";
import { createPracticeSession } from "../apps/web/src/practice-session.js";

/** progress-store keeps its own prefix private; this is the shape it writes. */
const STORAGE_PREFIX = "piano-progress:";

/**
 * localStorage stand-in, so the record can be inspected.  Only the methods
 * progress-store.js actually calls — cast, rather than filling in `length`,
 * `clear` and `key` nothing here needs.
 * @returns {Storage}
 */
function createStorage() {
  const map = new Map();
  return /** @type {any} */ ({
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  });
}

const SONG = { title: "Fixture", durationBeats: 8 };
const ARRANGEMENT = {
  songId: "Fixture",
  level: "faithful",
  rightHand: [],
  leftHand: [],
  practiceChunks: [{ id: "chunk-1", name: "1", startBeat: 0, endBeat: 4 }],
  summary: { durationBeats: 8 },
};

const NOTES = [
  { id: "n1", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80, hand: "right" },
  { id: "n2", pitch: 62, startBeat: 1, durationBeats: 1, velocity: 80, hand: "right" },
];

function identity(overrides = {}) {
  return {
    documentId: "doc-1",
    revision: 0,
    handMode: "both",
    transposeSemitones: 0,
    evaluationMode: "practice",
    ...overrides,
  };
}

// --- judging --------------------------------------------------------------

{
  const practice = createPracticeSession({ storage: createStorage() });
  assert.deepEqual(practice.stats, { hits: 0, misses: 0, extras: 0 });
  assert.equal(practice.judgedNotes.size, 0);

  const hit = practice.noteOn(NOTES, { pitch: 60, beat: 0, mode: "practice" });
  assert.equal(hit.type, "hit");
  assert.equal(practice.stats.hits, 1);
  assert.ok(practice.judgedNotes.has("n1"), "a judged note is not judged twice");

  const extra = practice.noteOn(NOTES, { pitch: 61, beat: 0, mode: "practice" });
  assert.equal(extra.type, "extra");
  assert.equal(practice.stats.extras, 1);
  assert.equal(practice.stats.hits, 1);
}

{
  // A note whose window has passed is a miss, and only counted once.
  const practice = createPracticeSession({ storage: createStorage() });
  const missed = practice.missesAt(NOTES, 4);
  assert.deepEqual(missed.map((note) => note.id), ["n1", "n2"]);
  assert.equal(practice.stats.misses, 2);
  assert.deepEqual(practice.missesAt(NOTES, 4), []);
  assert.equal(practice.stats.misses, 2);
  assert.deepEqual(practice.noteErrors().missedNoteIds.sort(), ["n1", "n2"]);
}

{
  // A new attempt starts clean, and the old judgements are gone with it.
  const practice = createPracticeSession({ storage: createStorage() });
  practice.noteOn(NOTES, { pitch: 60, beat: 0, mode: "practice" });
  const firstEvaluation = practice.evaluation;
  practice.beginAttempt();
  assert.notEqual(practice.evaluation, firstEvaluation);
  assert.deepEqual(practice.stats, { hits: 0, misses: 0, extras: 0 });
  assert.equal(practice.judgedNotes.size, 0);
  assert.deepEqual(practice.noteErrors().missedNoteIds, []);
}

{
  // Seeking inside an attempt forgets what was judged without ending it.
  const practice = createPracticeSession({ storage: createStorage() });
  practice.noteOn(NOTES, { pitch: 60, beat: 0, mode: "practice" });
  const evaluation = practice.evaluation;
  practice.clearJudged();
  assert.equal(practice.judgedNotes.size, 0);
  assert.equal(practice.evaluation, evaluation, "the same attempt continues");
  assert.equal(
    practice.noteOn(NOTES, { pitch: 60, beat: 0, mode: "practice" }).type,
    "hit",
    "so the same note can be played again",
  );
}

// --- the summary ----------------------------------------------------------

{
  const practice = createPracticeSession({ storage: createStorage() });
  practice.noteOn(NOTES, { pitch: 60, beat: 0, mode: "practice" });
  practice.noteOn(NOTES, { pitch: 62, beat: 1, mode: "practice" });
  const summary = practice.summarize(2, 100);
  assert.equal(summary.accuracy, 100);
  assert.ok(typeof summary.message === "string" && summary.message.length > 0);
  assert.ok(Number.isFinite(summary.nextTempoPercent));
}

// --- the record is keyed on the document's identity (D2) -----------------

{
  const storage = createStorage();
  const practice = createPracticeSession({ storage });

  assert.equal(practice.progressKey, null);
  assert.deepEqual(practice.progress, { version: 1, chunks: {} });

  assert.equal(practice.useDocument({ song: SONG, arrangement: ARRANGEMENT, identity: identity() }), true);
  const key = practice.progressKey;
  assert.ok(key, "a loaded document has a progress key");
  assert.equal(
    practice.useDocument({ song: SONG, arrangement: ARRANGEMENT, identity: identity() }),
    false,
    "the same identity is the same record",
  );

  practice.recordResult({
    chunkId: "chunk-1",
    summary: practice.summarize(2, 100),
    tempoPercent: 100,
    identity: identity(),
  });
  assert.equal(practice.progress.chunks["chunk-1"].attempts, 1);
  assert.ok(storage.map.has(STORAGE_PREFIX + key), "the attempt is written under that key");

  // Another hand mode is another record: the attempt above must not show up.
  assert.equal(
    practice.useDocument({ song: SONG, arrangement: ARRANGEMENT, identity: identity({ handMode: "right" }) }),
    true,
  );
  assert.notEqual(practice.progressKey, key);
  assert.deepEqual(practice.progress.chunks, {}, "a different identity starts empty");

  // Back to the first identity: the record is read from storage again.
  practice.useDocument({ song: SONG, arrangement: ARRANGEMENT, identity: identity() });
  assert.equal(practice.progressKey, key);
  assert.equal(practice.progress.chunks["chunk-1"].attempts, 1);
}

{
  // A restored project carries its own record, which is adopted under the new
  // key instead of being read back from storage.
  const storage = createStorage();
  const practice = createPracticeSession({ storage });
  const restored = { version: 1, chunks: { "chunk-1": { attempts: 5, bestAccuracy: 90 } } };
  practice.useDocument({ song: SONG, arrangement: ARRANGEMENT, identity: identity(), progress: restored });
  assert.equal(practice.progress, restored);
  assert.ok(practice.progressKey);
  assert.equal(storage.map.size, 0, "adopting a record does not write it back on its own");
}

{
  // No document, no key — and nothing is written.
  const storage = createStorage();
  const practice = createPracticeSession({ storage });
  practice.useDocument({ song: null, arrangement: null, identity: identity() });
  assert.equal(practice.progressKey, null);
  assert.equal(practice.clearProgress(), false);
  practice.recordResult({
    chunkId: "chunk-1",
    summary: practice.summarize(2, 100),
    tempoPercent: 100,
    identity: identity(),
  });
  assert.equal(storage.map.size, 0, "an attempt with nowhere to go is not saved");
  assert.equal(practice.progress.chunks["chunk-1"].attempts, 1, "but it is still counted in memory");
}

{
  // Resetting progress clears the record and the stored copy with it.
  const storage = createStorage();
  const practice = createPracticeSession({ storage });
  practice.useDocument({ song: SONG, arrangement: ARRANGEMENT, identity: identity() });
  practice.recordResult({
    chunkId: "chunk-1",
    summary: practice.summarize(2, 100),
    tempoPercent: 100,
    identity: identity(),
  });
  assert.equal(practice.clearProgress(), true);
  assert.deepEqual(practice.progress.chunks, {});
  const stored = JSON.parse(storage.map.get(STORAGE_PREFIX + practice.progressKey));
  assert.deepEqual(stored.chunks, {}, "the stored record is cleared too");
}

{
  // A session with no storage keeps its record in memory and never throws.
  const practice = createPracticeSession({ storage: null });
  practice.useDocument({ song: SONG, arrangement: ARRANGEMENT, identity: identity() });
  practice.recordResult({
    chunkId: "chunk-1",
    summary: practice.summarize(2, 100),
    tempoPercent: 100,
    identity: identity(),
  });
  assert.equal(practice.progress.chunks["chunk-1"].attempts, 1);
  assert.equal(practice.clearProgress(), true);
}

{
  // A run through the whole piece credits every fragment played from its first
  // note to its last, and counts as one attempt.
  const storage = createStorage();
  const practice = createPracticeSession({ storage });
  practice.useDocument({ song: SONG, arrangement: ARRANGEMENT, identity: identity() });
  const notes = [0, 1, 4, 5, 8].map((startBeat, index) => ({ id: `r${index}`, pitch: 60 + index, startBeat, durationBeats: 1 }));
  const chunks = [
    { id: "first", startBeat: 0, endBeat: 4 },
    { id: "second", startBeat: 4, endBeat: 8 },
    { id: "third", startBeat: 8, endBeat: 12 },
    { id: "silent", startBeat: 12, endBeat: 16 },
  ];
  practice.beginAttempt();
  for (const note of [notes[0], notes[1], notes[2]]) {
    practice.noteOn(notes, { pitch: note.pitch, beat: note.startBeat, mode: "practice" });
  }
  practice.missesAt(notes, 7);
  const passed = practice.passedChunks(notes, chunks);
  assert.deepEqual(passed.map(({ chunkId, hits, misses }) => [chunkId, hits, misses]), [["first", 2, 0], ["second", 1, 1]]);

  practice.recordResult({ chunkId: "__full__", summary: { accuracy: 60, hits: 3, misses: 1, extras: 0 }, tempoPercent: 100 });
  for (const { chunkId, hits, misses, noteIds } of passed) {
    practice.recordResult({ chunkId, summary: { accuracy: 100, hits, misses, extras: 0 }, tempoPercent: 100, within: noteIds });
  }
  assert.equal(attemptCount(practice.progress), 1, "one sitting, one attempt");
  assert.equal(practice.progress.chunks.first.mastered, true);
  assert.deepEqual(Object.keys(practice.progress.chunks.second.problemNotes).sort(), ["r2", "r3"]);
  assert.ok(!("r3" in practice.progress.chunks.first.problemNotes), "another fragment's mistake stays there");
}

console.log("Practice session tests passed.");
