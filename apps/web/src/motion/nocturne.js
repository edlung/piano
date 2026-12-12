import { writeArrangementMidi } from "../midi-writer.js";

// The free study from the prototype goes through the same MIDI path as imports.
function createMidi() {
  const rightHand = [],
    leftHand = [];
  const voice =
    (bar, notes) =>
    (offset, keys, durationBeats, intensity = 0.74) => {
      const startBeat = bar * 4 + offset;
      const phrase = (startBeat / 4) % 8;
      const dynamics = 0.74 + 0.18 * Math.sin(phrase * 0.66 - 0.7) + 0.08 * Math.cos(startBeat * 0.87);
      for (const pitch of [keys].flat()) {
        notes.push({ pitch, startBeat, durationBeats, velocity: Math.round(intensity * dynamics * 127) });
      }
    };
  for (let i = 0; i < 48; i++) {
    const bass = voice(i, leftHand),
      upper = voice(i, rightHand);
    const harmonies = [
      [48, 55, 60],
      [45, 52, 57],
      [41, 48, 57],
      [43, 50, 55],
      [45, 52, 57],
      [40, 47, 55],
      [41, 48, 57],
      [43, 50, 59],
      [48, 55, 60],
      [47, 55, 59],
      [45, 52, 60],
      [43, 50, 59],
      [48, 55, 60],
      [45, 52, 57],
      [41, 48, 57],
      [43, 50, 59],
    ];
    const melody = [
      [[67, 76], 74, 76],
      [[69, 77], 76, 74],
      [[67, 72], 69, 67],
      [[65, 71], 69, 71],
      [[64, 72], 76, 79],
      [[67, 83], 81, 79],
      [[69, 77], 76, 74],
      [[67, 74], 72, 71],
      [[67, 76], 74, 72],
      [[67, 74], 76, 79],
      [[69, 76], 72, 69],
      [[67, 71], 74, 79],
      [[67, 76], 74, 72],
      [[69, 76], 79, 81],
      [[65, 77], 76, 72],
      [[67, 74], 71, 67],
    ];
    const step = (i + (i >= 16 && i < 32 ? 4 : 0)) % 16;
    const [root, fifth, third] = harmonies[step];
    const [chord, second, last] = melody[step];
    if (i === 47) {
      bass(0, [48, 55], 3.7, 0.53);
      upper(0, [64, 67, 72], 3.75, 0.6);
    } else if (i === 12) {
      bass(0, 48, 1.72);
      bass(1.5, 55, 1.06);
      bass(2.5, 60, 0.9);
      bass(3.25, 52, 0.69);
      upper(0, 67, 1.13);
      upper(0, 76, 1.7);
      upper(1.5, 79, 0.93);
      upper(2.5, 74, 1.35);
      upper(3, 71, 0.84);
    } else if (i === 13) {
      bass(0, 45, 1.48);
      bass(1.5, 52, 1.04);
      bass(2.5, 57, 1.41);
      upper(0, 72, 1.22);
      upper(1, 76, 0.89);
      upper(2, 81, 1.13);
      upper(2.75, 69, 1.15);
      upper(3.25, 79, 0.67);
    } else {
      bass(0, root, 1.72, 0.64);
      bass(1.5, fifth, 1, 0.48);
      bass(2.5, third, 1.38, 0.51);
      upper(0, chord, 1.81);
      upper(2, second, 0.9, 0.63);
      upper(3, last, 0.88, 0.62);
      if (i >= 16 && i < 32) {
        bass(0.75, third - 12, 0.61, 0.42);
        upper(1.5, chord[1] + 2, 0.4, 0.42);
        upper(2.5, chord[0], 1.28, 0.51);
      }
    }
  }
  return writeArrangementMidi(
    { tempoEvents: [{ beat: 0, bpm: 72 }], timeSignature: { numerator: 4, denominator: 4 } },
    { rightHand, leftHand },
  );
}

/** @type {import("../examples.js").ExamplePiece} */
export const nocturne = {
  id: "clair",
  title: "Clair de Lune",
  author: "Claude Debussy",
  level: 2,
  hint: "Свободная учебная обработка по мотивам «Лунного света».",
  createMidi,
};
