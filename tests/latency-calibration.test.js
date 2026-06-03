import assert from "node:assert/strict";
import {
  applyLatencyCorrection,
  cancelLatencyCalibration,
  createLatencyProfile,
  formatLatencyMs,
  latencyProgress,
  recordLatencyTap,
  startLatencyCalibration,
} from "../apps/web/src/latency-calibration.js";

let profile = createLatencyProfile({ requiredSamples: 4 });
profile = startLatencyCalibration(profile);

for (const beat of [0.1, 1.12, 2.11]) {
  const result = recordLatencyTap(profile, beat, 0.5);
  assert.equal(result.accepted, true);
  assert.equal(result.done, false);
  profile = result.profile;
}

const final = recordLatencyTap(profile, 3.12, 0.5);
assert.equal(final.accepted, true);
assert.equal(final.done, true);
assert.equal(final.profile.active, false);
assert.equal(Math.round(final.profile.latencyMs), 58);

const corrected = applyLatencyCorrection(4.11, final.profile.latencyMs, 0.5);
assert.equal(Math.round(corrected * 100), 400);

const rejected = recordLatencyTap(startLatencyCalibration(createLatencyProfile({ acceptanceBeats: 0.2 })), 1.75, 0.5);
assert.equal(rejected.accepted, false);

const cancelled = cancelLatencyCalibration(startLatencyCalibration(createLatencyProfile()));
assert.equal(cancelled.active, false);
assert.deepEqual(cancelled.samples, []);

assert.deepEqual(latencyProgress(startLatencyCalibration(createLatencyProfile({ requiredSamples: 3 }))), {
  active: true,
  collected: 0,
  required: 3,
  latencyMs: 0,
});
assert.equal(formatLatencyMs(42.4), "+42 ms");
assert.equal(formatLatencyMs(-12.1), "-12 ms");

console.log("Latency calibration tests passed.");
