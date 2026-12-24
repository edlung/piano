import {
  DEFAULT_LIMIT_BYTES,
  bufferBytes,
  createSampleCache,
  sampleKey,
} from "./sample-cache.js";

const PIANO_SAMPLE_MANIFEST = new URL("/piano/salamander-multi/manifest.json", import.meta.url).href;

// P33: Starter set bounds — C3–C6 covers the most common practice range.
// One medium velocity layer (v7) gives first-play readiness at ~13 samples
// instead of 120, with nearest-pitch fallback for notes outside the range.
const STARTER_PITCH_MIN = 48;   // C3
const STARTER_PITCH_MAX = 84;   // C6
const STARTER_VELOCITY_LAYERS = new Set([7]);
const BACKGROUND_FETCH_CONCURRENCY = 6;

export class AudioEngine {
  constructor() {
    this.context = null;
    this.volume = 1;
    /** While the app listens to a piano, its own clicks stay out of the way. */
    this.clicksAbovePiano = false;
    this.master = null;
    this.sampleManifestUrl = PIANO_SAMPLE_MANIFEST;
    this.samples = null;          // Map: pitch → [{velocityLayer, buffer}]
    this.velocityRanges = null;   // Upper bounds for each velocity layer
    this.sampleLoadPromise = null;
    // P32: page-load preload state
    this.preloadStatus = "idle";  // idle | loading | partial | ready | blocked | error
    this._preloadPromise = null;
    this._gestureResumeInstalled = false;
    // P33: background full-load promise for idempotency
    this._fullLoadPromise = null;
    // Phase 2 (D3): voice registry — every scheduled voice is kept here with
    // the generation token it was scheduled under, so pause/stop/seek can
    // cancel pending events and release sounding ones.
    this.voices = new Map();
    this._nextVoiceId = 1;
    // Phase 3 (D6): the decoded set is bounded and evicted LRU, with sounding
    // and pinned buffers protected.  `samples` stays the pitch index; the
    // cache owns admission, accounting and eviction.
    this.cache = createSampleCache({ limitBytes: DEFAULT_LIMIT_BYTES });
    this.neededRange = null;
    this.deferLayers = false;
    this.economy = false;
  }

  setSamplePolicy({ defer = false, economy = false } = {}) {
    this.deferLayers = defer;
    this.economy = economy;
    if (!defer && !economy && this.samples && this.preloadStatus === "partial") {
      this._scheduleBackgroundLoad();
    }
  }

  /** Current decoded-cache accounting, for diagnostics and tests. */
  cacheStats() {
    return this.cache.stats();
  }

  /** Raise or lower the decoded-sample budget; lowering evicts immediately. */
  setCacheLimitBytes(bytes) {
    this._dropEvicted(this.cache.setLimitBytes(bytes));
    return this.cache.limitBytes;
  }

  /**
   * D6: load the pitch range the document actually needs instead of the whole
   * instrument.  A range wider than what is loaded restarts the background
   * load for the new range; a narrower one changes nothing already decoded.
   *
   * @param {{minPitch: number, maxPitch: number}|null} range
   */
  setNeededRange(range) {
    const next = range && Number.isFinite(range.minPitch) && Number.isFinite(range.maxPitch)
      ? { minPitch: Math.min(range.minPitch, range.maxPitch), maxPitch: Math.max(range.minPitch, range.maxPitch) }
      : null;
    const previous = this.neededRange;
    this.neededRange = next;
    if (!next) {
      return;
    }
    const covered = previous
      && previous.minPitch <= next.minPitch
      && previous.maxPitch >= next.maxPitch;
    if (covered || !this.samples) {
      return;
    }
    // A new range is a new background load; the starter set stays pinned.
    this._fullLoadPromise = null;
    if (this.preloadStatus === "ready") {
      this.preloadStatus = "partial";
    }
    this._scheduleBackgroundLoad();
  }

  /** Remove index entries whose buffer the cache has dropped. */
  _dropEvicted(evicted) {
    if (!this.samples || !evicted?.length) {
      return;
    }
    for (const entry of evicted) {
      const layers = this.samples.get(entry.pitch);
      if (!layers) {
        continue;
      }
      const live = layers.filter((layer) => layer.key !== entry.key);
      if (live.length === 0) {
        this.samples.delete(entry.pitch);
      } else {
        this.samples.set(entry.pitch, live);
      }
    }
  }

