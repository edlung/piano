const DEFAULT_REQUIRED_SAMPLES = 8;
const DEFAULT_ACCEPTANCE_BEATS = 0.5;
const DEFAULT_MAX_LATENCY_MS = 250;
const DEFAULT_KEY = "piano-trainer:latency:v1";
let storageKey=DEFAULT_KEY;
export function selectLatencyRoute(id){storageKey=id?"piano:latency:21:"+id:DEFAULT_KEY;}

/**
 * The delay measured on this device.  It describes the speakers and the
 * keyboard in front of the player, so it stays here and is not synchronised.
 *
 * @param {Pick<Storage, "getItem">} storage
 */
export function loadLatencyMs(storage) {
  try {
    return clampLatency(JSON.parse(storage.getItem(storageKey) ?? "0"));
  } catch {
    return 0;  // no storage, or a damaged value
  }
}

/**
 * @param {Pick<Storage, "setItem">} storage
 * @param {number} latencyMs
 */
export function saveLatencyMs(storage, latencyMs) {
  try {
    storage.setItem(storageKey, JSON.stringify(clampLatency(latencyMs)));
  } catch {
    // The correction still works until the page is closed.
  }
}

export function createLatencyProfile(options = {}) {
  return {
    active: false,
    latencyMs: clampLatency(options.latencyMs ?? 0, options.maxLatencyMs),
    samples: [],
    requiredSamples: options.requiredSamples ?? DEFAULT_REQUIRED_SAMPLES,
    acceptanceBeats: options.acceptanceBeats ?? DEFAULT_ACCEPTANCE_BEATS,
    maxLatencyMs: options.maxLatencyMs ?? DEFAULT_MAX_LATENCY_MS,
  };
}

export function startLatencyCalibration(profile) {
  return {
    ...profile,
    active: true,
    samples: [],
  };
}

export function cancelLatencyCalibration(profile) {
  return {
    ...profile,
    active: false,
    samples: [],
  };
}

export function nearestCalibrationBeat(beat) {
  return Math.round(Number(beat));
}

export function recordLatencyTap(profile, beat, secondsPerBeat) {
  if (!profile.active || secondsPerBeat <= 0) {
    return { profile, accepted: false, done: false };
  }

  const expectedBeat = nearestCalibrationBeat(beat);
  const offsetBeats = Number(beat) - expectedBeat;
  if (Math.abs(offsetBeats) > profile.acceptanceBeats) {
    return { profile, accepted: false, done: false, expectedBeat, offsetBeats };
  }

  const sampleMs = offsetBeats * secondsPerBeat * 1000;
  const samples = [...profile.samples, sampleMs].slice(-profile.requiredSamples);
  const done = samples.length >= profile.requiredSamples;
  const latencyMs = done ? clampLatency(median(samples), profile.maxLatencyMs) : profile.latencyMs;

  return {
    profile: {
      ...profile,
      active: !done,
      samples: done ? [] : samples,
      latencyMs,
    },
    accepted: true,
    done,
    expectedBeat,
    offsetBeats,
    sampleMs,
  };
}

export function applyLatencyCorrection(beat, latencyMs, secondsPerBeat) {
  if (!secondsPerBeat || secondsPerBeat <= 0) {
    return beat;
  }
  return Number(beat) - (Number(latencyMs) / 1000) / secondsPerBeat;
}

export function latencyProgress(profile) {
  return {
    active: profile.active,
    collected: profile.samples.length,
    required: profile.requiredSamples,
    latencyMs: profile.latencyMs,
  };
}

export function formatLatencyMs(latencyMs) {
  const rounded = Math.round(Number(latencyMs) || 0);
  return rounded > 0 ? `+${rounded} мс` : `${rounded} мс`;
}

function median(values) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function clampLatency(value, maxLatencyMs = DEFAULT_MAX_LATENCY_MS) {
  return Math.max(-maxLatencyMs, Math.min(maxLatencyMs, Number(value) || 0));
}
