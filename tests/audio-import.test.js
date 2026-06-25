import assert from "node:assert/strict";
import {
  audioImportStageLabel,
  isSupportedAudioFile,
  isValidYouTubeUrl,
  timelineTrackToSong,
  validateAudioImportInput,
} from "../apps/web/src/audio-import.js";

assert.equal(isValidYouTubeUrl("https://www.youtube.com/watch?v=abc123"), true);
assert.equal(isValidYouTubeUrl("https://youtu.be/abc123"), true);
assert.equal(isValidYouTubeUrl("https://example.com/watch?v=abc123"), false);
assert.equal(isValidYouTubeUrl("file:///etc/passwd"), false);

assert.equal(isSupportedAudioFile("song.mp3"), true);
assert.equal(isSupportedAudioFile("song.wav"), true);
assert.equal(isSupportedAudioFile("movie.mp4"), false);

assert.equal(validateAudioImportInput({ url: "", file: null }), "Вставьте ссылку YouTube или загрузите аудиофайл.");
assert.equal(
  validateAudioImportInput({ url: "https://www.youtube.com/watch?v=abc123", file: { name: "song.mp3" } }),
  "Выберите что-то одно: ссылку YouTube или аудиофайл.",
);
assert.equal(validateAudioImportInput({ url: "https://www.youtube.com/watch?v=abc123", file: null }), "");
assert.equal(validateAudioImportInput({ url: "", file: { name: "song.flac" } }), "");

assert.equal(audioImportStageLabel("transcribing_melody"), "Транскрипция мелодии");
assert.equal(audioImportStageLabel("building_timeline_track"), "Сборка таймлайна");

const song = timelineTrackToSong({
  id: "track_job",
  name: "Generated MIDI",
  source: "audio_import",
  notes: [
    { id: "n1", pitch: 60, start: 0, duration: 0.5, velocity: 80, hand: "right" },
    { id: "n2", pitch: 48, start: 0, duration: 1, velocity: 70, hand: "left" },
  ],
  analysis: { tempo: 92, key: "A minor", duration: 2.1 },
});

assert.equal(song.title, "Generated MIDI");
assert.equal(song.sourceType, "audio_import");
assert.equal(song.tempoEvents[0].bpm, 92);
assert.equal(song.tracks[0].notes.length, 2);
assert.equal(song.durationBeats, 2.1 * 92 / 60);

const sparseTailSong = timelineTrackToSong({
  id: "track_sparse",
  name: "Sparse Tail",
  notes: [{ pitch: 60, start: 0, duration: 1, velocity: 20 }],
  analysis: { tempo: 120, duration: 10 },
});

assert.equal(sparseTailSong.durationBeats, 20);
assert.equal(sparseTailSong.notes[0].velocity, 20);
assert.ok(sparseTailSong.notes[0].confidence < 0.5);

console.log("Audio import frontend tests passed.");
