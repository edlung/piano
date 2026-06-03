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

console.log("Progress store tests passed.");

function MemoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
}

