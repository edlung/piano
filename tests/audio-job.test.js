import assert from "node:assert/strict";
import { audioJobIsArrangable, audioJobStageSummary, parseAudioJob } from "../apps/web/src/audio-job.js";
import { createMockAudioJob } from "../apps/web/src/mock-audio-job.js";

const job = {
  status: "ready_for_review",
  source: { fileName: "song.mp3" },
  stages: [
    { id: "source_separation", name: "Demucs", status: "complete" },
    { id: "symbolic_draft", name: "Draft", status: "complete" },
  ],
  symbolicDraft: {
    title: "song",
    sourceType: "audio",
    tempoMap: [{ beat: 0, bpm: 96 }],
    tracks: [
      {
        id: "melody",
        role: "melody",
        notes: [{ pitch: 60, startBeat: 0, durationBeats: 1, confidence: 0.7 }],
      },
    ],
    chords: [{ root: "C", quality: "maj", startBeat: 0, durationBeats: 4, confidence: 0.8 }],
    requiresManualReview: true,
  },
};

const parsed = parseAudioJob(JSON.stringify(job));
assert.equal(parsed.song.title, "song");
assert.equal(parsed.song.sourceType, "audio");
assert.equal(parsed.song.notes.length, 1);
assert.equal(parsed.harmony.chords.length, 1);
assert.equal(audioJobIsArrangable(parsed), true);
assert.deepEqual(audioJobStageSummary(job).map((stage) => stage.status), ["complete", "complete"]);

const empty = parseAudioJob(JSON.stringify({ symbolicDraft: { title: "empty", tracks: [], chords: [] } }));
assert.equal(audioJobIsArrangable(empty), false);

const stagedJob = parseAudioJob(JSON.stringify({
  source: { fileName: "staged.mp3" },
  stages: [
    {
      id: "melody_extraction",
      name: "Melody",
      status: "complete",
      output: {
        trackRole: "melody",
        events: [
          { pitch: 64, startBeat: 0, durationBeats: 1, confidence: 0.72 },
          { pitch: 67, startBeat: 1, durationBeats: 1, confidence: 0.68 },
        ],
      },
    },
    {
      id: "bass_extraction",
      name: "Bass",
      status: "complete",
      output: {
        trackRole: "bass",
        events: [{ pitch: 40, startBeat: 0, durationBeats: 2, confidence: 0.81 }],
      },
    },
    {
      id: "chord_recognition",
      name: "Chords",
      status: "complete",
      output: {
        chords: [{ root: "C", quality: "maj", beat: 0, duration: 4, confidence: 0.76 }],
      },
    },
  ],
  symbolicDraft: {
    title: "staged",
    tempoMap: [{ beat: 0, bpm: 104 }],
    tracks: [],
    chords: [],
  },
}));

assert.equal(stagedJob.song.tracks.length, 2);
assert.deepEqual(stagedJob.song.tracks.map((track) => track.role), ["melody", "bass"]);
assert.equal(stagedJob.song.notes.length, 3);
assert.equal(stagedJob.harmony.chords.length, 1);
assert.equal(stagedJob.harmony.chords[0].startBeat, 0);
assert.equal(audioJobIsArrangable(stagedJob), true);

const mockJob = parseAudioJob(JSON.stringify(createMockAudioJob()));
assert.equal(mockJob.song.title, "Mock Audio Draft");
assert.deepEqual(mockJob.song.tracks.map((track) => [track.role, track.notes.length]), [["melody", 16], ["bass", 4]]);
assert.equal(mockJob.harmony.chords.length, 4);
assert.equal(mockJob.harmony.key.tonic, "E");
assert.equal(audioJobIsArrangable(mockJob), true);

console.log("Audio job adapter tests passed.");
