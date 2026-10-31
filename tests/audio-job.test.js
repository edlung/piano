import assert from "node:assert/strict";
import { audioJobStageSummary } from "../apps/web/src/audio-job.js";

const job = {
  status: "ready_for_review",
  source: { fileName: "song.mp3" },
  stages: [
    { id: "source_separation", name: "Demucs", status: "complete" },
    { id: "symbolic_draft", name: "Draft", status: "complete" },
  ],
};

assert.deepEqual(audioJobStageSummary(job).map((stage) => stage.status), ["complete", "complete"]);
assert.deepEqual(audioJobStageSummary(job).map((stage) => stage.name), ["Demucs", "Draft"]);
assert.deepEqual(audioJobStageSummary({ stages: [] }), []);
assert.deepEqual(audioJobStageSummary({}), [], "a job with no stages field at all (a restored project's audioJob never saved one) is just empty, not a crash");

console.log("Audio job adapter tests passed.");
