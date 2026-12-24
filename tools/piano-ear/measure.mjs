// How much of a performance the ear gets right, judged by the app's own evaluator.
//   PIANO_KEYS=DIR node tools/piano-ear/measure.mjs LANE [SEED]     (LANE 0 or 1: half of the scenes each)
import { createEvaluationSession, judgeNoteOn } from "../../apps/web/src/live-evaluator.js";
import { createPianoEar } from "../../apps/web/src/piano-ear.js";
import { INSTRUMENTS, SR, blocks, perform, pieces, render } from "./scene.mjs";

const lane = +process.argv[2], base = +(process.argv[3] || 500); const list = pieces(); const insts = INSTRUMENTS; let k = 0; const rows = [];
let cpu = 0, secs = 0, worst = 0;
for (const inst of insts) for (const p of list) { k++; if (k % 2 !== lane) continue; const seed = base + k * 11;
  const perf = perform(p.notes, p.bpm, { seed, miss: 0.08, wrong: 0.08, jitter: 0.03, spread: 0.01, pedal: k % 3 === 1 });
  const pcm = render(perf.played, inst, { detune: (k * 17) % 61 - 30, noise: [0.0004, 0.002][(k >> 1) % 2], room: [0.15, 0.4][(k >> 2) % 2], mic: k % 4 !== 0, seed });
  const ear = createPianoEar({ sampleRate: SR }), ev = createEvaluationSession(); const notes = [...p.notes].sort((a, b) => a.startBeat - b.startBeat); const extras = []; const errs = [];
  const beatOf = (t) => (t - perf.lead) / perf.spb;
  const dueAt = (t) => notes.filter((n) => Math.abs(n.startBeat - beatOf(t)) <= 0.45).map((n) => ({ pitch: n.pitch, offsetSec: (n.startBeat - beatOf(t)) * perf.spb, open: !ev.judgedNoteIds.has(n.id) }));
  for (const [b, t] of blocks(pcm)) { const got = []; const t0 = performance.now(); ear.listen(b, t, dueAt, (strike) => got.push(strike)); const d = performance.now() - t0; cpu += d; worst = Math.max(worst, d);
    for (const s of got) { for (const pitch of s.hits) { const r = judgeNoteOn(ev, notes, { pitch, beat: beatOf(s.time) }); if (r.type === "hit") errs.push(s.time - perf.lead - r.note.startBeat * perf.spb); } if (s.wrong !== null) extras.push([s.time, s.wrong]); } } secs += pcm.length / SR;
  const c = { piece: p.id, inst, pedal: k % 3 === 1, played: 0, heard: 0, missed: 0, missedOk: 0, wrong: 0, wrongOk: 0, octave: 0, octaveOk: 0, wrongSeen: 0, falseWrong: 0 };
  for (const n of notes) { const f = perf.fate.get(n.id), h = ev.judgedNoteIds.has(n.id); if (f === "played") { c.played++; c.heard += h; } else if (f === "missed") { c.missed++; c.missedOk += h; } else if (perf.played.some((q) => q.noteId === n.id && Math.abs(q.pitch - n.pitch) === 12)) { c.octave++; c.octaveOk += h; } else { c.wrong++; c.wrongOk += h; } }
  for (const [t, q] of extras) { if (perf.played.some((n) => n.kind === "wrong" && n.pitch === q && Math.abs(n.sec - t) < 0.07)) c.wrongSeen++; else { c.falseWrong++; } }
  rows.push(c); }
const sum = (a, key) => a.reduce((x, r) => x + r[key], 0), pct = (a, x, y) => `${(100 * sum(a, x) / Math.max(1, sum(a, y))).toFixed(1)}%`;
const line = (tag, a) => a.length && console.log(tag.padEnd(16), "right heard", pct(a, "heard", "played"), "of", sum(a, "played"), "| skipped credited", pct(a, "missedOk", "missed"), "of", sum(a, "missed"), "| slip credited", pct(a, "wrongOk", "wrong"), "of", sum(a, "wrong"), "| octave slip credited", pct(a, "octaveOk", "octave"), "of", sum(a, "octave"), "| slips named", `${(100 * sum(a, "wrongSeen") / Math.max(1, sum(a, "wrong") + sum(a, "octave"))).toFixed(1)}%`, "| false alarms", sum(a, "falseWrong"));
line("all", rows); for (const i of insts) line(i, rows.filter((r) => r.inst === i)); for (const p of list) line(p.id, rows.filter((r) => r.piece === p.id)); line("pedal", rows.filter((r) => r.pedal)); line("dry", rows.filter((r) => !r.pedal));
console.log("cpu", (cpu / secs / 10).toFixed(1) + "%", "worst block ms", worst.toFixed(1));
