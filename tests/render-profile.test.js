/**
 * Unit tests for render profiling (D6 acceptance: p95 ≤ 8 ms).
 */

import assert from "node:assert/strict";
import {
  DEFAULT_BUDGET_MS,
  createRenderProfile,
} from "../apps/web/src/render-profile.js";

assert.equal(DEFAULT_BUDGET_MS, 8);

// An empty profile claims nothing.
{
  const profile = createRenderProfile();
  const summary = profile.summary();
  assert.equal(summary.frames, 0);
  assert.equal(summary.p95, 0);
  assert.equal(summary.withinBudget, true, "no frames means no verdict to fail");
  assert.equal(profile.percentile(0.95), 0);
}

// Percentiles over a known distribution.
{
  const profile = createRenderProfile({ capacity: 100, budgetMs: 8 });
  for (let i = 1; i <= 100; i += 1) {
    profile.record(i / 10);           // 0.1 .. 10.0 ms
  }
  const summary = profile.summary();
  assert.equal(summary.frames, 100);
  assert.equal(summary.window, 100);
  assert.equal(round(summary.p50), 5);
  assert.equal(round(summary.p95), 9.5);
  assert.equal(round(summary.p99), 9.9);
  assert.equal(round(summary.max), 10);
  assert.equal(round(summary.meanMs), 5.05);
  assert.equal(summary.overBudgetFrames, 20, "frames above 8 ms are counted");
  assert.equal(summary.withinBudget, false, "p95 of 9.5 ms misses the 8 ms budget");
  assert.equal(round(profile.percentile(0.95)), 9.5);
}

// The ring keeps the recent window; an early spike leaves the percentiles but
// is still remembered as the worst frame.
{
  const profile = createRenderProfile({ capacity: 10, budgetMs: 8 });
  profile.record(120);
  for (let i = 0; i < 10; i += 1) {
    profile.record(2);
  }
  const summary = profile.summary();
  assert.equal(summary.frames, 11);
  assert.equal(summary.window, 10);
  assert.equal(summary.p95, 2);
  assert.equal(summary.withinBudget, true);
  assert.equal(summary.worst, 120, "the worst frame ever seen is kept");
  assert.equal(summary.overBudgetFrames, 1);
}

// Junk samples are ignored, and reset clears the verdict.
{
  const profile = createRenderProfile({ capacity: 4 });
  profile.record(Number.NaN);
  profile.record(-1);
  profile.record(undefined);
  assert.equal(profile.summary().frames, 0);
  profile.record(4);
  assert.equal(profile.summary().frames, 1);
  profile.reset();
  assert.equal(profile.summary().frames, 0);
  assert.equal(profile.summary().worst, 0);
}

console.log("Render profile tests passed.");

function round(value) {
  return Math.round(value * 1e9) / 1e9;
}
