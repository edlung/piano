// One key is due and another is struck, an octave (or a twelfth…) away: how
// often is the wrong one taken for the right one?
//   PIANO_KEYS=DIR node tools/piano-ear/octave.mjs LANE     (LANE 0 or 1: half of the pianos each)
import { createPianoEar } from "../../apps/web/src/piano-ear.js";
import { INSTRUMENTS, SR, blocks, render } from "./scene.mjs";

const STEPS = [0, 12, -12, 19, 24, 7, 1];
const table = Object.fromEntries(STEPS.map((step) => [step, { credited: 0, named: 0, all: 0 }]));
for (const inst of INSTRUMENTS.filter((_, i) => i % 2 === Number(process.argv[2]))) {
  for (const step of STEPS) {
    for (let due = 41; due <= 81; due += 4) {
      const played = [{ pitch: due + step, sec: 0.6, vel: 0.6, dur: 0.6 }];
      const pcm = render(played, inst, { detune: 0, noise: 0.0008, room: 0.25, mic: due % 8 === 1, seed: due * 7 + step });
      const ear = createPianoEar({ sampleRate: SR });
      const cell = table[step];
      let hit = false;
      let named = false;
      for (const [block, time] of blocks(pcm)) {
        ear.listen(block, time, () => [{ pitch: due, offsetSec: 0, open: true }], (strike) => {
          hit ||= strike.hits.length > 0;
          named ||= strike.wrong === due + step;
        });
      }
      cell.all += 1;
      cell.credited += hit;
      cell.named += named;
    }
  }
}
for (const step of STEPS) {
  const { credited, named, all } = table[step];
  console.log(`${step >= 0 ? "+" : ""}${step}`.padEnd(5), `credited ${credited}/${all}`.padEnd(18), step ? `named ${named}/${all}` : "");
}
