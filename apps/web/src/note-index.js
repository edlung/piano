// Interval-aware note index (D3/D6).
//
// Three readers ask three different questions of the same notes:
//
//   * the scheduler wants onsets inside a window, in order (onset cursor);
//   * the evaluator wants notes of one pitch near one beat;
//   * the renderer wants every note whose [start, end] interval intersects the
//     visible window — including a long hold that started before it.
//
// A linear scan answers all three, which is why the piano roll re-walked the
// whole song on every frame.  This index answers them in O(log n + k): notes
// are kept sorted by onset with a prefix maximum of their end beats, so a
// backwards walk from the last candidate can stop as soon as no earlier note
// can still reach into the window.

const EPSILON = 1e-9;

/** Bucket width in beats: a 16-beat window then touches a handful of them. */
export const DEFAULT_BUCKET_BEATS = 4;

/**
 * Upper bound on buckets, so one corrupt duration cannot ask for a giant
 * array.  At four beats each this covers 400 000 beats — about 55 hours at
 * 120 bpm; anything beyond it shares the last bucket.
 */
export const MAX_BUCKETS = 100_000;

/**
 * @param {Array<{id?: any, startBeat: number, durationBeats: number, pitch: number}>} notes
 * @returns {object} index
 */
export function createNoteIndex(notes, { bucketBeats = DEFAULT_BUCKET_BEATS } = {}) {
  const sorted = (notes ?? [])
    .filter((note) => Number.isFinite(note?.startBeat) && Number.isFinite(note?.durationBeats))
    .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);

  const bucketSize = Math.max(0.25, Number(bucketBeats) || DEFAULT_BUCKET_BEATS);

  // Each note is listed in every bucket its [start, end] interval touches, so
  // a query only looks at the buckets it covers.  A prefix maximum of end
  // beats would have been smaller, but one pedal note held over a whole piece
  // makes it degenerate into a full scan — exactly the case the renderer has
  // to survive.
  let bucketCount = 1;
  for (const note of sorted) {
    const last = Math.floor((note.startBeat + note.durationBeats) / bucketSize);
    bucketCount = Math.max(bucketCount, Math.min(MAX_BUCKETS, last + 1));
  }
  /** @type {Array<Array<object>>} */
  const buckets = new Array(bucketCount);
  for (const note of sorted) {
    const first = Math.min(bucketCount - 1, Math.max(0, Math.floor(note.startBeat / bucketSize)));
    const last = Math.min(
      bucketCount - 1,
      Math.max(first, Math.floor((note.startBeat + note.durationBeats) / bucketSize)),
    );
    for (let index = first; index <= last; index += 1) {
      const bucket = buckets[index];
      if (bucket) {
        bucket.push(note);
      } else {
        buckets[index] = [note];
      }
    }
  }

  let byPitch = null;

  /** First index whose onset is at or after `beat`. */
  function lowerBound(beat) {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sorted[middle].startBeat < beat - EPSILON) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  }

  /** First index whose onset is strictly after `beat`. */
  function upperBound(beat) {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sorted[middle].startBeat <= beat + EPSILON) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  }

  return {
    get length() {
      return sorted.length;
    },

    /** The sorted note list this index was built from. */
    get notes() {
      return sorted;
    },

    get bucketBeats() {
      return bucketSize;
    },

    lowerBound,
    upperBound,

    /**
     * Notes whose interval intersects [fromBeat, toBeat], in onset order.
     * A note held across `fromBeat` is included — that is the point.
     */
    intersecting(fromBeat, toBeat) {
      if (sorted.length === 0 || toBeat < fromBeat) {
        return [];
      }
      const firstBucket = Math.max(0, Math.floor(fromBeat / bucketSize));
      const lastBucket = Math.min(buckets.length - 1, Math.floor(toBeat / bucketSize));
      if (lastBucket < firstBucket) {
        return [];
      }
      const result = [];
      for (let index = firstBucket; index <= lastBucket; index += 1) {
        const bucket = buckets[index];
        if (!bucket) {
          continue;
        }
        for (const note of bucket) {
          if (note.startBeat > toBeat + EPSILON) {
            break;
          }
          // A note spanning several buckets is emitted once: in the bucket it
          // starts in, or in the query's first bucket when it started before
          // the window.  No set, no allocation.
          if (index !== firstBucket && Math.floor(note.startBeat / bucketSize) !== index) {
            continue;
          }
          if (note.startBeat + note.durationBeats < fromBeat - EPSILON) {
            continue;
          }
          result.push(note);
        }
      }
      // Buckets are walked in order and each note is emitted in its first
      // covered bucket, so the result is already in onset order.
      return result;
    },

    /** Notes whose onset falls in [fromBeat, toBeat) — the scheduler's view. */
    onsetsIn(fromBeat, toBeat) {
      const start = lowerBound(fromBeat);
      const result = [];
      for (let index = start; index < sorted.length; index += 1) {
        if (sorted[index].startBeat >= toBeat - EPSILON) {
          break;
        }
        result.push(sorted[index]);
      }
      return result;
    },

    /** Notes of one pitch, in onset order — the evaluator's view. */
    atPitch(pitch) {
      if (!byPitch) {
        byPitch = new Map();
        for (const note of sorted) {
          const list = byPitch.get(note.pitch);
          if (list) {
            list.push(note);
          } else {
            byPitch.set(note.pitch, [note]);
          }
        }
      }
      return byPitch.get(pitch) ?? [];
    },
  };
}
