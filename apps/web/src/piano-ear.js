/**
 * Hears which keys were struck on an acoustic piano.
 *
 * Nothing here transcribes music.  The app knows which notes are due, so the
 * question is a much easier one: at this strike, did *those* strings start to
 * sound?  Three steps answer it:
 *
 *   1. find the moment of a strike — many frequencies grow louder at once;
 *   2. compare the spectrum after it with the one before it, so that notes
 *      still ringing from earlier do not count as played again;
 *   3. for each key that is due, weigh the clues: are its overtones there, are
 *      they its own or lent by another key, was a neighbour struck instead.
 *
 * Pure arithmetic on samples: no Web Audio, no DOM, no clock of its own.
 *
 * @module piano-ear
 */

const LOWEST = 21;
const HIGHEST = 108;

/** Working rate: everything of use in a piano tone lies below 5 kHz. */
const TARGET_RATE = 12000;
const TOP_HZ = 5000;

const ONSET_SIZE = 512;
const ONSET_HOP = 64;
const TONE_FFT = 4096;

/** How long a strike is listened to, and the least that still tells a pitch. */
const TONE_SEC = 0.17;
const SHORTEST_TONE_SEC = 0.06;

const MAX_PARTIALS = 12;

/** Before this the ear is still getting used to the noise of the room. */
const SETTLE_SEC = 0.25;

/** Two keys struck closer together than this are one strike. */
const ONE_STRIKE_SEC = 0.05;

/** A tone may lie this far from where the overtone should be (32 cents). */
const REACH = 0.0185;

/** The quietest strike worth listening to, of a full scale of 1. */
const QUIETEST = 1.5e-4;

/**
 * How much each clue counts, in the order `clues` gives them; the last number
 * is the threshold.  Fitted on three sampled pianos played with slips, out of
 * tune, in a noisy room and through a small microphone — see
 * tools/piano-ear/README.md for how, and for how well it does.
 */
const DUE_WEIGHTS = [6.68, 2.55, -0.72, 4.4, -2.52, -3.39, -0.19, -1.57, 3.81, -0.21, 2.53, 1.72, 0.07, 3.0, -13.44];
/** For a string that was still sounding: struck again, it changes much less. */
const RINGING_WEIGHTS = [3.58, -4.05, 0.13, 1.71, -2.41, -3.91, 0.55, -2.35, 0.85, -0.73, -0.32, 17.09, 2.27, -5.59, -14.01];
const WRONG_WEIGHTS = [0.67, 1.2, 3.05, 3.73, 0.32, -2.63, 0.51, -2.6, 2.66, -2.42, 9.58, 3.09, 1.06, 6.94, -19.05];

/** A due key gets the benefit of the doubt, a wrong one has to be beyond it. */
const DUE_SCORE = 0.2;
const RINGING_SCORE = -1.3;
const WRONG_SCORE = 1.5;

/** A string still sounding is only asked about this close to its moment. */
const ON_TIME_SEC = 0.12;

/**
 * @typedef {object} Due a note the music asks for around now
 * @property {number} pitch
 * @property {number} offsetSec how far its moment lies from the strike
 * @property {boolean} open whether it still waits to be played
 */

/**
 * @typedef {object} Strike
 * @property {number} time when the keys went down, on the clock of the samples
 * @property {number[]} hits the notes waiting to be played that were heard
 * @property {number[]} again notes around that had been played already, heard once more
 * @property {number|null} wrong a key that was clearly struck and is not due
 */

/** In-place radix-2 FFT of a fixed size. */
function createFft(size) {
  const cos = new Float64Array(size / 2);
  const sin = new Float64Array(size / 2);
  for (let i = 0; i < size / 2; i += 1) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = Math.sin((2 * Math.PI * i) / size);
  }
  const reversed = new Uint32Array(size);
  const bits = Math.log2(size);
  for (let i = 0; i < size; i += 1) {
    let r = 0;
    for (let b = 0; b < bits; b += 1) {
      r = (r << 1) | ((i >> b) & 1);
    }
    reversed[i] = r;
  }
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  /**
   * Magnitudes of a windowed stretch, scaled so that a steady tone reads as
   * its amplitude whatever the length of the stretch.
   */
  return function magnitudes(samples, window, out) {
    re.fill(0);
    im.fill(0);
    let gain = 0;
    for (let i = 0; i < samples.length; i += 1) {
      re[reversed[i]] = samples[i] * window[i];
      gain += window[i];
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k += 1) {
          const c = cos[k * step];
          const s = sin[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * c + im[b] * s;
          const ti = im[b] * c - re[b] * s;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    const scale = 2 / (gain || 1);
    for (let i = 0; i < out.length; i += 1) {
      out[i] = Math.hypot(re[i], im[i]) * scale;
    }
    return out;
  };
}

const hannCache = new Map();
function hann(length) {
  let window = hannCache.get(length);
  if (!window) {
    window = new Float64Array(length);
    for (let i = 0; i < length; i += 1) {
      window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / length);
    }
    hannCache.set(length, window);
  }
  return window;
}

