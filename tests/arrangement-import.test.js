import assert from "node:assert/strict";
import { parseArrangementFile } from "../apps/web/src/arrangement-import.js";

const parsed = parseArrangementFile(JSON.stringify({
  song: {
    title: "Saved",
    sourceType: "audio",
    format: "audio-job",
    ticksPerBeat: 960,
    durationBeats: 8,
    tempoEvents: [{ beat: 0, bpm: 90 }],
    chords: [{ root: "C", quality: "maj", startBeat: 0, durationBeats: 4, confidence: 1, source: "manual" }],
  },
  arrangement: {
    level: "beginner",
    rightHand: [{ pitch: 60, startBeat: 0, durationBeats: 1 }],
    leftHand: [{ pitch: 48, startBeat: 0, durationBeats: 2 }],
    practiceChunks: [{ id: "chunk-1", name: "1", startBeat: 0, endBeat: 8 }],
  },
}));

assert.equal(parsed.song.title, "Saved");
assert.equal(parsed.song.sourceType, "audio");
assert.equal(parsed.song.format, "audio-job");
assert.equal(parsed.song.ticksPerBeat, 960);
assert.equal(parsed.song.tracks.length, 2);
assert.equal(parsed.arrangement.rightHand[0].id, "right-1");
assert.equal(parsed.arrangement.leftHand[0].hand, "left");
assert.equal(parsed.harmony.chords.length, 1);
assert.equal(parsed.harmony.chords[0].confidence, 1);
assert.equal(parsed.harmony.chords[0].source, "manual");

assert.throws(() => parseArrangementFile("{}"), /exported arrangement/);

console.log("Arrangement import tests passed.");
