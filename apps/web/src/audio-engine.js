const PIANO_SAMPLE_MANIFEST = new URL("../assets/piano/salamander-velocity4/manifest.json", import.meta.url).href;

export class AudioEngine {
  constructor() {
    this.context = null;
    this.sampleManifestUrl = PIANO_SAMPLE_MANIFEST;
    /** @type {Map<number, {pitch:number, name:string, buffer:AudioBuffer}>} */
    this._sampleCache = new Map();
    /** @type {Promise<Array<{pitch:number, file:string, name:string}>>|null} */
    this._manifestPromise = null;
    /** @type {Set<number>} */
    this._pendingPitches = new Set();
    /** Octave radius to preload around the requested pitch */
    this._preloadRadius = 12;
  }

  resume() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!this.context) {
      this.context = new AudioContextClass();
    }
    if (this.context.state === "suspended") {
      return this.context.resume();
    }
    return Promise.resolve();
  }

  async playNote(pitch, durationSec, velocity = 72) {
    await this.resume();
    if (!this.context) return;

    // Warm the cache for the requested pitch and its neighbourhood
    this._warmCacheNear(pitch);

    const sample = this._nearestCachedSample(pitch);
    if (sample) {
      this.playSampleNote(sample, pitch, durationSec, velocity);
      return;
    }
    this.playSynthNote(pitch, durationSec, velocity);
  }

  /**
   * Find the nearest sample already in the cache.
   * Falls back to synth if none is close enough (within 6 semitones).
   */
  _nearestCachedSample(pitch) {
    let best = null;
    let bestDist = Infinity;
    for (const sample of this._sampleCache.values()) {
      const dist = Math.abs(sample.pitch - pitch);
      if (dist < bestDist) {
        bestDist = dist;
        best = sample;
      }
    }
    // Only use the sample if it's reasonably close for pitch-shifting
    return best && bestDist <= 6 ? best : null;
  }

  /**
   * Start preloading samples around `pitch` (± _preloadRadius semitones).
   * Returns immediately — samples arrive asynchronously and will be
   * available on subsequent playNote calls.
   */
  _warmCacheNear(pitch) {
    const minPitch = Math.max(21, pitch - this._preloadRadius);
    const maxPitch = Math.min(108, pitch + this._preloadRadius);

    this._loadManifest().then((manifest) => {
      const toLoad = manifest.filter(
        (n) => n.pitch >= minPitch && n.pitch <= maxPitch && !this._sampleCache.has(n.pitch) && !this._pendingPitches.has(n.pitch)
      );
      for (const note of toLoad) {
        this._pendingPitches.add(note.pitch);
        this._loadSample(note).then((sample) => {
          if (sample) {
            this._sampleCache.set(sample.pitch, sample);
          }
          this._pendingPitches.delete(note.pitch);
        });
      }
    }).catch(() => {
      // Manifest load failed — synth fallback will be used
    });
  }

  async _loadManifest() {
    if (this._manifestPromise) {
      return this._manifestPromise;
    }
    this._manifestPromise = (async () => {
      const response = await fetch(this.sampleManifestUrl);
      if (!response.ok) {
        throw new Error(`Sample manifest HTTP ${response.status}`);
      }
      return response.json().then((m) => m.notes || []);
    })().catch((error) => {
      this._manifestPromise = null;
      console.warn("Piano samples unavailable; using synth fallback.", error);
      return [];
    });
    return this._manifestPromise;
  }

  async _loadSample(note) {
    if (!this.context) return null;
    try {
      const baseUrl = new URL(".", new URL(this.sampleManifestUrl, window.location.href));
      const response = await fetch(new URL(encodeURIComponent(note.file), baseUrl));
      if (!response.ok) return null;
      const buffer = await response.arrayBuffer();
      return {
        pitch: note.pitch,
        name: note.name,
        buffer: await this.context.decodeAudioData(buffer),
      };
    } catch {
      return null;
    }
  }

  playSampleNote(sample, pitch, durationSec, velocity) {
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    const noteLength = Math.max(0.12, durationSec);
    const releaseLength = Math.min(1.4, Math.max(0.35, noteLength * 0.7));
    const stopAt = now + noteLength + releaseLength;
    const velocityGain = this.velocityGain(velocity, 0.08, 0.98, 1.55);

    source.buffer = sample.buffer;
    source.playbackRate.setValueAtTime(2 ** ((pitch - sample.pitch) / 12), now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(velocityGain, now + 0.008);
    gain.gain.setValueAtTime(velocityGain, now + noteLength);
    gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);
    source.connect(gain).connect(this.context.destination);
    source.start(now);
    source.stop(stopAt + 0.05);
  }

  playSynthNote(pitch, durationSec, velocity = 72) {
    const now = this.context.currentTime;
    const frequency = 440 * 2 ** ((pitch - 69) / 12);
    const noteLength = Math.max(0.12, durationSec);
    const releaseLength = Math.min(1.8, Math.max(0.55, noteLength * 0.9));
    const totalLength = noteLength + releaseLength;
    const normalizedVelocity = this.normalizedVelocity(velocity);
    const velocityGain = this.velocityGain(velocity, 0.035, 0.38, 1.65);
    const output = this.context.createGain();
    const toneFilter = this.context.createBiquadFilter();

    toneFilter.type = "lowpass";
    toneFilter.frequency.setValueAtTime(Math.max(1400, 3600 + normalizedVelocity * 3200 - pitch * 18), now);
    toneFilter.Q.setValueAtTime(0.7, now);
    output.gain.setValueAtTime(0.85, now);
    output.connect(this.context.destination);
    toneFilter.connect(output);

    this.playHammerNoise(now, velocityGain, output);

    const partials = [
      { ratio: 1, type: "triangle", gain: 1, decay: 1 },
      { ratio: 2.01, type: "sine", gain: 0.34, decay: 0.72, detune: -2 },
      { ratio: 3.01, type: "sine", gain: 0.18, decay: 0.5, detune: 3 },
      { ratio: 4.02, type: "triangle", gain: 0.09, decay: 0.36 },
      { ratio: 5.04, type: "sine", gain: 0.045, decay: 0.28 },
    ];

    for (const partial of partials) {
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      const peak = velocityGain * partial.gain;
      const endTime = now + Math.max(0.12, totalLength * partial.decay);

      oscillator.type = partial.type;
      oscillator.frequency.setValueAtTime(frequency * partial.ratio, now);
      oscillator.detune.setValueAtTime(partial.detune ?? 0, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0008, peak * 0.28), now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, endTime);
      oscillator.connect(gain).connect(toneFilter);
      oscillator.start(now);
      oscillator.stop(endTime + 0.05);
    }
  }

  playHammerNoise(startTime, velocityGain, destination) {
    const length = Math.floor(this.context.sampleRate * 0.028);
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) {
      const fade = 1 - index / length;
      data[index] = (Math.random() * 2 - 1) * fade * fade;
    }

    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = buffer;
    filter.type = "highpass";
    filter.frequency.setValueAtTime(1600, startTime);
    gain.gain.setValueAtTime(velocityGain * 0.08, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.03);
    source.connect(filter).connect(gain).connect(destination);
    source.start(startTime);
  }

  normalizedVelocity(velocity = 72) {
    return Math.max(0, Math.min(1, ((Number(velocity) || 72) - 1) / 126));
  }

  velocityGain(velocity, minGain, maxGain, curve = 1.4) {
    const shaped = this.normalizedVelocity(velocity) ** curve;
    return minGain + (maxGain - minGain) * shaped;
  }

  playClick(accent = false) {
    this.resume();
    if (!this.context) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = "square";
    oscillator.frequency.value = accent ? 1320 : 880;
    gain.gain.setValueAtTime(accent ? 0.16 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    oscillator.connect(gain).connect(this.context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.05);
  }
}
