// Bounded decoded-sample cache (D6).
//
// Decoded piano samples are the largest thing this app keeps in memory: the
// full Salamander set is ~66 MiB of Float32 PCM.  The cache bounds that budget
// and evicts least-recently-used buffers, with two rules that make eviction
// safe:
//
//   * a buffer feeding a sounding voice is never evicted — freeing the cache
//     must not cut off music that is still playing;
//   * a pinned buffer (the starter set that makes the first Play instant) is
//     never evicted either.
//
// Buffers being decoded are reserved against the same budget, so a burst of
// parallel decodes cannot overshoot it while nothing is in the map yet.
//
// This module is pure bookkeeping — no AudioContext, no DOM — so the policy is
// unit-testable and the engine only has to hand it sizes and keys.

/** Provisional mobile working-set target from D6. */
export const DEFAULT_LIMIT_BYTES = 128 * 1024 * 1024;

/** Bytes an AudioBuffer occupies once decoded (Float32 per channel sample). */
export function bufferBytes(buffer) {
  const length = Number(buffer?.length) || 0;
  const channels = Number(buffer?.numberOfChannels) || 1;
  return length * channels * 4;
}

/** Cache key for one sampled pitch and velocity layer. */
export function sampleKey(pitch, velocityLayer) {
  return `${pitch}:${velocityLayer}`;
}

/**
 * @param {{limitBytes?: number}} options
 * @returns {object} cache
 */
