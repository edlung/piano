import assert from "node:assert/strict";
import { createBeginnerArrangement } from "../apps/web/src/arranger.js";

const song = {
  title: "Melody only",
  durationBeats: 16,
  timeSignature: { numerator: 4, denominator: 4 },
  tempoEvents: [{ beat: 0, bpm: 100 }],
  tracks: [
    {
      name: "Lead",
      role: "melody",
      notes: [
        note(64, 0),
        note(65, 4),
        note(67, 8),
        note(72, 12),
      ],
    },
  ],
  notes: [
    note(64, 0),
    note(65, 4),
    note(67, 8),
    note(72, 12),
  ],
};

const chords = [
  chord("C", 0),
  chord("F", 4),
  chord("G", 8),
  chord("C", 12),
];

const arrangement = createBeginnerArrangement(song, {
  leftHandSource: "chords",
  leftHandStyle: "root_notes",
  chords,
});

assert.equal(arrangement.summary.leftHandSource, "chords");
assert.equal(arrangement.leftHand.length, 4);
assert.deepEqual(arrangement.leftHand.map((event) => event.pitch), [36, 41, 43, 36]);

const fifths = createBeginnerArrangement(song, {
  leftHandSource: "chords",
  leftHandStyle: "root_fifth",
  chords,
});
assert.equal(fifths.leftHand.length, 8);

console.log("Chord-guided arranger tests passed.");

function note(pitch, startBeat) {
  return { id: `${pitch}-${startBeat}`, pitch, startBeat, durationBeats: 1, velocity: 80 };
}

function chord(root, startBeat) {
  return { root, quality: "maj", startBeat, durationBeats: 4, confidence: 0.9 };
}

