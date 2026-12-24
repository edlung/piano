import assert from "node:assert/strict";
import { createMicrophone, microphoneTrouble } from "../apps/web/src/microphone.js";

// A browser with a microphone, as far as the module needs one.
const before = Object.fromEntries(
  ["navigator", "AudioWorkletNode"].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
);
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

/** @type {() => Promise<any>} */
let answer;
const asked = [];
const taps = [];
define("navigator", { mediaDevices: { getUserMedia: (wish) => (asked.push(wish), answer()) } });
define("AudioWorkletNode", class {
  constructor(context) {
    this.context = context;
    this.port = { onmessage: null };
    this.connected = true;
    taps.push(this);
  }
  connect(to) { return to; }
  disconnect() { this.connected = false; }
});

function fakeContext() {
  const context = /** @type {any} */ ({ sampleRate: 48000, destination: {}, modules: 0 });
  context.audioWorklet = { addModule: async () => { context.modules += 1; } };
  context.createMediaStreamSource = () => ({ context, connect: (to) => to, disconnect() {} });
  return context;
}

function fakeStream(latency) {
  const track = { onended: null, stopped: false, stop() { this.stopped = true; }, getSettings: () => ({ latency }) };
  return { track, getTracks: () => [track], getAudioTracks: () => [track] };
}

function setUp(latency) {
  const audio = { context: fakeContext(), resume: async () => {} };
  const stream = fakeStream(latency);
  answer = async () => stream;
  const heard = { strikes: [], levels: [], lost: 0 };
  const microphone = createMicrophone({
    audio,
    dueAt: () => [],
    onStrike: (strike) => heard.strikes.push(strike),
    onLevel: (level) => heard.levels.push(level),
    onLost: () => { heard.lost += 1; },
  });
  return { audio, stream, microphone, heard };
}

try {
  // On and off again; the browser's speech helpers are declined.
  {
    const { audio, stream, microphone, heard } = setUp(0.01);
    assert.equal(microphone.on, false);
    assert.equal(microphone.tuningCents, 0);
    await microphone.start();
    assert.equal(microphone.on, true);
    assert.equal(microphone.latencySec, 0.01);
    const wish = asked.at(-1).audio;
    assert.deepEqual([wish.echoCancellation, wish.noiseSuppression, wish.autoGainControl], [false, false, false]);

    const tap = taps.at(-1);
    tap.port.onmessage({ data: { samples: Float32Array.of(0, -0.5, 0.25), time: 1 } });
    assert.deepEqual(heard.levels, [0.5]);

    await microphone.start();
    assert.equal(taps.length, 1, "switched on already");

    microphone.stop();
    assert.equal(microphone.on, false);
    assert.equal(stream.track.stopped, true, "the browser's recording light goes out");
    assert.equal(tap.connected, false);
    tap.port.onmessage({ data: { samples: Float32Array.of(1), time: 2 } });
    assert.equal(heard.levels.length, 1, "a block still on its way is not listened to");

    await microphone.start();
    assert.equal(audio.context.modules, 1, "the tap is loaded once per audio context");

    // After a sleep the app may have a new audio context: the old tap is of no use.
    audio.context = fakeContext();
    await microphone.start();
    assert.equal(taps.at(-1).context, audio.context);
    microphone.stop();
  }

  // Unknown or absurd delays fall back to the usual one.
  for (const latency of [undefined, 0, 3]) {
    const { microphone } = setUp(latency);
    await microphone.start();
    assert.equal(microphone.latencySec, 0.02);
    microphone.stop();
  }

  // Switched off while the browser was still asking for permission.
  {
    const { stream, microphone } = setUp();
    let allow = () => {};
    answer = () => new Promise((resolve) => { allow = () => resolve(stream); });
    const starting = microphone.start();
    microphone.stop();
    allow();
    await assert.rejects(starting, { name: "AbortError" });
    assert.equal(microphone.on, false);
    assert.equal(stream.track.stopped, true);
  }

  // Refused, and then allowed after all.
  {
    const { stream, microphone } = setUp();
    answer = async () => { throw new DOMException("no", "NotAllowedError"); };
    await assert.rejects(microphone.start(), { name: "NotAllowedError" });
    assert.equal(microphone.on, false);
    answer = async () => stream;
    await microphone.start();
    assert.equal(microphone.on, true);

    // Unplugged.
    stream.track.onended();
    assert.equal(microphone.on, false);
  }

  // Being unplugged is reported, being switched off is not.
  {
    const { stream, microphone, heard } = setUp();
    await microphone.start();
    stream.track.onended();
    assert.equal(heard.lost, 1);
    await microphone.start();
    microphone.stop();
    assert.equal(stream.track.onended, null);
    assert.equal(heard.lost, 1);
  }

  // Too old a browser, or an address without https.
  {
    const { microphone } = setUp();
    define("navigator", {});
    await assert.rejects(microphone.start(), { name: "NotSupportedError" });
  }
} finally {
  for (const [name, descriptor] of Object.entries(before)) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
}

// Every trouble comes with something to do about it.
assert.match(microphoneTrouble({ name: "NotAllowedError" }), /Разрешите/);
assert.match(microphoneTrouble({ name: "NotFoundError" }), /не найден/);
assert.match(microphoneTrouble({ name: "NotReadableError" }), /занят/);
assert.match(microphoneTrouble({ name: "NotSupportedError" }), /https/);
assert.match(microphoneTrouble({ name: "OddError", message: "odd" }), /odd/);
assert.match(microphoneTrouble({}), /неизвестная ошибка/);

console.log("Microphone tests passed.");
