import assert from "node:assert/strict";
import { createDemoMidi } from "../apps/web/src/demo-song.js";
import { parseMidi } from "../apps/web/src/midi.js";

const bytes = createDemoMidi();
const song = parseMidi(bytes.buffer, "demo.mid");

assert.equal(song.title, "demo");
assert.equal(song.tracks.length, 3);
assert.equal(song.notes.length, 20);
assert.equal(song.tempoEvents[0].bpm, 96);

console.log("Demo song tests passed.");

