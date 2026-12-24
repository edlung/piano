// The bench: pieces, a player who slips, a room and a small microphone.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EXAMPLES } from "../../apps/web/src/examples.js";
import { parseMidi } from "../../apps/web/src/midi.js";

/** Where instruments.py put the keys. */
const KEYS = process.env.PIANO_KEYS;
if (!KEYS) throw new Error("Set PIANO_KEYS to the folder instruments.py wrote to");
export const INSTRUMENTS = ["salamander", "timgm", "neothesia", "salamander_loud"].filter((name) => existsSync(join(KEYS, `${name}.i16`)));
export const SR = 48000, KEYLEN = 144000;
const cache = {};
export function instrument(name) {
  if (!cache[name]) { const b = readFileSync(join(KEYS, `${name}.i16`)); cache[name] = new Int16Array(b.buffer, b.byteOffset, b.length / 2); }
  return cache[name];
}
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());

/** score: [{id,pitch,startBeat,durationBeats}], bpm; returns {score(with .sec), played:[{pitch,sec,dur,vel,kind,noteId}]} */
export function perform(score, bpm, { seed = 1, miss = 0.06, wrong = 0.06, jitter = 0.02, spread = 0.008, pedal = false, lead = 1, slips = [1, -1, 2, -2, 12, -12] } = {}) {
  const r = rng(seed), spb = 60 / bpm, played = [], fate = new Map();
  const slip = new Map();
  for (const n of score) {
    const key = n.startBeat.toFixed(3); if (!slip.has(key)) slip.set(key, gauss(r) * jitter);
    const sec = lead + n.startBeat * spb + slip.get(key) + gauss(r) * spread;
    const dur = pedal ? Math.min(3, (Math.floor(n.startBeat / 4) * 4 + 4 - n.startBeat) * spb) : n.durationBeats * spb * 0.92;
    const vel = Math.max(0.25, Math.min(1, 0.6 + 0.13 * gauss(r)));
    const luck = r();
    if (luck < miss) { fate.set(n.id, "missed"); continue; }
    if (luck < miss + wrong) {
      const by = slips[Math.floor(r() * slips.length)];
      const p = Math.max(21, Math.min(108, n.pitch + by));
      // The slip may land on a key that is due anyway.
      const clash = score.some((o) => o !== n && Math.abs(o.startBeat - n.startBeat) * spb < 0.7 && o.pitch === p);
      if (!clash) { fate.set(n.id, "wrong"); played.push({ pitch: p, sec, dur, vel, kind: "wrong", noteId: n.id }); continue; }
    }
    fate.set(n.id, "played"); played.push({ pitch: n.pitch, sec, dur, vel, kind: "right", noteId: n.id });
  }
  played.sort((a, b) => a.sec - b.sec);
  return { score: score.map((n) => ({ ...n, sec: lead + n.startBeat * spb })), played, fate, spb, lead };
}

export function render(played, name, { detune = 0, noise = 0.0008, room = 0.25, mic = true, gain = 0.25, seed = 9 } = {}) {
  const inst = instrument(name), r = rng(seed);
  const end = Math.max(1, ...played.map((p) => p.sec)) + 1.6;
  const out = new Float32Array(Math.ceil(end * SR)), ratio = 2 ** (detune / 1200);
  for (const p of played) {
    const base = (p.pitch - 21) * KEYLEN, at = Math.round(p.sec * SR), hold = p.dur * SR, g = p.vel ** 1.6 / 32768;
    for (let i = 0; i < KEYLEN / ratio - 2 && at + i < out.length; i++) {
      const pos = i * ratio, k = pos | 0, f = pos - k;
      let v = inst[base + k] * (1 - f) + inst[base + k + 1] * f;
      if (i > hold) { const d = Math.exp(-(i - hold) / (0.06 * SR)); if (d < 0.001) break; v *= d; }
      out[at + i] += v * g;
    }
  }
  if (room) { // four combs and an allpass: a living room
    const wet = new Float32Array(out.length);
    for (const [d, fb] of [[1687, .78], [1931, .76], [2053, .75], [2251, .73]]) { const buf = new Float32Array(d); let j = 0, lp = 0;
      for (let i = 0; i < out.length; i++) { const y = buf[j]; lp = lp * 0.4 + y * 0.6; buf[j] = out[i] + lp * fb; j = (j + 1) % d; wet[i] += y * 0.25; } }
    for (let i = 0; i < out.length; i++) out[i] += wet[i] * room;
  }
  if (mic) { // a laptop: little bass, a bump at 1.8 kHz
    const biquad = (b0, b1, b2, a1, a2) => { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < out.length; i++) { const x = out[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y; } };
    { const w = 2 * Math.PI * 180 / SR, c = Math.cos(w), al = Math.sin(w) / 1.41, a0 = 1 + al; biquad((1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, -2 * c / a0, (1 - al) / a0); }
    { const A = 10 ** (7 / 40), w = 2 * Math.PI * 1800 / SR, c = Math.cos(w), al = Math.sin(w) / 3, a0 = 1 + al / A; biquad((1 + al * A) / a0, -2 * c / a0, (1 - al * A) / a0, -2 * c / a0, (1 - al / A) / a0); }
  }
  let peak = 0; for (const v of out) peak = Math.max(peak, Math.abs(v));
  let pink = 0; for (let i = 0; i < out.length; i++) { pink = pink * 0.96 + (r() * 2 - 1) * 0.28; out[i] = out[i] / (peak || 1) * gain + pink * noise * 2 + (r() * 2 - 1) * noise; }
  return out;
}

export function pieces() {
  const list = [];
  for (const ex of EXAMPLES) { const m = ex.createMidi(); const song = parseMidi(m.buffer.slice(m.byteOffset, m.byteOffset + m.byteLength), ex.title + ".mid");
    const notes = song.notes.map((n, i) => ({ id: "n" + i, pitch: n.pitch, startBeat: n.startBeat, durationBeats: n.durationBeats })).filter((n) => n.startBeat < 40);
    list.push({ id: ex.id, bpm: song.tempoEvents[0].bpm, notes }); }
  // Two-handed textures nobody wrote: chords over broken chords, in every key.
  for (let s = 0; s < 3; s++) { const r = rng(100 + s), notes = []; let id = 0; const scale = [0, 2, 4, 5, 7, 9, 11], root = Math.floor(r() * 12);
    const deg = (d, oct) => 12 * (oct + 1) + root + scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
    for (let bar = 0; bar < 8; bar++) { const h = [0, 3, 4, 5, 1, 4][Math.floor(r() * 6)];
      for (let q = 0; q < 8; q++) notes.push({ id: "r" + id++, pitch: deg(h + [0, 4, 7, 9][Math.floor(r() * 4)], 2), startBeat: bar * 4 + q / 2, durationBeats: 0.5 });
      for (let q = 0; q < 4; q++) { const top = h + Math.floor(r() * 5), size = 1 + Math.floor(r() * 3); const set = new Set(); for (let k = 0; k < size; k++) set.add(deg(top + 2 * k, 4)); for (const pitch of set) notes.push({ id: "r" + id++, pitch, startBeat: bar * 4 + q, durationBeats: 1 }); } }
    list.push({ id: "texture" + s, bpm: [80, 100, 120][s], notes: notes.sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch) }); }
  return list;
}
export function* blocks(pcm, size = 1024) { for (let i = 0; i + size <= pcm.length; i += size) yield [pcm.subarray(i, i + size), i / SR]; }
