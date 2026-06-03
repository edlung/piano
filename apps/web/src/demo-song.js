import { writeArrangementMidi } from "./midi-writer.js";

export function createDemoMidi() {
  const song = {
    title: "Beginner Demo",
    ticksPerBeat: 480,
    timeSignature: { numerator: 4, denominator: 4 },
    tempoEvents: [{ beat: 0, bpm: 96 }],
  };
  const arrangement = {
    rightHand: [
      note("rh-1", 60, 0, 1),
      note("rh-2", 62, 1, 1),
      note("rh-3", 64, 2, 1),
      note("rh-4", 67, 3, 1),
      note("rh-5", 65, 4, 1),
      note("rh-6", 64, 5, 1),
      note("rh-7", 62, 6, 1),
      note("rh-8", 60, 7, 1),
      note("rh-9", 67, 8, 1),
      note("rh-10", 69, 9, 1),
      note("rh-11", 71, 10, 1),
      note("rh-12", 72, 11, 1),
      note("rh-13", 72, 12, 1),
      note("rh-14", 71, 13, 1),
      note("rh-15", 69, 14, 1),
      note("rh-16", 67, 15, 1),
    ],
    leftHand: [
      note("lh-1", 48, 0, 2),
      note("lh-2", 53, 4, 2),
      note("lh-3", 55, 8, 2),
      note("lh-4", 48, 12, 2),
    ],
  };
  return writeArrangementMidi(song, arrangement);
}

function note(id, pitch, startBeat, durationBeats) {
  return {
    id,
    pitch,
    startBeat,
    durationBeats,
    velocity: 76,
    source: "demo",
  };
}

