import assert from "node:assert/strict";
import {
  audioImportStageLabel,
  friendlyImportError,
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

assert.equal(audioImportStageLabel("transcribing_melody"), "Распознаём ноты");
assert.equal(audioImportStageLabel("building_timeline_track"), "Собираем ноты");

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
// D2: a quiet note is not an uncertain note — confidence the transcription
// did not report stays unknown instead of being derived from velocity.
assert.equal(sparseTailSong.notes[0].confidence, null);

// ---------------------------------------------------------------------------
// D2: confidence and velocity are independent values
// ---------------------------------------------------------------------------

const confidenceSong = timelineTrackToSong({
  id: "track_conf",
  name: "Confidence",
  notes: [
    { id: "c1", pitch: 60, start: 0, duration: 1, velocity: 120 },                 // loud, unknown
    { id: "c2", pitch: 62, start: 1, duration: 1, velocity: 20, confidence: 0.9 }, // quiet, confident
    { id: "c3", pitch: 64, start: 2, duration: 1, velocity: 70, confidence: "x" }, // unusable
  ],
  analysis: { tempo: 100 },
});

assert.equal(confidenceSong.notes[0].confidence, null, "a loud note is not a confident note");
assert.equal(confidenceSong.notes[0].velocity, 120);
assert.equal(confidenceSong.notes[1].confidence, 0.9, "a quiet note keeps its high confidence");
assert.equal(confidenceSong.notes[1].velocity, 20);
assert.equal(confidenceSong.notes[2].confidence, null);

// Server failures arrive in English and are shown in Russian, with advice
// that matches the cause.
assert.match(
  friendlyImportError("The transcription model took too long on this recording. Please try a shorter part of it."),
  /слишком долго.*покороче/,
);
assert.match(friendlyImportError("The transcription model failed on this recording. Please try the other model."), /другую модель/);
assert.match(
  friendlyImportError("The selected transcription model is not installed on the server (Transkun V2 is not installed on the server.)"),
  /не установлена/,
);
assert.match(friendlyImportError("ffmpeg is required to prepare audio."), /ffmpeg/);
assert.match(friendlyImportError("Invalid clip range: the clip is shorter than 3 seconds."), /вырезать отрывок/);
assert.equal(friendlyImportError("Уже по-русски"), "Уже по-русски");
assert.equal(friendlyImportError(""), "Что-то пошло не так. Попробуйте ещё раз.");

console.log("Audio import frontend tests passed.");
