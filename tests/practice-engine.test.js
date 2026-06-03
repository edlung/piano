import assert from "node:assert/strict";
import { recommendTempo, summarizePractice } from "../apps/web/src/practice-engine.js";

assert.equal(recommendTempo(70, 95, 0), 75);
assert.equal(recommendTempo(70, 60, 0), 60);
assert.equal(recommendTempo(70, 78, 1), 65);
assert.equal(recommendTempo(70, 84, 1), 70);

const strong = summarizePractice({ hits: 9, misses: 1, extras: 1 }, 10, 70);
assert.equal(strong.accuracy, 90);
assert.equal(strong.nextTempoPercent, 75);
assert.match(strong.message, /поднять темп/);

const weak = summarizePractice({ hits: 4, misses: 6, extras: 0 }, 10, 70);
assert.equal(weak.accuracy, 40);
assert.equal(weak.nextTempoPercent, 60);

console.log("Practice engine tests passed.");