/** Strings are a little stiff: their overtones run sharp, most at the ends. */
function stiffness(pitch) {
  return pitch < 45 ? 0.00035 : 0.0002 * 2 ** ((pitch - 45) / 9.5);
}

/** How loud overtone `h` of a key usually is (on the square-root scale used here). */
function partialWeight(pitch, h) {
  const fall = pitch < 48 ? 0.09 : 0.09 + (pitch - 48) * 0.011;
  // Small microphones barely hear the lowest fundamentals.
  const bass = pitch < 48 && h === 1 ? 0.45 : 1;
  return Math.exp(-fall * (h - 1)) * bass;
}

/**
 * @param {object} options
 * @param {number} options.sampleRate
 * @param {(sound: object, time: number) => void} [options.onSound] the analysis
 *   behind each strike, for tools/piano-ear, which fits the weights to it
 */
export function createPianoEar({ sampleRate, onSound }) {
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
  const rate = sampleRate / factor;
  const topHz = Math.min(TOP_HZ, rate * 0.44);

  // --- down to the working rate ---------------------------------------------
  const taps = 16 * factor + 1;
  const filter = new Float64Array(taps);
  {
    const middle = (taps - 1) / 2;
    const cutoff = 0.46 / factor;
    let sum = 0;
    for (let i = 0; i < taps; i += 1) {
      const x = i - middle;
      const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
      filter[i] = sinc * (0.54 + 0.46 * Math.cos((Math.PI * x) / (middle + 1)));
      sum += filter[i];
    }
    for (let i = 0; i < taps; i += 1) filter[i] /= sum;
  }
  const tail = new Float64Array(taps);
  let tailAt = 0;
  let phase = 0;

  // --- the last seconds at that rate ----------------------------------------
  const keep = 1 << 15;
  const ring = new Float64Array(keep);
  let written = 0;
  /** Clock time of working sample 0, re-read with every block. */
  let origin = 0;

  function stretch(from, length) {
    const out = new Float64Array(length);
    for (let i = 0; i < length; i += 1) {
      const at = from + i;
      out[i] = at >= 0 && at < written && at > written - keep ? ring[at & (keep - 1)] : 0;
    }
    return out;
  }

  // --- strikes ----------------------------------------------------------------
  const onsetFft = createFft(ONSET_SIZE);
  const onsetBins = Math.ceil((topHz / rate) * ONSET_SIZE);
  const firstBin = Math.max(2, Math.floor((90 / rate) * ONSET_SIZE));
  const spectrum = new Float64Array(onsetBins + 2);
  /** @type {Float64Array[]} */
  const history = [];
  const floor = new Float64Array(onsetBins + 2);
  /** @type {number[]} */
  const flux = [];
  let frames = 0;
  let nextFrameEnd = ONSET_SIZE;
  let lastOnset = -Infinity;
  /** @type {{at: number, previous: number}[]} strikes waiting to be listened to */
  const waiting = [];

  function onsetFrame(end) {
    onsetFft(stretch(end - ONSET_SIZE, ONSET_SIZE), hann(ONSET_SIZE), spectrum);
    const level = new Float64Array(onsetBins + 2);
    const past = history[0];
    let rise = 0;
    for (let k = 0; k < level.length; k += 1) {
      const magnitude = spectrum[k];
      // The room's own noise: drops at once, creeps up slowly.
      if (frames === 0) floor[k] = magnitude;
      else if (magnitude < floor[k]) floor[k] = floor[k] * 0.9 + magnitude * 0.1;
      else floor[k] *= 1.0015;
      floor[k] = Math.max(floor[k], 2e-6);
      level[k] = Math.log(1 + magnitude / (4 * floor[k]));
    }
    if (past) {
      for (let k = firstBin; k < onsetBins; k += 1) {
        const before = Math.max(past[k - 1], past[k], past[k + 1]);
        if (level[k] > before) rise += level[k] - before;
      }
    }
    history.push(level);
    if (history.length > 4) history.shift();
    flux.push(rise / (onsetBins - firstBin));
    if (flux.length > 64) flux.shift();
    frames += 1;
    pickOnset(end);
  }

  /** A strike is the highest of nine frames, 48 ms. */
  const LOOK = 4;
  function pickOnset(end) {
    const at = flux.length - 1 - LOOK;
    if (at < LOOK) return;
    const value = flux[at];
    for (let i = at - LOOK; i <= at + LOOK; i += 1) {
      if (flux[i] > value) return;
    }
    const before = flux.slice(Math.max(0, at - 36), at - LOOK + 1).sort((a, b) => a - b);
    const usual = before[Math.floor(before.length / 2)] ?? 0;
    if (value < 0.03 + usual * 1.6) return;
    // The new sound has just reached the loud middle of the window.
    const strike = end - LOOK * ONSET_HOP - ONSET_SIZE / 2;
    if (strike < SETTLE_SEC * rate || strike - lastOnset < ONE_STRIKE_SEC * rate) return;
    waiting.push({ at: strike, previous: lastOnset });
    lastOnset = strike;
  }

  // --- pitches ----------------------------------------------------------------
  const toneFft = createFft(TONE_FFT);
  const toneBins = Math.ceil((topHz / rate) * TONE_FFT) + 4;
  const after = new Float64Array(toneBins);
  const earlier = new Float64Array(toneBins);
  const binHz = rate / TONE_FFT;

  /** Everything that sounds after the strike, and how much of it is new. */
  function toneAt(at, previous, until) {
    const length = Math.round(Math.max(SHORTEST_TONE_SEC * rate, Math.min(TONE_SEC * rate, until - at)));
    const gap = Math.round(0.004 * rate);
    toneFft(stretch(Math.round(at), length), hann(length), after);
    const room = Math.round(Math.max(SHORTEST_TONE_SEC * rate, Math.min(length, at - previous - gap)));
    toneFft(stretch(Math.round(at) - gap - room, room), hann(room), earlier);
    // A short stretch smears the tones: look a little to both sides.
    const spread = Math.max(1, Math.round((0.7 * rate) / room / binHz));
    const tones = [];
    let freshest = 0;
    let loudest = 0;
    for (let k = 2; k < toneBins - 1; k += 1) {
      const now = after[k];
      if (now <= after[k - 1] || now < after[k + 1]) continue;
      const left = Math.log(after[k - 1] + 1e-12);
      const top = Math.log(now + 1e-12);
      const right = Math.log(after[k + 1] + 1e-12);
      const shift = (left - right) / (2 * (left - 2 * top + right) || 1);
      let before = 0;
      for (let i = Math.max(0, k - spread); i <= Math.min(toneBins - 1, k + spread); i += 1) {
        before = Math.max(before, earlier[i]);
      }
      const fresh = Math.max(0, now - before);
      freshest = Math.max(freshest, fresh);
      loudest = Math.max(loudest, now);
      tones.push({ hz: (k + Math.max(-0.5, Math.min(0.5, shift))) * binHz, now, before, fresh });
    }
    return {
      // Square roots: a quiet overtone still says something.
      tones: tones.filter((tone) => tone.now > loudest * 0.003).map((tone) => ({
        hz: tone.hz,
        now: Math.sqrt(tone.now / (loudest || 1)),
        fresh: tone.fresh > freshest * 0.004 ? Math.sqrt(tone.fresh / freshest) : 0,
        rang: Math.min(1, tone.before / tone.now),
      })),
      freshest,
      loudest,
      slack: (0.22 * rate) / length,
    };
  }

  // --- tuning -----------------------------------------------------------------
  // Few pianos at home are at concert pitch.  Where the loud tones fall between
  // the notes of the scale shows by how much this one is off.
  let leanX = 0;
  let leanY = 0;
  let leanAll = 0;

  function learnTuning({ tones }) {
    leanX *= 0.97;
    leanY *= 0.97;
    leanAll *= 0.97;
    for (const { hz, fresh } of tones) {
      if (hz < 150 || hz > 1600 || fresh < 0.3) continue;
      const angle = 2 * Math.PI * 12 * Math.log2(hz / 440);
      leanX += fresh * Math.cos(angle);
      leanY += fresh * Math.sin(angle);
      leanAll += fresh;
    }
  }

  function tuningCents() {
    if (leanAll < 4 || Math.hypot(leanX, leanY) < 0.5 * leanAll) return 0;
    return (Math.atan2(leanY, leanX) / (2 * Math.PI)) * 100;
  }

  // --- clues ------------------------------------------------------------------
  const ladders = new Map();
  let ladderTuning = 0;

  /** Where the overtones of a key lie on this piano, and how loud they usually are. */
  function ladder(pitch) {
    let own = ladders.get(pitch);
    if (!own) {
      own = [];
      const root = 440 * 2 ** ((pitch - 69) / 12 + ladderTuning / 1200);
      for (let h = 1; h <= MAX_PARTIALS; h += 1) {
        const hz = root * h * Math.sqrt(1 + stiffness(pitch) * h * h);
        if (hz > topHz) break;
        own.push({ h, hz, weight: partialWeight(pitch, h) });
      }
      ladders.set(pitch, own);
    }
    return own;
  }

  /** The tone heard at each overtone of a key, if there is one. */
  function match(sound, pitch) {
    sound.matches ??= new Map();
    let found = sound.matches.get(pitch);
    if (!found) {
      const { tones } = sound;
      let from = 0;
      found = ladder(pitch).map((partial) => {
        const limit = Math.max(partial.hz * REACH, sound.slack);
        while (from < tones.length && tones[from].hz < partial.hz - limit) from += 1;
        const best = { fresh: null, heard: null };
        let nearFresh = limit;
        let nearHeard = limit;
        for (let i = from; i < tones.length && tones[i].hz <= partial.hz + limit; i += 1) {
          const distance = Math.abs(tones[i].hz - partial.hz);
          if (distance < nearHeard) {
            nearHeard = distance;
            best.heard = tones[i];
          }
          if (tones[i].fresh > 0 && distance < nearFresh) {
            nearFresh = distance;
            best.fresh = tones[i];
          }
        }
        return { ...partial, fresh: best.fresh?.fresh ?? 0, now: best.heard?.now ?? 0, rang: best.heard?.rang ?? 0 };
      });
      sound.matches.set(pitch, found);
    }
    return found;
  }

  const base = (own) => Math.max(own[0]?.fresh ?? 0, own[1]?.fresh ?? 0);
  const covered = (own, key) => share(own, (partial) => (partial[key] > 0 ? 1 : 0));

  /**
   * What speaks for and against a key having been struck, in the order of
   * DUE_WEIGHTS.  `others` are the keys that may have been struck with it.
   */
  function clues(sound, pitch, others) {
    const own = match(sound, pitch);
    const rivals = others
      .filter((other) => other !== pitch)
      .map((other) => match(sound, other))
      .filter((rival) => covered(rival, "fresh") > 0.6 && base(rival) > 0.05);
    // A lower key lends all of these overtones, but brings some of its own too.
    const known = [own, ...others.map((other) => match(sound, other))];
    const foreign = (step) => {
      if (others.includes(pitch - step) || pitch - step < LOWEST) return 0;
      return mean(match(sound, pitch - step).slice(0, 7).filter((theirs) => (
        !known.some((key) => key.some((partial) => Math.abs(partial.hz - theirs.hz) < partial.hz * 0.02)))), (partial) => partial.fresh);
    };
    const octaveBelow = foreign(12);
    const farBelow = Math.max(foreign(19), foreign(24), foreign(28));
    const below = Math.max(octaveBelow, farBelow);

    let alone = 0;
    let surplus = 0;
    for (const partial of own) {
      let lent = below;
      let shared = false;
      for (const rival of rivals) {
        for (const theirs of rival) {
          if (Math.abs(theirs.hz - partial.hz) < partial.hz * 0.02) {
            shared = true;
            lent = Math.max(lent, base(rival) * theirs.weight);
          }
        }
      }
      if (!shared) alone = Math.max(alone, partial.fresh - below);
      if (partial.h <= 4) surplus += Math.max(0, partial.fresh - lent) * partial.weight;
    }
    const beside = Math.max(...[-2, -1, 1, 2].map((step) => (
      others.includes(pitch + step) ? 0 : mean(match(sound, pitch + step).slice(0, 3), (partial) => partial.fresh))));
    // The key an octave higher has every other overtone of this one, and only those.
    const odd = mean(own.filter(({ h }) => h === 1 || h === 3 || h === 5), (partial) => partial.fresh);
    const even = mean(own.filter(({ h }) => h === 2 || h === 4 || h === 6), (partial) => partial.fresh);
    const first = own.slice(0, 6);
    const bass = pitch < 48 ? 1 : 0;
    return [
      covered(own, "fresh"),
      mean(own.slice(0, 4), (partial) => partial.fresh),
      alone,
      surplus,
      beside,
      ramp(octaveBelow, 0.14, 0.28),
      farBelow,
      bass ? 0 : ramp(own[0].fresh, 0.3, 0.1),
      odd / (odd + even || 1),
      bass,
      bass * own[0].fresh,
      covered(first, "now"),
      Math.max(...first.map((partial) => partial.now)),
      Math.sqrt(sound.freshest / (sound.loudest || 1)),
    ];
  }

  /** The string was sounding already, so being struck again changed little. */
  function ringing(sound, pitch) {
    const first = match(sound, pitch).slice(0, 6);
    return covered(first, "now") >= 0.7 && share(first, (partial) => partial.rang) >= 0.6;
  }

  function score(sound, pitch, others, weights) {
    return clues(sound, pitch, others).reduce((sum, clue, i) => sum + clue * weights[i], weights[weights.length - 1]);
  }

  /**
   * Which of the due keys were struck, and whether a wrong one was.
   * @param {Due[]} due
   * @returns {{hits: number[], again: number[], wrong: number|null}}
   */
  function judge(sound, due) {
    const around = [...new Set(due.map((note) => note.pitch))];
    const hits = new Set();
    const again = new Set();
    for (const { pitch, offsetSec, open } of due) {
      const held = Math.abs(offsetSec) <= ON_TIME_SEC && ringing(sound, pitch);
      if (score(sound, pitch, around, DUE_WEIGHTS) >= DUE_SCORE
        || (held && score(sound, pitch, around, RINGING_WEIGHTS) >= RINGING_SCORE)) {
        (open ? hits : again).add(pitch);
      }
    }

    let wrong = null;
    let surest = WRONG_SCORE;
    for (let pitch = LOWEST + 3; pitch <= HIGHEST - 8; pitch += 1) {
      if (around.includes(pitch) || covered(match(sound, pitch), "fresh") < 0.7 || ringing(sound, pitch)) continue;
      const sure = score(sound, pitch, around, WRONG_WEIGHTS);
      if (sure > surest) {
        surest = sure;
        wrong = pitch;
      }
    }
    return { hits: [...hits], again: [...again].filter((pitch) => !hits.has(pitch)), wrong };
  }

  return {
    /** How far this piano is from concert pitch, once it has been heard enough. */
    get tuningCents() { return tuningCents(); },

    /**
     * Listen to the next samples.  Strikes are reported one by one: what is due
     * at the second may depend on what the first was taken for.
     * @param {Float32Array|Float64Array} samples
     * @param {number} time when the first of them sounded
     * @param {(time: number) => Due[]} dueAt what the music asks for around a moment
     * @param {(strike: Strike) => void} onStrike
     */
    listen(samples, time, dueAt, onStrike) {
      origin = time - (written * factor + phase) / sampleRate - (taps - 1) / 2 / sampleRate;
      for (let i = 0; i < samples.length; i += 1) {
        tail[tailAt] = samples[i];
        tailAt = tailAt + 1 === taps ? 0 : tailAt + 1;
        phase += 1;
        if (phase < factor) continue;
        phase = 0;
        let sum = 0;
        for (let j = 0, k = tailAt; j < taps; j += 1) {
          sum += tail[k] * filter[j];
          k = k + 1 === taps ? 0 : k + 1;
        }
        ring[written & (keep - 1)] = sum;
        written += 1;
        if (written === nextFrameEnd) {
          onsetFrame(written);
          nextFrameEnd += ONSET_HOP;
        }
      }
      while (waiting.length > 0) {
        const { at, previous } = waiting[0];
        const until = Math.min(waiting[1]?.at ?? Infinity, at + TONE_SEC * rate);
        if (written < until) break;
        waiting.shift();
        const sound = toneAt(at, previous, until);
        if (sound.loudest < QUIETEST) continue;
        learnTuning(sound);
        if (Math.abs(tuningCents() - ladderTuning) > 2) {
          ladderTuning = tuningCents();
          ladders.clear();
        }
        const when = origin + at / rate;
        onStrike({ time: when, ...judge(sound, dueAt(when)) });
        onSound?.(sound, when);
      }
    },
    clues,
    ringing,
  };
}

/** The part of a key's overtones, by weight, for which `value` holds. */
function share(partials, value) {
  let sum = 0;
  let all = 0;
  for (const partial of partials) {
    sum += partial.weight * value(partial);
    all += partial.weight;
  }
  return all > 0 ? sum / all : 0;
}

/** 0 up to `from`, 1 beyond `to`, and in between in between. */
function ramp(value, from, to) {
  return Math.max(0, Math.min(1, (value - from) / (to - from)));
}

function mean(list, value) {
  return list.length > 0 ? list.reduce((sum, item) => sum + value(item), 0) / list.length : 0;
}
