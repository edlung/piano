// The clues for every key that was due or might have been struck, with what
// really happened, for fit.py.
//   PIANO_KEYS=DIR node tools/piano-ear/collect.mjs LANE OUT_DIR     (LANE 0 or 1)
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPianoEar } from "../../apps/web/src/piano-ear.js";
import { INSTRUMENTS, SR, blocks, perform, pieces, render } from "./scene.mjs";

const out = process.argv[3]; const lane = +process.argv[2]; const list = pieces(); const rows = [], extra = [], ring = [];
const insts = INSTRUMENTS; let k = 0;
for (const inst of insts) for (const [i, p] of list.entries()) { k++; if (k % 2 !== lane) continue; const seed = k * 7 + 1;
  const perf = perform(p.notes, p.bpm, { seed, miss: 0.12, wrong: 0.14, pedal: k % 3 === 0 }); const detune = (k * 13) % 61 - 30; const pcm = render(perf.played, inst, { detune, noise: [0.0004, 0.002][(k >> 1) % 2], room: [0.15, 0.4][(k >> 2) % 2], mic: k % 4 !== 0, seed });
  const heard = []; const ear = createPianoEar({ sampleRate: SR, onSound: (sound, time) => heard.push({ sound, time }) }); const done = new Set();
  const near = (t) => perf.score.filter((n) => Math.abs(n.sec - t) < 0.45 * perf.spb);
  for (const [b, t] of blocks(pcm)) { ear.listen(b, t, () => [], () => {}); for (const s of heard.splice(0)) {
    const real = perf.played.filter((n) => Math.abs(n.sec - s.time) < 0.06); if (!real.length) continue; const set = new Set(real.map((n) => n.pitch));
    // Notes already heard are no longer asked for.
    const open = near(s.time).filter((n) => !done.has(n.id)); const due = [...new Set(open.map((n) => n.pitch))]; const all = [...new Set(near(s.time).map((n) => n.pitch))];
    for (const q of due) rows.push([insts.indexOf(inst), +set.has(q), q, +ear.ringing(s.sound, q), ...ear.clues(s.sound, q, all)]);
    for (let q = 24; q <= 100; q++) if (!all.includes(q)) { const c = ear.clues(s.sound, q, all); if (set.has(q) || c[0] > 0.7 && c[1] > 0.2) extra.push([insts.indexOf(inst), +set.has(q), q, +ear.ringing(s.sound, q), ...c]); }
    for (const n of near(s.time)) if (Math.abs(n.sec - s.time) <= 0.12 && ear.ringing(s.sound, n.pitch)) ring.push([insts.indexOf(inst), +set.has(n.pitch), n.pitch, 0, ...ear.clues(s.sound, n.pitch, all)]);
    for (const n of real) if (n.kind === "right") done.add(n.noteId); } } }
for (const [name, list] of Object.entries({ due: rows, wrong: extra, ringing: ring })) writeFileSync(join(out, `${name}${lane}.json`), JSON.stringify(list));
