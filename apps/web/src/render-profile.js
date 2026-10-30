// Render profiling (D6 acceptance: p95 of the app's own render work ≤ 8 ms).
//
// The browser's own frame timing cannot tell this app's work apart from
// layout, compositing and everything else on the page, so the renderer times
// itself: one sample per frame, kept in a ring buffer, summarised as
// percentiles against the agreed budget.
//
// Pure data — no DOM, no canvas — so the summary can be asserted in tests and
// read from the page through the diagnostics hook.

/** Agreed provisional budget for one frame of the app's own render work. */
export const DEFAULT_BUDGET_MS = 8;

/** Frames kept for percentiles (~4 s at 60 fps). */
export const DEFAULT_CAPACITY = 240;

/**
 * @param {{capacity?: number, budgetMs?: number}} options
 * @returns {object} profile
 */
export function createRenderProfile({
  capacity = DEFAULT_CAPACITY,
  budgetMs = DEFAULT_BUDGET_MS,
} = {}) {
  const size = Math.max(1, Math.floor(capacity));
  const samples = new Float64Array(size);
  let count = 0;
  let next = 0;
  let frames = 0;
  let overBudget = 0;
  let worst = 0;

  function sorted() {
    const filled = samples.slice(0, count);
    return filled.sort();
  }

  return {
    get budgetMs() {
      return budgetMs;
    },

    /** Frames recorded in total (the ring keeps the last `capacity`). */
    get frames() {
      return frames;
    },

    /** Record one frame's own render time in milliseconds. */
    record(durationMs) {
      const value = Number(durationMs);
      if (!Number.isFinite(value) || value < 0) {
        return;
      }
      samples[next] = value;
      next = (next + 1) % size;
      count = Math.min(count + 1, size);
      frames += 1;
      worst = Math.max(worst, value);
      if (value > budgetMs) {
        overBudget += 1;
      }
    },

    /**
     * Percentile over the frames still in the ring.
     *
     * @param {number} fraction 0..1 (0.95 for p95)
     */
    percentile(fraction) {
      if (count === 0) {
        return 0;
      }
      const ordered = sorted();
      const clamped = Math.min(1, Math.max(0, Number(fraction) || 0));
      const index = Math.min(ordered.length - 1, Math.max(0, Math.ceil(clamped * ordered.length) - 1));
      return ordered[index];
    },

    summary() {
      const ordered = sorted();
      const total = ordered.reduce((sum, value) => sum + value, 0);
      const at = (fraction) => {
        if (ordered.length === 0) {
          return 0;
        }
        const index = Math.min(ordered.length - 1, Math.max(0, Math.ceil(fraction * ordered.length) - 1));
        return ordered[index];
      };
      const p95 = at(0.95);
      return {
        frames,
        window: ordered.length,
        budgetMs,
        p50: at(0.5),
        p95,
        p99: at(0.99),
        max: ordered.length === 0 ? 0 : ordered[ordered.length - 1],
        worst,
        meanMs: ordered.length === 0 ? 0 : total / ordered.length,
        overBudgetFrames: overBudget,
        withinBudget: ordered.length === 0 || p95 <= budgetMs,
      };
    },

    reset() {
      count = 0;
      next = 0;
      frames = 0;
      overBudget = 0;
      worst = 0;
    },
  };
}
