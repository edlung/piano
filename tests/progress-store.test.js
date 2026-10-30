import assert from "node:assert/strict";
import {
  chunkLabel,
  loadProgress,
  makeProgressKey,
  recordAttempt,
  saveProgress,
  summarizeProgress,
} from "../apps/web/src/progress-store.js";

const storage = new MemoryStorage();
const song = { title: "My Song!" };
const arrangement = { level: "beginner", options: { leftHandStyle: "root_notes" } };
const key = makeProgressKey(song, arrangement);
const chunks = [{ id: "chunk-1", name: "1: 0-16" }, { id: "chunk-2", name: "2: 16-32" }];

assert.equal(key, "my-song:beginner:root_notes");

let progress = loadProgress(storage, key);
assert.deepEqual(summarizeProgress(progress, chunks), { mastered: 0, total: 2, attempts: 0, percent: 0 });

progress = recordAttempt(progress, "chunk-1", { accuracy: 82, hits: 8, misses: 2, extras: 1 }, 65);
assert.equal(progress.chunks["chunk-1"].mastered, false);
assert.equal(chunkLabel(chunks[0], progress), "1: 0-16 · 82%");

progress = recordAttempt(progress, "chunk-1", { accuracy: 92, hits: 9, misses: 1, extras: 0 }, 70);
assert.equal(progress.chunks["chunk-1"].mastered, true);
assert.equal(chunkLabel(chunks[0], progress), "✓ 1: 0-16");
assert.deepEqual(summarizeProgress(progress, chunks), { mastered: 1, total: 2, attempts: 2, percent: 50 });

saveProgress(storage, key, progress);
assert.equal(loadProgress(storage, key).chunks["chunk-1"].bestAccuracy, 92);


// ---------------------------------------------------------------------------
// Progress identity (D2): document, revision, chunk, hands, transpose, mode
// ---------------------------------------------------------------------------

const identity = {
  documentId: "doc-9f2",
  revision: 3,
  handMode: "right",
  transposeSemitones: -2,
  evaluationMode: "wait",
};
const identityKey = makeProgressKey(song, arrangement, identity);

assert.equal(identityKey, "doc=doc-9f2:rev=3:beginner:root_notes:hands=right:tr=-2:mode=wait");
// Every dimension changes the record.
assert.notEqual(identityKey, makeProgressKey(song, arrangement, { ...identity, revision: 4 }));
assert.notEqual(identityKey, makeProgressKey(song, arrangement, { ...identity, handMode: "both" }));
assert.notEqual(identityKey, makeProgressKey(song, arrangement, { ...identity, transposeSemitones: 0 }));
assert.notEqual(identityKey, makeProgressKey(song, arrangement, { ...identity, evaluationMode: "practice" }));
assert.notEqual(identityKey, makeProgressKey(song, arrangement, { ...identity, documentId: "doc-other" }));
// Tempo is attempt metadata, not identity: it is not in the key.
assert.equal(identityKey.includes("tempo"), false);
// Missing parts fall back to defaults rather than "undefined".
assert.equal(
  makeProgressKey(song, arrangement, { documentId: "doc-1" }),
  "doc=doc-1:rev=0:beginner:root_notes:hands=both:tr=0:mode=practice",
);

// A record stores the identity it belongs to.
let identified = recordAttempt(
  loadProgress(storage, identityKey),
  "chunk-1",
  { accuracy: 71, hits: 7, misses: 3, extras: 0 },
  80,
  null,
  identity,
);
assert.deepEqual(identified.identity, identity);
assert.equal(identified.chunks["chunk-1"].lastAttempt.tempoPercent, 80);
saveProgress(storage, identityKey, identified);
assert.deepEqual(loadProgress(storage, identityKey).identity, identity);
// Two different identities never share a record.
assert.equal(loadProgress(storage, makeProgressKey(song, arrangement, { ...identity, revision: 4 })).chunks["chunk-1"], undefined);

console.log("Progress store tests passed.");

function MemoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
}