  /** Drop index entries the cache no longer holds (after eviction). */
  _pruneIndex(index) {
    if (!index) {
      return index;
    }
    for (const [pitch, layers] of [...index]) {
      const live = layers.filter((layer) => !layer.key || this.cache.has(layer.key));
      if (live.length === 0) {
        index.delete(pitch);
      } else if (live.length !== layers.length) {
        index.set(pitch, live);
      }
    }
    return index;
  }

  /** Audio clock time, or 0 when no context exists yet. */
  now() {
    const context = this._ensureContext();
    return context ? context.currentTime : 0;
  }

  /**
   * Create AudioContext if needed, without calling resume().
   * This is safe to call at any time — it never produces audible output
   * and never triggers browser autoplay restrictions.
   *
   * @returns {AudioContext|null}
   */
  _ensureContext() {
    if (this.context && this.context.state !== "closed") {
      return this.context;
    }
    const AudioContextClass = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    try {
      this.context = new AudioContextClass();
      return this.context;
    } catch {
      return null;
    }
  }

  /** Connect every voice, including the metronome, to the live context. */
  output() {
    if (!this.master || this.master.context !== this.context) {
      this.master = this.context.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.context.destination);
    }
    return this.master;
  }

  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.context?.state === "running") {
      this.output().gain.setTargetAtTime(this.volume, this.context.currentTime, .014);
    } else if (this.master) {
      this.master.gain.value = this.volume;
    }
  }

  resume() {
    const AudioContextClass = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    if (!this.context) {
      this.context = new AudioContextClass();
    }
    if (this.context.state === "closed") {
      // System sleep/wake can close the context; recreate it and drop
      // cached sample buffers that belong to the old context.
      this.context = new AudioContextClass();
      this.samples = null;
      this.sampleLoadPromise = null;
      return Promise.resolve();
    }
    if (this.context.state === "suspended") {
      return this.context.resume();
    }
    return Promise.resolve();
  }

  /**
   * Play a note now.
   *
   * D3: note-on never waits for the network.  A decoded sample is used when
   * one is already available, otherwise the synth sounds immediately and the
   * sample set keeps loading in the background.
   *
   * @returns {Promise<object|null>} the voice handle, for callers that await
   */
  playNote(pitch, durationSec, velocity = 72) {
    const voice = this.scheduleNoteAt(pitch, { durationSec, velocity });
    // Resume after the note has already been scheduled: a suspended context
    // holds the event and plays it as soon as the gesture unlocks audio.
    try {
      const resumed = this.resume();
      resumed?.catch?.(() => {});
    } catch {
      // An unavailable AudioContext is reported by scheduleNoteAt returning null.
    }
    return Promise.resolve(voice);
  }

  /**
   * Schedule one note on the audio clock (D3).
   *
   * @param {number} pitch
   * @param {{startTime?: number, durationSec?: number, velocity?: number,
   *          generation?: number, destination?: AudioNode}} options
   * @returns {object|null} voice handle, or null when no AudioContext exists
   */
  scheduleNoteAt(pitch, { startTime = null, durationSec = 0.5, velocity = 72, generation = 0, destination = null } = {}) {
    const context = this._ensureContext();
    if (!context) {
      return null;
    }
    const clockNow = context.currentTime;
    this._pruneVoices(clockNow);
    const start = Number.isFinite(startTime) ? Math.max(startTime, clockNow) : clockNow;
    const options = { startTime: start, generation, destination };
    const sample = this.cachedSample(pitch, velocity);
    if (sample) {
      return this.playSampleNote(sample, pitch, durationSec, velocity, options);
    }
    // Nothing decoded for this pitch yet — sound the synth and keep loading.
    this._requestSamplesInBackground();
    return this.playSynthNote(pitch, durationSec, velocity, options);
  }

  /**
   * Release scheduled and sounding voices (D3).
   *
   * A voice that has not started yet is cancelled outright and never sounds;
   * a sounding voice gets a short release ramp so pause, stop and seek do not
   * click.  With no filter every voice is released.
   *
   * `pendingOnly` keeps sounding voices ringing and only drops what has not
   * started yet — what a loop repeat or a finished chunk wants.
   *
   * @param {{generation?: number|null, exceptGeneration?: number|null,
   *          releaseSec?: number, pendingOnly?: boolean}} options
   * @returns {{released: number, cancelled: number}}
   */
  releaseVoices({ generation = null, exceptGeneration = null, releaseSec = 0.05, pendingOnly = false } = {}) {
    if (!this.context) {
      this.voices.clear();
      return { released: 0, cancelled: 0 };
    }
    const now = this.context.currentTime;
    let released = 0;
    let cancelled = 0;

    for (const [id, voice] of [...this.voices]) {
      if (generation !== null && voice.generation !== generation) {
        continue;
      }
      if (exceptGeneration !== null && voice.generation === exceptGeneration) {
        continue;
      }
      const pending = voice.startTime > now + 1e-4;
      if (pendingOnly && !pending) {
        continue;
      }
      try {
        if (pending) {
          for (const source of voice.sources) {
            source.stop?.(now);
          }
          cancelled += 1;
        } else {
          const gain = voice.gain?.gain;
          if (gain) {
            const current = Number.isFinite(gain.value) ? Math.max(0.0001, gain.value) : 0.0001;
            gain.cancelScheduledValues?.(now);
            gain.setValueAtTime?.(current, now);
            gain.exponentialRampToValueAtTime?.(0.0001, now + releaseSec);
          }
          for (const source of voice.sources) {
            source.stop?.(now + releaseSec + 0.01);
          }
          released += 1;
        }
      } catch {
        // A node that already stopped throws; there is nothing left to release.
      }
      this._forgetVoice(id, voice);
    }

    return { released, cancelled };
  }

  /** Voices still scheduled or sounding, optionally for one generation. */
  activeVoiceCount({ generation = null } = {}) {
    this._pruneVoices(this.context ? this.context.currentTime : 0);
    if (generation === null) {
      return this.voices.size;
    }
    let count = 0;
    for (const voice of this.voices.values()) {
      if (voice.generation === generation) {
        count += 1;
      }
    }
    return count;
  }

  _registerVoice(voice) {
    const id = this._nextVoiceId;
    this._nextVoiceId += 1;
    const entry = { id, cacheKey: null, ...voice };
    this.voices.set(id, entry);
    return entry;
  }

  _forgetVoice(id, voice) {
    this.voices.delete(id);
    if (voice.cacheKey) {
      this.cache.release(voice.cacheKey);
    }
  }

  _pruneVoices(now) {
    for (const [id, voice] of this.voices) {
      if (voice.stopTime <= now) {
        this._forgetVoice(id, voice);
      }
    }
  }

  /** Subset filter for the pitch range the current document needs (D6). */
  _rangeSubset() {
    const range = this.neededRange;
    if (!range) {
      return null;
    }
    return (entry) =>
      this._isStarterSample(entry) ||
      (entry.pitch >= range.minPitch && entry.pitch <= range.maxPitch);
  }

  _requestSamplesInBackground() {
    if (this.samples) {
      return;
    }
    try {
      this.loadSamples()?.catch?.(() => {});
    } catch {
      // Loading is best effort; the synth already covered this note.
    }
  }

  /**
   * Return the nearest-pitch sample whose velocity layer best matches
   * the requested MIDI velocity.
   *
   * P33: Works with partial sample maps — if the exact pitch is not
   * in the loaded set, falls back to the nearest available pitch.
   * If only one velocity layer is loaded, that layer is used for
   * all velocity requests.
   */
  async pickSample(pitch, velocity = 72) {
    const byPitch = await this.loadSamples();
    return this._selectSample(byPitch, pitch, velocity);
  }

  /**
   * D3: the synchronous half of pickSample — returns a sample only if one is
   * already decoded.  Note-on never waits for the network: a caller that gets
   * null here plays the synth immediately instead.
   *
   * @returns {object|null}
   */
  cachedSample(pitch, velocity = 72) {
    return this._selectSample(this.samples, pitch, velocity);
  }

  _selectSample(byPitch, pitch, velocity = 72) {
    if (!byPitch?.size) {
      return null;
    }

    // Find the closest sampled pitch
    let bestPitch = null;
    let bestDist = Infinity;
    for (const sampledPitch of byPitch.keys()) {
      const dist = Math.abs(sampledPitch - pitch);
      if (dist < bestDist) {
        bestDist = dist;
        bestPitch = sampledPitch;
      }
    }

    const candidates = byPitch.get(bestPitch);
    if (!candidates?.length) return null;

    // Pick the velocity layer that best matches the requested velocity
    const ranges = this.velocityRanges;
    if (!ranges?.length || candidates.length === 1) {
      return this._useSample(candidates[0]);
    }

    let layerIndex = 0;
    for (let i = 0; i < ranges.length; i++) {
      if (velocity <= ranges[i]) {
        layerIndex = i;
        break;
      }
      layerIndex = i + 1;
    }

    return this._useSample(candidates[layerIndex] ?? candidates[candidates.length - 1]);
  }

  /** Mark a selected sample as used so the cache's LRU order is real. */
  _useSample(sample) {
    if (sample?.key) {
      this.cache.get(sample.key);
    }
    return sample ?? null;
  }

  /**
   * P33: Predicate that selects starter-set sample entries.
   * Starter = C3–C6 pitch range × middle velocity layer (v7).
   *
   * @param {{pitch: number, velocityLayer: number}} entry
   * @returns {boolean}
   */
  _isStarterSample(entry) {
    return (
      entry.pitch >= STARTER_PITCH_MIN &&
      entry.pitch <= STARTER_PITCH_MAX &&
      STARTER_VELOCITY_LAYERS.has(entry.velocityLayer)
    );
  }

  /**
   * Preload piano samples as early as possible (page load), without ever
   * calling AudioContext.resume().  decodeAudioData() works on a suspended
   * context, so samples can be fetched and decoded before any user gesture.
   *
   * P33: Two-phase progressive load —
   *   1. Load starter set (~13 samples) quickly for first-play readiness.
   *   2. Schedule background full load (~120 samples) with concurrency limit.
   *
   * Safe to call multiple times — idempotent per session.
   * Never produces audible output.
   * Never throws — failures are caught and stored in preloadStatus.
   *
   * @returns {Promise<boolean>} true if starter samples decoded successfully
   */
  preloadSamples() {
    // Idempotent: return existing promise
    if (this._preloadPromise) {
      return this._preloadPromise;
    }
    // Already ready or partial — samples are usable
    if ((this.preloadStatus === "ready" || this.preloadStatus === "partial") && this.samples) {
      this._preloadPromise = Promise.resolve(true);
      return this._preloadPromise;
    }

    this.preloadStatus = "loading";
    this._preloadPromise = (async () => {
      try {
        // Create AudioContext without resuming — suspended context
        // can still decodeAudioData().  No audible output.
        if (!this._ensureContext()) {
          this.preloadStatus = "blocked";
          return false;
        }

        // P32: If a previous loadSamples() call failed, clear the cached
        // promise so we retry the fetch instead of returning stale null.
        if (this.samples == null && this.sampleLoadPromise != null) {
          this.sampleLoadPromise = null;
        }

        // P33: Phase 1 — load starter set first
        const starterResult = await this.fetchSamples({ subset: (e) => this._isStarterSample(e) });
        if (starterResult) {
          this.samples = starterResult.samples;
          this.velocityRanges = starterResult.velocityRanges;
          this.preloadStatus = "partial";
        } else {
          // Starter fetch failed entirely — manifest fetch likely failed
          this.preloadStatus = "error";
          return false;
        }

        // P33: Phase 2 — schedule background full load
        this._scheduleBackgroundLoad();

        return this.samples != null;
      } catch {
        this.preloadStatus = "error";
        return false;
      }
    })();

    // Don't let a rejected _preloadPromise poison future calls
    this._preloadPromise = this._preloadPromise.catch(() => {
      if (this.preloadStatus === "loading") {
        this.preloadStatus = "error";
      }
      return false;
    });

    return this._preloadPromise;
  }

  /**
   * P33: Schedule background loading of remaining samples.
   *
   * Uses setTimeout(0) to yield to the UI thread before starting the
   * full fetch.  Fetches with a concurrency limit to avoid a 120-sample
   * fetch storm on slow connections.
   *
   * Idempotent — only one background load runs per session.
   * Failures are caught; starter samples remain usable.
   */
  _scheduleBackgroundLoad() {
    if (this.deferLayers || this.economy) return Promise.resolve();
    if (this._fullLoadPromise) {
      return this._fullLoadPromise;
    }

    this._fullLoadPromise = new Promise((resolve) => {
      setTimeout(async () => {
        try {
          // Fetch the full set for the range the document needs (the whole
          // instrument while no range is known), with a concurrency limit to
          // avoid a fetch storm.
          const fullResult = await this.fetchSamples({
            concurrency: BACKGROUND_FETCH_CONCURRENCY,
            subset: this._rangeSubset(),
          });
          if (fullResult) {
            // P33: Atomically upgrade samples to full set.
            // pickSample() reads this.samples by reference — the old
            // starter Map is garbage-collected naturally.
            this.samples = fullResult.samples;
            this.velocityRanges = fullResult.velocityRanges;
            // D6: a set the budget cut short is "partial", not "ready".
            this.preloadStatus = fullResult.truncated ? "partial" : "ready";
          }
          // If full load returned null, keep starter samples usable.
          // preloadStatus stays "partial".
        } catch {
          // Keep starter samples usable; don't change preloadStatus.
          // A console.warn is already emitted inside fetchSamples() for
          // individual decode failures.  For a total background-load
          // failure we just silently keep the starter set.
        }
        resolve();
      }, 0);
    });

    return this._fullLoadPromise;
  }

  /**
   * Warm up samples after song load so the first Play is instant.
   * Safe to call multiple times — idempotent per session.
   * Silently catches browser autoplay restrictions.
   * No audible sound is produced.
   *
   * If page-load preload already succeeded, this is a near-instant no-op
   * (loadSamples() returns cached this.samples immediately).
   * If preload was blocked or failed, this retries with resume().
   *
   * P33: If preload is only "partial" (starter set loaded), waits for
   * background full load to complete before returning so the full set
   * is available for song playback.
   *
   * @returns {Promise<boolean>} true if warmup completed, false if deferred
   */
  async warmupSamples() {
    // If samples are already loaded (e.g. from page-load preload),
    // we still try to resume the context so Play works immediately.
    // loadSamples() will return the cached Map instantly.
    try {
      // Ensure AudioContext exists and attempt resume.
      // If the browser blocks AudioContext creation/resume (autoplay policy),
      // we silently defer — samples will load on first Play instead.
      await this.resume();
    } catch {
      // Even if resume fails, samples may already be decoded from preload.
      // Return true if samples are ready, false otherwise.
      return this.samples != null;
    }

    if (!this.context || this.context.state === "closed") {
      return this.samples != null;
    }

    // P32: If a previous loadSamples() call failed (e.g. network error
    // during page-load preload), reset the cached promise so warmup can
    // retry.  If samples are already loaded this is a no-op.
    if (this.samples == null && this.sampleLoadPromise != null) {
      this.sampleLoadPromise = null;
    }

    try {
      await this.loadSamples();

      // P33: If only starter set is loaded after loadSamples() (e.g. warmup
      // was the first call and triggered preload which only loaded the starter),
      // wait for background full load so the song has the complete sample set.
      if (this.preloadStatus === "partial" && this._fullLoadPromise) {
        try {
          await this._fullLoadPromise;
        } catch {
          // Background load failed — starter samples are still usable.
        }
      }

      return this.samples != null;
    } catch {
      return this.samples != null;
    }
  }

  /**
   * P33: Returns cached samples (partial or full) if available.
   * If nothing is loaded yet, starts a progressive load (starter first,
   * then background full) and returns the starter set when ready.
   */
  async loadSamples() {
    if (!this.context) {
      return null;
    }
    if (this.samples) {
      return this.samples;
    }
    if (!this.sampleLoadPromise) {
      // P33: If preloadSamples() hasn't been called yet (unusual path —
      // reached via warmupSamples or pickSample directly), start the
      // two-phase progressive load inline.
      if (!this._preloadPromise) {
        this._preloadPromise = this.preloadSamples();
      }
      // Reuse the preload path — it handles starter + background phases.
      // Create a promise that resolves once samples are available (partial
      // is sufficient for playback).
      this.sampleLoadPromise = this._preloadPromise.then((ok) => {
        if (ok && this.samples) {
          return this.samples;
        }
        // If progressive load failed, fall back to direct full load
        return this.fetchSamples().then((result) => {
          if (result) {
            this.samples = result.samples;
            this.velocityRanges = result.velocityRanges;
          }
          return this.samples;
        }).catch((error) => {
          console.warn("Piano samples unavailable; using synth fallback.", error);
          return null;
        });
      });
    }
    const result = await this.sampleLoadPromise;
    // fetchSamples() returns {samples, velocityRanges} when called directly,
    // but loadSamples() callers expect the Map.  The promise chain above
    // resolves to either this.samples (a Map) or the fetchSamples result
    // which is {samples, velocityRanges}.  Handle both shapes.
    if (result instanceof Map) {
      return result;
    }
    if (result?.samples instanceof Map) {
      this.samples = result.samples;
      this.velocityRanges = result.velocityRanges;
      return result.samples;
    }
    return this.samples;
  }

  /**
   * Fetch and decode piano samples from the manifest.
   *
   * P33: Accepts optional subset filter and concurrency limit.
   *
   * @param {Object} [options]
   * @param {Function} [options.subset] - filter function (entry) => boolean
   * @param {number} [options.concurrency] - max parallel fetches (default: unlimited)
   * @returns {Promise<{samples: Map, velocityRanges: number[], truncated: boolean}|null>}
   */
  async fetchSamples({ subset = null, concurrency = null } = {}) {
    const manifestResponse = await fetch(this.sampleManifestUrl);
    if (!manifestResponse.ok) {
      throw new Error(`Sample manifest HTTP ${manifestResponse.status}`);
    }
    const manifest = await manifestResponse.json();
    const baseUrl = new URL(".", new URL(this.sampleManifestUrl, window.location.href));

    // Flat-load all note × velocity combinations
    const all = [];
    const reused = [];
    for (const note of manifest.notes) {
      for (const [velLayer, fileName] of Object.entries(note.files)) {
        const entry = { pitch: note.pitch, name: note.name, velocityLayer: Number(velLayer), file: fileName };
        if (!subset || subset(entry)) {
          const key = sampleKey(entry.pitch, entry.velocityLayer);
          const existing = this.cache.entry(key);
          if (concurrency && existing?.pins > 0) {
            reused.push({ key, pitch: entry.pitch, name: entry.name, velocityLayer: entry.velocityLayer, buffer: existing.buffer });
          } else all.push(entry);
        }
      }
    }

    // Fetch all buffers.  When concurrency is set, batch fetches to avoid
    // overwhelming the network and browser on slow connections.
    let fetched;
    if (concurrency && concurrency > 0) {
      fetched = [];
      for (let i = 0; i < all.length; i += concurrency) {
        const batch = all.slice(i, i + concurrency);
        const batchResults = await Promise.all(batch.map(async (entry) => {
          const response = await fetch(new URL(encodeURIComponent(entry.file), baseUrl));
          if (!response.ok) {
            throw new Error(`${entry.file} HTTP ${response.status}`);
          }
          return {
            pitch: entry.pitch,
            name: entry.name,
            velocityLayer: entry.velocityLayer,
            buffer: await response.arrayBuffer(),
          };
        }));
        fetched.push(...batchResults);
      }
    } else {
      fetched = await Promise.all(all.map(async (entry) => {
        const response = await fetch(new URL(encodeURIComponent(entry.file), baseUrl));
        if (!response.ok) {
          throw new Error(`${entry.file} HTTP ${response.status}`);
        }
        return {
          pitch: entry.pitch,
          name: entry.name,
          velocityLayer: entry.velocityLayer,
          buffer: await response.arrayBuffer(),
        };
      }));
    }

    // Decode sequentially — parallel decodeAudioData calls can overwhelm
    // the browser's decoder thread, causing EncodingError with large sets.
    const loaded = reused;
    // True when the decoded-sample budget stopped this set short, so callers
    // do not report a partial set as "ready".
    let truncated = false;
    for (const entry of fetched) {
      try {
        // D6: the encoded size is a lower bound on the decoded one, so it is
        // what the decode reserves against the budget before it starts.
        const reservation = Math.max(0, entry.buffer?.byteLength ?? 0);
        const room = this.cache.reserveDecode(reservation);
        this._dropEvicted(room.evicted);
        if (!room.fits) {
          // The budget is full of sounding and pinned buffers: stop decoding
          // instead of overshooting it.  Missing pitches fall back to synth.
          this.cache.finishDecode(reservation);
          truncated = true;
          break;
        }
        let decoded;
        try {
          decoded = await this.context.decodeAudioData(entry.buffer);
        } finally {
          this.cache.finishDecode(reservation);
        }
        const key = sampleKey(entry.pitch, entry.velocityLayer);
        const pinned = this._isStarterSample(entry);
        const admission = this.cache.put({
          key,
          pitch: entry.pitch,
          velocityLayer: entry.velocityLayer,
          buffer: decoded,
          bytes: bufferBytes(decoded),
          pinned,
        });
        this._dropEvicted(admission.evicted);
        if (!admission.admitted) {
          truncated = true;
          continue;
        }
        loaded.push({
          key,
          pitch: entry.pitch,
          name: entry.name,
          velocityLayer: entry.velocityLayer,
          buffer: decoded,
        });
      } catch (err) {
        // Skip individual decode failures — some files may be corrupted.
        // The pitch will simply have fewer velocity layers; missing pitches
        // fall back to synth in pickSample().
        console.warn(`Sample decode skipped: ${entry.name} v${entry.velocityLayer} — ${err.message}`);
      }
    }

    // Group by pitch, sorted by velocity layer
    const byPitch = new Map();
    for (const s of loaded) {
      if (!byPitch.has(s.pitch)) {
        byPitch.set(s.pitch, []);
      }
      byPitch.get(s.pitch).push(s);
    }
    for (const entries of byPitch.values()) {
      entries.sort((a, b) => a.velocityLayer - b.velocityLayer);
    }

    // Anything the cache dropped while this set was decoding must not stay in
    // the index, and the previous index is pruned for the same reason.
    this._pruneIndex(byPitch);
    this._pruneIndex(this.samples);

    return {
      samples: byPitch,
      velocityRanges: manifest.velocityRanges || [],
      truncated,
    };
  }

  playSampleNote(sample, pitch, durationSec, velocity, { startTime = null, generation = 0, destination = null } = {}) {
    const now = Number.isFinite(startTime) ? startTime : this.context.currentTime;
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
    source.connect(gain).connect(destination ?? this.output());
    source.start(now);
    source.stop(stopAt + 0.05);

    // D6: while this voice sounds, its buffer may not be evicted.
    if (sample.key) {
      this.cache.acquire(sample.key);
    }

    return this._registerVoice({
      pitch,
      generation,
      startTime: now,
      stopTime: stopAt + 0.05,
      gain,
      sources: [source],
      cacheKey: sample.key ?? null,
    });
  }

  playSynthNote(pitch, durationSec, velocity = 72, { startTime = null, generation = 0, destination = null } = {}) {
    const now = Number.isFinite(startTime) ? startTime : this.context.currentTime;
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
    output.connect(destination ?? this.output());
    toneFilter.connect(output);

    const sources = [this.playHammerNoise(now, velocityGain, output)].filter(Boolean);
    let stopTime = now;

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
      sources.push(oscillator);
      stopTime = Math.max(stopTime, endTime + 0.05);
    }

    return this._registerVoice({
      pitch,
      generation,
      startTime: now,
      stopTime,
      gain: output,
      sources,
    });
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
    return source;
  }

  normalizedVelocity(velocity = 72) {
    return Math.max(0, Math.min(1, ((Number(velocity) || 72) - 1) / 126));
  }

  velocityGain(velocity, minGain, maxGain, curve = 1.4) {
    const shaped = this.normalizedVelocity(velocity) ** curve;
    return minGain + (maxGain - minGain) * shaped;
  }

  /**
   * @param {boolean} accent
   * @param {number} [startTime] AudioContext time to schedule at (D3: the
   *   transport's lookahead-scheduled beat time); defaults to right now, for
   *   callers that only ever click reactively.
   */
  playClick(accent = false, startTime) {
    this.resume();
    if (!this.context) return;
    const now = this.context.currentTime;
    const time = Number.isFinite(startTime) ? Math.max(now, startTime) : now;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    // Square clicks at the pitch of A5 and E6 would be heard as keys.  A thin
    // tick far above the piano's top overtones is not.
    const above = this.clicksAbovePiano;
    oscillator.type = above ? "sine" : "square";
    oscillator.frequency.value = above ? (accent ? 8200 : 7200) : (accent ? 1320 : 880);
    gain.gain.setValueAtTime((accent ? 0.16 : 0.09) * (above ? 1.8 : 1), time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    oscillator.connect(gain).connect(this.output());
    oscillator.start(time);
    oscillator.stop(time + 0.05);
    return oscillator;
  }
}
