/**
 * Unit tests for scheduled voices and voice cancellation (D3).
 *
 * The AudioContext is mocked, but the mock records the times every node was
 * started and stopped at, which is what the transport contract is about:
 * notes are scheduled at an absolute audio time, pending voices are cancelled
 * before they sound, and sounding voices are released within ~50 ms.
 */

import assert from "node:assert/strict";
import { AudioEngine } from "../apps/web/src/audio-engine.js";

// ---------------------------------------------------------------------------
// Recording mock
// ---------------------------------------------------------------------------

class MockParam {
  constructor(value = 1) {
    this.value = value;
    this.calls = [];
  }
  setValueAtTime(value, time) {
    this.calls.push(["set", value, time]);
    this.value = value;
    return this;
  }
  exponentialRampToValueAtTime(value, time) {
    this.calls.push(["ramp", value, time]);
    return this;
  }
  cancelScheduledValues(time) {
    this.calls.push(["cancel", time]);
    return this;
  }
}

class MockNode {
  constructor(kind) {
    this.kind = kind;
    this.started = [];
    this.stopped = [];
    this.gain = new MockParam(1);
    this.frequency = new MockParam(440);
    this.detune = new MockParam(0);
    this.playbackRate = new MockParam(1);
    this.Q = new MockParam(1);
    this.buffer = null;
  }
  connect(target) {
    return target ?? new MockNode("chain");
  }
  start(time) {
    this.started.push(time);
  }
  stop(time) {
    this.stopped.push(time);
  }
}

