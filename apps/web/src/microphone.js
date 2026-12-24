/**
 * The microphone as an instrument: an acoustic piano has no cable, so the app
 * listens to it.
 *
 * This module only opens the microphone and hands its sound, block by block, to
 * the ear (piano-ear.js).  Every block carries the time it was taken on the
 * audio clock — the clock the music runs on — so a busy page may work on it late
 * without the player seeming late.  Nothing is recorded and nothing leaves the
 * page: a block is forgotten as soon as it has been listened to.
 *
 * @module microphone
 */

import { createPianoEar } from "./piano-ear.js";

/** Runs on the audio thread: collects samples and passes them on, 21 ms at a time. */
const TAP = `
class PianoTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(1024);
    this.filled = 0;
    this.time = 0;
  }
  process([input]) {
    const channel = input[0];
    if (channel) {
      if (this.filled === 0) this.time = currentTime;
      this.samples.set(channel, this.filled);
      this.filled += channel.length;
      if (this.filled >= this.samples.length) {
        this.port.postMessage({ samples: this.samples, time: this.time }, [this.samples.buffer]);
        this.samples = new Float32Array(1024);
        this.filled = 0;
      }
    }
    return true;
  }
}
registerProcessor("piano-tap", PianoTap);
`;

/** From the air to the audio clock, where the browser does not say. */
const USUAL_INPUT_LATENCY_SEC = 0.02;

/** Audio contexts that know the tap already. */
const prepared = new WeakSet();

async function prepare(context) {
  if (prepared.has(context)) return;
  const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
  try {
    await context.audioWorklet.addModule(url);
    prepared.add(context);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * @param {object} deps
 * @param {{resume: () => Promise<void>, context: AudioContext|null}} deps.audio the app's own sound: both share one clock
 * @param {(time: number) => import('./piano-ear.js').Due[]} deps.dueAt
 * @param {(strike: import('./piano-ear.js').Strike) => void} deps.onStrike
 * @param {(level: number) => void} [deps.onLevel] how loud it is, 0…1, about 47 times a second
 * @param {() => void} [deps.onLost] the microphone was unplugged or taken away
 */
export function createMicrophone({ audio, dueAt, onStrike, onLevel, onLost }) {
  /** @type {MediaStream|null} */
  let stream = null;
  /** @type {AudioNode[]} */
  let nodes = [];
  /** @type {ReturnType<typeof createPianoEar>|null} */
  let ear = null;
  /** @type {Promise<void>|null} */
  let opening = null;
  /** Switched off again while the browser was still asking? */
  let wanted = false;

  function close() {
    for (const node of nodes) node.disconnect();
    nodes = [];
    ear = null;
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    stream = null;
  }

  async function open() {
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode !== "function") {
      throw new DOMException("No microphone access in this browser or at this address", "NotSupportedError");
    }
    const awake = audio.resume();
    // Everything that makes speech clearer makes a piano worse.
    const media = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    try {
      await awake;
      const { context } = audio;
      await prepare(context);
      if (!wanted) throw new DOMException("Switched off meanwhile", "AbortError");
      const source = context.createMediaStreamSource(media);
      const tap = new AudioWorkletNode(context, "piano-tap", {
        channelCount: 1, channelCountMode: "explicit", numberOfOutputs: 1, outputChannelCount: [1],
      });
      const listener = createPianoEar({ sampleRate: context.sampleRate });
      tap.port.onmessage = ({ data }) => {
        if (ear !== listener) return;
        if (onLevel) {
          let peak = 0;
          for (const sample of data.samples) peak = Math.max(peak, Math.abs(sample));
          onLevel(peak);
        }
        listener.listen(data.samples, data.time, dueAt, onStrike);
      };
      // The tap is silent, but only what leads to the speakers is kept running.
      source.connect(tap).connect(context.destination);
      nodes = [source, tap];
      ear = listener;
      stream = media;
      for (const track of media.getTracks()) {
        track.onended = () => {
          close();
          onLost?.();
        };
      }
    } catch (error) {
      for (const track of media.getTracks()) track.stop();
      throw error;
    }
  }

  return {
    get on() { return stream !== null; },

    /** Its own delay, part of every strike's time. */
    get latencySec() {
      const { latency } = /** @type {{latency?: number}} */ (stream?.getAudioTracks()[0]?.getSettings() ?? {});
      return latency > 0 && latency < 0.5 ? latency : USUAL_INPUT_LATENCY_SEC;
    },

    /** How far the piano is from concert pitch, in cents; 0 until it is known. */
    get tuningCents() { return ear?.tuningCents ?? 0; },

    /** Open the microphone; rejects with the browser's own error. */
    async start() {
      // The audio context may have been replaced since, after a sleep.
      if (stream && nodes[0]?.context === audio.context) return;
      wanted = true;
      if (!opening) close();
      opening ??= open().finally(() => { opening = null; });
      await opening;
    },

    stop() {
      wanted = false;
      close();
    },
  };
}

/**
 * Why the microphone did not open, and what to do about it.
 * @param {{name?: string, message?: string}} error
 */
export function microphoneTrouble(error) {
  switch (error?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Браузер не дал доступ к микрофону. Разрешите его в настройках сайта — значок слева от адреса — и попробуйте снова.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "Микрофон не найден. Подключите его или откройте приложение на телефоне либо ноутбуке.";
    case "NotReadableError":
    case "AbortError":
      return "Микрофон занят другой программой. Закройте её и попробуйте снова.";
    case "NotSupportedError":
      return "Здесь микрофон недоступен. Откройте приложение в свежем браузере по адресу, который начинается с https.";
    default:
      return `Не получилось включить микрофон: ${error?.message || "неизвестная ошибка"}.`;
  }
}
