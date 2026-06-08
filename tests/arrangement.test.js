import assert from "node:assert/strict";
import { createFaithfulArrangement } from "../apps/web/src/arrangement.js";

const arrangement = createFaithfulArrangement({
  title: "Direct notes",
  durationBeats: 4,
  timeSignature: { numerator: 4, denominator: 4 },
  tempoEvents: [{ beat: 0, bpm: 120 }],
  tracks: [{ name: "Piano", role: "piano", notes: [] }],
  notes: [
    { id: "low", pitch: 48, startBeat: 0, durationBeats: 1.75, velocity: 51, hand: "left" },
    { id: "short", pitch: 64, startBeat: 0.125, durationBeats: 0.0625, velocity: 96, hand: "right" },
    { id: "long", pitch: 67, startBeat: 0.25, durationBeats: 2.375, velocity: 72, hand: "right" },
  ],
});

assert.equal(arrangement.level, "faithful");
assert.deepEqual(arrangement.leftHand.map((event) => event.id), ["low"]);
assert.deepEqual(arrangement.rightHand.map((event) => event.durationBeats), [0.0625, 2.375]);
assert.deepEqual(arrangement.rightHand.map((event) => event.velocity), [96, 72]);
assert.equal(arrangement.practiceChunks.length, 1);
assert.equal(arrangement.summary.leftHandSource, "notes");
assert.equal(arrangement.summary.handSplitStrategy, "track-role + onset voice split");

const contextualArrangement = createFaithfulArrangement({
  title: "Contextual hands",
  durationBeats: 4,
  timeSignature: { numerator: 4, denominator: 4 },
  tempoEvents: [{ beat: 0, bpm: 120 }],
  tracks: [
    { name: "Lead", role: "melody", notes: [] },
    { name: "Bass", role: "bass", notes: [] },
  ],
  notes: [
    { id: "melody-b3", pitch: 59, startBeat: 0, durationBeats: 1, velocity: 82, trackRole: "melody" },
    { id: "bass-c3", pitch: 48, startBeat: 0, durationBeats: 1, velocity: 76, trackRole: "bass" },
    { id: "chord-g3", pitch: 55, startBeat: 2, durationBeats: 1, velocity: 70 },
    { id: "chord-c4", pitch: 60, startBeat: 2, durationBeats: 1, velocity: 70 },
    { id: "chord-e4", pitch: 64, startBeat: 2, durationBeats: 1, velocity: 70 },
    { id: "kick", pitch: 36, startBeat: 3, durationBeats: 0.25, velocity: 100, channel: 9 },
  ],
});

assert.deepEqual(contextualArrangement.leftHand.map((event) => event.id), ["bass-c3", "chord-g3"]);
assert.deepEqual(contextualArrangement.rightHand.map((event) => event.id), ["melody-b3", "chord-c4", "chord-e4"]);

const bassTrackArrangement = createFaithfulArrangement({
  title: "Bass track",
  durationBeats: 8,
  timeSignature: { numerator: 4, denominator: 4 },
  tempoEvents: [{ beat: 0, bpm: 100 }],
  tracks: [
    {
      name: "Bass Guitar",
      role: "bass",
      notes: [],
    },
  ],
  notes: [
    { id: "b1", pitch: 43, startBeat: 0, durationBeats: 1, velocity: 72, trackName: "Bass Guitar" },
    { id: "b2", pitch: 47, startBeat: 1, durationBeats: 1, velocity: 72, trackName: "Bass Guitar" },
    { id: "b3", pitch: 52, startBeat: 2, durationBeats: 1, velocity: 72, trackName: "Bass Guitar" },
    { id: "b4", pitch: 57, startBeat: 3, durationBeats: 1, velocity: 72, trackName: "Bass Guitar" },
    { id: "b5", pitch: 60, startBeat: 4, durationBeats: 1, velocity: 72, trackName: "Bass Guitar" },
  ],
});

assert.deepEqual(bassTrackArrangement.leftHand.map((event) => event.id), ["b1", "b2", "b3", "b4", "b5"]);
assert.equal(bassTrackArrangement.rightHand.length, 0);

console.log("Faithful arrangement tests passed.");