class MockAudioContext {
  constructor() {
    this.state = "running";
    this.sampleRate = 44100;
    this.currentTime = 0;
    this.destination = new MockNode("destination");
    this.created = [];
  }
  _make(kind) {
    const node = new MockNode(kind);
    this.created.push(node);
    return node;
  }
  createBufferSource() {
    return this._make("bufferSource");
  }
  createGain() {
    return this._make("gain");
  }
  createOscillator() {
    return this._make("oscillator");
  }
  createBiquadFilter() {
    return this._make("filter");
  }
  createBuffer(channels, length) {
    return { getChannelData: () => new Float32Array(length ?? 100) };
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
}

/** @type {any} */
let context = null;
globalThis.window = /** @type {any} */ ({
  get AudioContext() {
    return MockAudioContext;
  },
  webkitAudioContext: undefined,
  location: { href: "http://localhost:4173/apps/web/" },
});
// Sample loading always fails here: the point is that playback still works.
globalThis.fetch = /** @type {any} */ (async () => ({ ok: false, status: 503 }));

function freshEngine({ withSamples = false } = {}) {
  const engine = new AudioEngine();
  context = engine._ensureContext();
  if (withSamples) {
    engine.samples = new Map([
      [60, [{ pitch: 60, velocityLayer: 7, buffer: { duration: 1.5 } }]],
    ]);
    engine.velocityRanges = [];
  }
  return engine;
}

// ---------------------------------------------------------------------------
// A note is scheduled at its audio time, not at "now"
// ---------------------------------------------------------------------------

{
  const engine = freshEngine({ withSamples: true });
  context.currentTime = 10;

  const voice = engine.scheduleNoteAt(60, {
    startTime: 10.5,
    durationSec: 0.4,
    velocity: 80,
    generation: 7,
  });

  assert.ok(voice, "a voice handle is returned");
  assert.equal(voice.generation, 7);
  assert.equal(voice.startTime, 10.5);
  assert.deepEqual(voice.sources[0].started, [10.5], "the source starts at the scheduled time");
  assert.ok(voice.stopTime > 10.5);
  assert.equal(engine.activeVoiceCount(), 1);
  assert.equal(engine.activeVoiceCount({ generation: 7 }), 1);
  assert.equal(engine.activeVoiceCount({ generation: 8 }), 0);

  // A start time in the past is clamped to now instead of being dropped.
  const late = engine.scheduleNoteAt(60, { startTime: 9, durationSec: 0.2, generation: 7 });
  assert.equal(late.startTime, 10);
}

// ---------------------------------------------------------------------------
// Note-on does not wait for the network
// ---------------------------------------------------------------------------

{
  const engine = freshEngine();           // no decoded samples at all
  context.currentTime = 2;

  const voice = engine.scheduleNoteAt(64, { durationSec: 0.3, velocity: 90, generation: 1 });
  assert.ok(voice, "the synth fallback sounds without any await");
  assert.equal(voice.startTime, 2);
  assert.ok(voice.sources.length > 1, "the synth voice owns its oscillators");
  for (const source of voice.sources) {
    assert.deepEqual(source.started, [2]);
  }

  // playNote keeps working as a promise-returning API for live input.
  const played = engine.playNote(64, 0.2, 70);
  assert.ok(typeof played.then === "function");
  assert.equal(engine.activeVoiceCount(), 2);
}

// ---------------------------------------------------------------------------
// Pending voices are cancelled, sounding voices are released within ~50 ms
// ---------------------------------------------------------------------------

{
  const engine = freshEngine({ withSamples: true });
  context.currentTime = 1;

  const sounding = engine.scheduleNoteAt(60, { startTime: 1, durationSec: 2, generation: 3 });
  const pending = engine.scheduleNoteAt(60, { startTime: 1.4, durationSec: 2, generation: 3 });
  assert.equal(engine.activeVoiceCount({ generation: 3 }), 2);

  context.currentTime = 1.1;   // the first note is sounding, the second is not
  const result = engine.releaseVoices({ generation: 3, releaseSec: 0.05 });

  assert.deepEqual(result, { released: 1, cancelled: 1 });
  assert.equal(engine.activeVoiceCount(), 0, "released voices leave the registry");

  // The pending voice is stopped at the current time: it never sounds.
  assert.deepEqual(pending.sources[0].stopped.at(-1), 1.1);

  // The sounding voice ramps to silence within the release window and stops.
  const ramps = sounding.gain.gain.calls.filter(([kind]) => kind === "ramp");
  const release = ramps.at(-1);
  assert.equal(release[1], 0.0001);
  assert.ok(release[2] <= 1.1 + 0.05 + 1e-9, `release ends at ${release[2]}, within 50 ms`);
  assert.ok(sounding.gain.gain.calls.some(([kind]) => kind === "cancel"), "old automation is cancelled");
  assert.ok(sounding.sources[0].stopped.at(-1) <= 1.1 + 0.06 + 1e-9);
}

// ---------------------------------------------------------------------------
// Only the matching generation is released
// ---------------------------------------------------------------------------

{
  const engine = freshEngine({ withSamples: true });
  context.currentTime = 0;

  engine.scheduleNoteAt(60, { startTime: 0, durationSec: 1, generation: 1 });
  engine.scheduleNoteAt(60, { startTime: 0, durationSec: 1, generation: 2 });
  engine.scheduleNoteAt(60, { startTime: 0, durationSec: 1, generation: 2 });

  assert.equal(engine.releaseVoices({ generation: 1 }).released, 1);
  assert.equal(engine.activeVoiceCount({ generation: 2 }), 2);

  // A seek releases everything except what the new generation scheduled.
  engine.scheduleNoteAt(60, { startTime: 0, durationSec: 1, generation: 5 });
  const kept = engine.releaseVoices({ exceptGeneration: 5 });
  assert.equal(kept.released, 2);
  assert.equal(engine.activeVoiceCount(), 1);
  assert.equal(engine.activeVoiceCount({ generation: 5 }), 1);

  // With no filter every voice goes.
  engine.releaseVoices();
  assert.equal(engine.activeVoiceCount(), 0);
}

// ---------------------------------------------------------------------------
// Finished voices do not pile up
// ---------------------------------------------------------------------------

{
  const engine = freshEngine({ withSamples: true });
  context.currentTime = 0;
  for (let index = 0; index < 20; index += 1) {
    engine.scheduleNoteAt(60, { startTime: index * 0.1, durationSec: 0.1, generation: 1 });
  }
  assert.equal(engine.activeVoiceCount(), 20);

  context.currentTime = 60;   // everything has long finished
  assert.equal(engine.activeVoiceCount(), 0, "voices are pruned once they are done");
  assert.equal(engine.voices.size, 0);
}

// Without an AudioContext nothing throws and nothing is scheduled.
{
  const engine = new AudioEngine();
  const previous = globalThis.window;
  globalThis.window = /** @type {any} */ ({ AudioContext: undefined, webkitAudioContext: undefined });
  assert.equal(engine.scheduleNoteAt(60, { durationSec: 1 }), null);
  assert.deepEqual(engine.releaseVoices(), { released: 0, cancelled: 0 });
  globalThis.window = previous;
}


// ---------------------------------------------------------------------------
// A loop repeat drops pending notes but lets sounding ones ring out
// ---------------------------------------------------------------------------

{
  const engine = freshEngine({ withSamples: true });
  context.currentTime = 0;

  const sounding = engine.scheduleNoteAt(60, { startTime: 0, durationSec: 4, generation: 1 });
  engine.scheduleNoteAt(60, { startTime: 0.6, durationSec: 1, generation: 1 });

  context.currentTime = 0.3;
  const result = engine.releaseVoices({ pendingOnly: true });

  assert.deepEqual(result, { released: 0, cancelled: 1 });
  assert.equal(engine.activeVoiceCount(), 1, "the sounding voice stays");
  // No release ramp was applied to the voice that is still sounding.
  assert.equal(sounding.gain.gain.calls.some(([kind]) => kind === "cancel"), false);
}

console.log("Audio voice tests passed.");
