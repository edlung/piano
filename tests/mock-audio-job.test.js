import assert from "node:assert/strict";
import { createMockAudioJob } from "../apps/web/src/mock-audio-job.js";

const job = createMockAudioJob();

// --- Top-level structure ---

assert.equal(job.version, 1, "Version is 1");
assert.equal(job.status, "ready_for_review", "Status is ready_for_review");
assert.ok(job.source, "Has source object");
assert.equal(job.source.fileName, "mock-audio.mp3", "Source file name");
assert.equal(job.source.mimeType, "audio/mpeg", "Source MIME type");

// --- Stages ---

assert.ok(Array.isArray(job.stages), "Stages is an array");
assert.equal(job.stages.length, 6, "6 stages in mock job");

const stageIds = job.stages.map((s) => s.id);
assert.deepEqual(stageIds, [
  "normalize_audio",
  "source_separation",
  "melody_extraction",
  "bass_extraction",
  "chord_recognition",
  "symbolic_draft",
], "Correct stage order and IDs");

// Check each stage has required fields
for (const stage of job.stages) {
  assert.equal(typeof stage.id, "string", `Stage ${stage.id} has string id`);
  assert.equal(typeof stage.name, "string", `Stage ${stage.id} has string name`);
  assert.equal(typeof stage.status, "string", `Stage ${stage.id} has string status`);
  assert.ok(typeof stage.output === "object" && stage.output !== null, `Stage ${stage.id} has output object`);
}

// --- Melody stage ---

const melodyStage = job.stages.find((s) => s.id === "melody_extraction");
assert.ok(melodyStage, "Melody stage exists");
assert.equal(melodyStage.status, "complete", "Melody stage is complete");
assert.equal(melodyStage.output.trackRole, "melody", "Melody stage trackRole is melody");
assert.ok(Array.isArray(melodyStage.output.events), "Melody events is an array");
assert.equal(melodyStage.output.events.length, 16, "16 melody notes");

// Check melody note structure
for (const note of melodyStage.output.events) {
  assert.equal(typeof note.pitch, "number", "Note has numeric pitch");
  assert.ok(note.pitch >= 21 && note.pitch <= 108, `Pitch ${note.pitch} in piano range`);
  assert.equal(typeof note.startBeat, "number", "Note has numeric startBeat");
  assert.equal(typeof note.durationBeats, "number", "Note has numeric durationBeats");
  assert.equal(typeof note.velocity, "number", "Note has numeric velocity");
  assert.equal(typeof note.confidence, "number", "Note has numeric confidence");
  assert.equal(note.source, "audio", "Note source is audio");
}

// Verify specific melody notes for correctness
assert.equal(melodyStage.output.events[0].pitch, 64, "First melody note is E4");
assert.equal(melodyStage.output.events[0].startBeat, 0, "First melody note at beat 0");
assert.equal(melodyStage.output.events[0].confidence, 0.74, "First melody note confidence");

// --- Bass stage ---

const bassStage = job.stages.find((s) => s.id === "bass_extraction");
assert.ok(bassStage, "Bass stage exists");
assert.equal(bassStage.status, "complete", "Bass stage is complete");
assert.equal(bassStage.output.trackRole, "bass", "Bass stage trackRole is bass");
assert.equal(bassStage.output.events.length, 4, "4 bass notes");

// Verify bass notes
assert.equal(bassStage.output.events[0].pitch, 40, "First bass note is E2");
assert.equal(bassStage.output.events[1].pitch, 45, "Second bass note is A2");
assert.equal(bassStage.output.events[2].pitch, 47, "Third bass note is B2");

// --- Chords stage ---

const chordStage = job.stages.find((s) => s.id === "chord_recognition");
assert.ok(chordStage, "Chord stage exists");
assert.equal(chordStage.status, "complete", "Chord stage is complete");
assert.equal(chordStage.output.chords.length, 4, "4 chords");

// Check chord structure
for (const chord of chordStage.output.chords) {
  assert.equal(typeof chord.root, "string", "Chord has string root");
  assert.equal(typeof chord.quality, "string", "Chord has string quality");
  assert.equal(typeof chord.startBeat, "number", "Chord has numeric startBeat");
  assert.equal(typeof chord.durationBeats, "number", "Chord has numeric durationBeats");
  assert.equal(typeof chord.confidence, "number", "Chord has numeric confidence");
}

// Verify chord progression
assert.equal(chordStage.output.chords[0].root, "E", "First chord root E");
assert.equal(chordStage.output.chords[0].quality, "min", "First chord quality min");
assert.equal(chordStage.output.chords[1].root, "A", "Second chord root A");
assert.equal(chordStage.output.chords[2].root, "B", "Third chord root B");
assert.equal(chordStage.output.chords[3].root, "E", "Fourth chord root E");

// --- Symbolic draft ---

assert.ok(job.symbolicDraft, "Has symbolicDraft");
assert.equal(job.symbolicDraft.id, "mock-audio", "Draft id");
assert.equal(job.symbolicDraft.title, "Mock Audio Draft", "Draft title");
assert.equal(job.symbolicDraft.sourceType, "audio", "Draft source type");
assert.ok(job.symbolicDraft.requiresManualReview, "Requires manual review");

// Tempo map
assert.ok(Array.isArray(job.symbolicDraft.tempoMap), "Draft has tempoMap");
assert.equal(job.symbolicDraft.tempoMap[0].bpm, 96, "Draft tempo 96 bpm");

// Key map
assert.ok(Array.isArray(job.symbolicDraft.keyMap), "Draft has keyMap");
assert.equal(job.symbolicDraft.keyMap[0].tonic, "E", "Key tonic E");
assert.equal(job.symbolicDraft.keyMap[0].mode, "minor", "Key mode minor");
assert.equal(job.symbolicDraft.keyMap[0].confidence, 0.72, "Key confidence");

// --- Mock stages have mock flag ---

for (const stage of job.stages) {
  assert.equal(stage.output.mock, true, `Stage ${stage.id} has mock=true`);
}

// --- Mock notes in stage output ---

const normalizeStage = job.stages.find((s) => s.id === "normalize_audio");
assert.equal(normalizeStage.output.target, "wav 44.1kHz", "Normalize target is wav 44.1kHz");

// --- Idempotent: calling twice gives independent objects ---

const job2 = createMockAudioJob();
assert.notStrictEqual(job, job2, "Each call returns a new object");
assert.notStrictEqual(job.stages, job2.stages, "Stages arrays are independent");
assert.notStrictEqual(job.symbolicDraft, job2.symbolicDraft, "Drafts are independent");

// But they have the same structure
assert.deepEqual(job.stages.length, job2.stages.length, "Same number of stages");

console.log("Mock audio job tests passed.");
