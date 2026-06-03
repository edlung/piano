import assert from "node:assert/strict";
import { createAudioPipelineCommand, safeBaseName } from "../apps/web/src/audio-command.js";

assert.equal(safeBaseName("My Song Final.mp3"), "My-Song-Final".toLowerCase());
assert.equal(safeBaseName("/tmp/Любимая песня.wav"), "любимая-песня");
assert.equal(safeBaseName("..."), "song");

const plan = createAudioPipelineCommand("My Song.mp3");
assert.equal(plan.output, "storage/generated/my-song.audio-job.json");
assert.equal(plan.workDir, "storage/generated/my-song.audio-work");
assert.equal(
  plan.command,
  "python3 -m workers.audio_analysis.audio_pipeline 'My Song.mp3' --out storage/generated/my-song.audio-job.json --work-dir storage/generated/my-song.audio-work",
);

const demucs = createAudioPipelineCommand("song.mp3", { runDemucs: true, realTranscription: true, mockTranscription: true });
assert.ok(demucs.command.includes("--run-demucs"));
assert.ok(demucs.command.includes("--real-transcription"));
assert.ok(demucs.command.includes("--mock-transcription"));

console.log("Audio command tests passed.");
