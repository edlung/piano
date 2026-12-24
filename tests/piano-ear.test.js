import assert from "node:assert/strict";
import { createPianoEar } from "../apps/web/src/piano-ear.js";

const RATE = 48000;

/** A repeatable stand-in for Math.random. */
function dice(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

/** Add one struck string: overtones that run a little sharp and die away, and the knock of the hammer. */
function strike(sound, atSec, pitch, { loud = 0.12, holdSec = 0.5, cents = 0 } = {}) {
  const root = 440 * 2 ** ((pitch - 69) / 12 + cents / 1200);
  const from = Math.round(atSec * RATE);
  const random = dice(pitch * 97 + from);
  const stiff = 0.0002 * 2 ** ((pitch - 45) / 9.5);
  for (let h = 1; h <= 10; h += 1) {
    const hz = root * h * Math.sqrt(1 + stiff * h * h);
    if (hz > 6000) break;
    const phase = random() * 2 * Math.PI;
    for (let i = from; i < sound.length; i += 1) {
      const t = (i - from) / RATE;
      const damped = t > holdSec ? Math.exp(-(t - holdSec) * 18) : 1;
      if (damped < 1e-3) break;
      sound[i] += loud * 0.72 ** (h - 1) * Math.min(1, t / 0.003) * Math.exp(-t * (1.2 + h * 0.5)) * damped
        * Math.sin(2 * Math.PI * hz * t + phase);
    }
  }
  for (let i = from; i < Math.min(sound.length, from + RATE * 0.02); i += 1) {
    sound[i] += (random() - 0.5) * loud * 0.25 * (1 - (i - from) / (RATE * 0.02));
  }
}

function room(seconds, noise = 0.0006) {
  const random = dice(7);
  return Float32Array.from({ length: Math.round(seconds * RATE) }, () => (random() * 2 - 1) * noise);
}

/** Let the ear hear it the way the microphone hands it over: block by block. */
function hear(sound, dueAt = () => [], startsAt = 100) {
  const ear = createPianoEar({ sampleRate: RATE });
  const strikes = [];
  for (let i = 0; i + 1024 <= sound.length; i += 1024) {
    ear.listen(sound.subarray(i, i + 1024), startsAt + i / RATE, dueAt, (one) => strikes.push(one));
  }
  return { ear, strikes: strikes.map((one) => ({ ...one, time: one.time - startsAt })) };
}

const due = (...pitches) => () => pitches.map((pitch) => ({ pitch, offsetSec: 0, open: true }));
const sorted = (list) => [...list].sort((a, b) => a - b);

// One key: when it was struck and that it was the right one.
{
  const sound = room(1.6);
  strike(sound, 0.6, 60);
  const { strikes } = hear(sound, due(60));
  assert.equal(strikes.length, 1, "one strike, and the damper is not another");
  assert.deepEqual(strikes[0].hits, [60]);
  assert.equal(strikes[0].wrong, null);
  assert.ok(Math.abs(strikes[0].time - 0.6) < 0.03, `heard at ${strikes[0].time}`);
}

// A chord is one strike with all of its notes.
{
  const sound = room(1.6);
  for (const pitch of [48, 64, 67]) strike(sound, 0.6, pitch);
  const { strikes } = hear(sound, due(48, 64, 67));
  assert.equal(strikes.length, 1);
  assert.deepEqual(sorted(strikes[0].hits), [48, 64, 67]);
}

// The neighbour of the right key is a wrong key, and is named.
for (const slip of [61, 62, 59]) {
  const sound = room(1.6);
  strike(sound, 0.6, slip);
  const { strikes } = hear(sound, due(60));
  assert.deepEqual(strikes[0].hits, [], `${slip} instead of 60 must not count`);
  assert.equal(strikes[0].wrong, slip);
}

// The hand sits an octave off: most overtones are the same, the key is not.
for (const [asked, played] of [[60, 72], [60, 48], [72, 60], [67, 79]]) {
  const sound = room(1.6);
  strike(sound, 0.6, played);
  assert.deepEqual(hear(sound, due(asked)).strikes[0].hits, [], `${played} instead of ${asked}`);
}

// The room alone plays nothing, loud or quiet.
for (const noise of [0, 0.0006, 0.01]) {
  assert.equal(hear(room(3, noise), due(60)).strikes.length, 0, `noise of ${noise}`);
}

// The metronome ticks above everything the ear listens to.
{
  const sound = room(3);
  for (const at of [0.7, 1.3, 1.9]) {
    for (let i = 0; i < RATE * 0.05; i += 1) {
      const t = i / RATE;
      sound[Math.round(at * RATE) + i] += 0.2 * Math.min(1, t / 0.002) * Math.exp(-t * 90) * Math.sin(2 * Math.PI * 7200 * t);
    }
  }
  assert.equal(hear(sound, due(60)).strikes.length, 0);
}

// The same key again and again: every strike counts, though the string still rings.
{
  const sound = room(3);
  for (const at of [0.6, 1.1, 1.6, 2.1]) strike(sound, at, 64, { holdSec: 0.42 });
  const { strikes } = hear(sound, due(64));
  assert.equal(strikes.length, 4);
  assert.ok(strikes.every((one) => one.hits.includes(64)));
}

// What was played already is told apart from what still waits.
{
  const sound = room(1.6);
  strike(sound, 0.6, 60);
  const { strikes } = hear(sound, () => [{ pitch: 60, offsetSec: 0, open: false }]);
  assert.deepEqual(strikes[0].hits, []);
  assert.deepEqual(strikes[0].again, [60]);
  assert.equal(strikes[0].wrong, null, "a repeated right key is not a wrong one");
}

// A home piano a third of a semitone flat is understood, and it is known how flat.
{
  const tune = [60, 64, 67, 72, 67, 64, 62, 65];
  const sound = room(tune.length * 0.5 + 1);
  tune.forEach((pitch, i) => strike(sound, 0.5 + i * 0.5, pitch, { cents: -30, holdSec: 0.4 }));
  const { ear, strikes } = hear(sound, due(60, 62, 64, 65, 67, 72));
  // The first notes teach it the tuning.
  tune.slice(2).forEach((pitch, i) => {
    const at = 0.5 + (i + 2) * 0.5;
    assert.ok(strikes.some((one) => Math.abs(one.time - at) < 0.05 && one.hits.includes(pitch)), `note ${i + 2}`);
  });
  assert.ok(Math.abs(ear.tuningCents + 30) < 5, `${ear.tuningCents} cents`);
}

// With nothing due the surest key is named: that is how the check of the microphone works.
{
  const sound = room(1.6);
  strike(sound, 0.6, 69);
  assert.equal(hear(sound).strikes[0].wrong, 69);
}

console.log("Piano ear tests passed.");
