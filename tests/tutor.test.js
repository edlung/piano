import assert from "node:assert/strict";
import { buildTutorPlan, nextTutorChunk, tutorMessage } from "../apps/web/src/tutor.js";

const chunks = [
  { id: "a", name: "A" },
  { id: "b", name: "B" },
  { id: "c", name: "C" },
];
const progress = {
  chunks: {
    a: { attempts: 2, bestAccuracy: 92, mastered: true },
    b: { attempts: 3, bestAccuracy: 52, mastered: false },
    c: { attempts: 0, bestAccuracy: 0, mastered: false },
  },
};

const plan = buildTutorPlan(chunks, progress);
assert.deepEqual(plan.map((item) => item.chunkId), ["b", "c"]);
assert.equal(nextTutorChunk(chunks, progress).chunkId, "b");
assert.match(tutorMessage(chunks, progress), /трудное место/);
assert.match(tutorMessage([{ id: "a", name: "A" }], { chunks: { a: { mastered: true } } }), /Все фрагменты/);
assert.match(tutorMessage([{ id: "a", name: "A" }], { chunks: { a: { mastered: true, bestTempoPercent: 100 } } }), /выучена/);

console.log("Tutor plan tests passed.");