export function createSampleCache({ limitBytes = DEFAULT_LIMIT_BYTES } = {}) {
  /** @type {Map<string, object>} insertion order is not used; lastUsed is */
  const entries = new Map();
  let limit = Math.max(0, Number(limitBytes) || 0);
  let storedBytes = 0;
  let decodingBytes = 0;
  let clock = 0;
  let evictedCount = 0;
  let rejectedCount = 0;

  function touch(entry) {
    clock += 1;
    entry.lastUsed = clock;
    return entry;
  }

  function evictable(entry) {
    return entry.pins === 0 && entry.voices === 0;
  }

  /** Least-recently-used first, pinned and sounding buffers excluded. */
  function evictionOrder() {
    return [...entries.values()]
      .filter(evictable)
      .sort((a, b) => a.lastUsed - b.lastUsed);
  }

  /**
   * Free space until `needBytes` fits under the limit.
   *
   * @returns {{freed: number, evicted: Array<object>, fits: boolean}}
   */
  function makeRoom(needBytes) {
    const evicted = [];
    let freed = 0;
    if (limit <= 0) {
      return { freed, evicted, fits: true };
    }
    const candidates = evictionOrder();
    let index = 0;
    while (storedBytes + decodingBytes + needBytes > limit && index < candidates.length) {
      const entry = candidates[index];
      index += 1;
      entries.delete(entry.key);
      storedBytes -= entry.bytes;
      freed += entry.bytes;
      evictedCount += 1;
      evicted.push(entry);
    }
    return {
      freed,
      evicted,
      fits: storedBytes + decodingBytes + needBytes <= limit,
    };
  }

  return {
    get limitBytes() {
      return limit;
    },

    /** Raise or lower the budget; lowering evicts down to it right away. */
    setLimitBytes(nextLimit) {
      limit = Math.max(0, Number(nextLimit) || 0);
      const evicted = makeRoom(0).evicted;
      return evicted;
    },

    get bytes() {
      return storedBytes;
    },

    get size() {
      return entries.size;
    },

    has: (key) => entries.has(key),

    /** Look a buffer up and mark it as used, or undefined when absent. */
    get(key) {
      const entry = entries.get(key);
      if (!entry) {
        return undefined;
      }
      return touch(entry).buffer;
    },

    /** The entry itself, for callers that need its bookkeeping. */
    entry: (key) => entries.get(key),

    /**
     * Reserve space for a decode that is about to start.  The reservation
     * counts against the budget until `finishDecode`, so parallel decodes
     * cannot together overshoot the limit.
     *
     * @returns {{fits: boolean, evicted: Array<object>}}
     */
    reserveDecode(bytes) {
      const needed = Math.max(0, Number(bytes) || 0);
      const room = makeRoom(needed);
      if (!room.fits) {
        rejectedCount += 1;
        return { fits: false, evicted: room.evicted };
      }
      decodingBytes += needed;
      return { fits: true, evicted: room.evicted };
    },

    /** Release a reservation made by reserveDecode (success or failure). */
    finishDecode(bytes) {
      decodingBytes = Math.max(0, decodingBytes - Math.max(0, Number(bytes) || 0));
    },

    /**
     * Store a decoded buffer.
     *
     * @param {{key: string, pitch: number, velocityLayer: number,
     *          buffer: object, bytes?: number, pinned?: boolean}} sample
     * @returns {{admitted: boolean, evicted: Array<object>}}
     */
    put(sample) {
      const key = sample.key ?? sampleKey(sample.pitch, sample.velocityLayer);
      const bytes = Number.isFinite(sample.bytes) ? sample.bytes : bufferBytes(sample.buffer);
      const existing = entries.get(key);
      if (existing) {
        touch(existing);
        return { admitted: true, evicted: [] };
      }

      const room = makeRoom(bytes);
      if (!room.fits && !sample.pinned) {
        // Everything that could go is gone and it still does not fit: keep the
        // sounding and pinned buffers and let this one be played by the synth.
        rejectedCount += 1;
        return { admitted: false, evicted: room.evicted };
      }

      clock += 1;
      entries.set(key, {
        key,
        pitch: sample.pitch,
        velocityLayer: sample.velocityLayer,
        buffer: sample.buffer,
        bytes,
        lastUsed: clock,
        pins: sample.pinned ? 1 : 0,
        voices: 0,
      });
      storedBytes += bytes;
      return { admitted: true, evicted: room.evicted };
    },

    /** Mark a buffer as feeding a sounding voice; it cannot be evicted now. */
    acquire(key) {
      const entry = entries.get(key);
      if (!entry) {
        return false;
      }
      entry.voices += 1;
      touch(entry);
      return true;
    },

    /** The voice stopped; the buffer becomes evictable again. */
    release(key) {
      const entry = entries.get(key);
      if (!entry) {
        return false;
      }
      entry.voices = Math.max(0, entry.voices - 1);
      return true;
    },

    pin(key) {
      const entry = entries.get(key);
      if (!entry) {
        return false;
      }
      entry.pins += 1;
      return true;
    },

    unpin(key) {
      const entry = entries.get(key);
      if (!entry) {
        return false;
      }
      entry.pins = Math.max(0, entry.pins - 1);
      return true;
    },

    /** Drop everything evictable — sounding and pinned buffers stay. */
    clearEvictable() {
      return makeRoom(Number.POSITIVE_INFINITY).evicted;
    },

    stats() {
      let pinnedBytes = 0;
      let activeBytes = 0;
      for (const entry of entries.values()) {
        if (entry.pins > 0) {
          pinnedBytes += entry.bytes;
        }
        if (entry.voices > 0) {
          activeBytes += entry.bytes;
        }
      }
      return {
        entries: entries.size,
        bytes: storedBytes,
        limitBytes: limit,
        decodingBytes,
        pinnedBytes,
        activeBytes,
        evicted: evictedCount,
        rejected: rejectedCount,
      };
    },
  };
}

/**
 * Which sampled pitches a document needs (D6: load the needed range, not the
 * whole instrument).  The range is padded so transposition and nearest-pitch
 * fallback stay covered.
 *
 * @param {Array<{pitch: number}>} notes
 * @param {{pad?: number, min?: number, max?: number}} options
 * @returns {{minPitch: number, maxPitch: number}|null}
 */
export function neededPitchRange(notes, { pad = 3, min = 21, max = 108 } = {}) {
  let lowest = Number.POSITIVE_INFINITY;
  let highest = Number.NEGATIVE_INFINITY;
  for (const note of notes ?? []) {
    const pitch = Number(note?.pitch);
    if (!Number.isFinite(pitch)) {
      continue;
    }
    lowest = Math.min(lowest, pitch);
    highest = Math.max(highest, pitch);
  }
  if (lowest > highest) {
    return null;
  }
  return {
    minPitch: Math.max(min, Math.floor(lowest) - pad),
    maxPitch: Math.min(max, Math.ceil(highest) + pad),
  };
}
