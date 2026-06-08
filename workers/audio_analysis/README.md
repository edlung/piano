# Audio Analysis Worker

This worker is the MP3/WAV pipeline contract and Real Audio Transcription MVP.

Current status: real-audio MVP runner. It validates an audio input, records
local backend availability, creates an artifact manifest, and can write either
a model-ready job contract or a reviewable symbolic draft from real audio:

1. audio normalization;
2. Demucs source separation;
3. vocal melody extraction;
4. bass note extraction;
5. chord recognition;
6. symbolic music draft.

Run:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 --output storage/generated/song.audio-job.json
```

Short alias:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 --out storage/generated/song.audio-job.json
```

The default output has `status: "needs_models"` until transcription is
requested. The job now includes:

- `environment.tools.ffmpeg`, `environment.tools.ffprobe`, and `environment.tools.demucs`;
- `artifacts.workspace`, `artifacts.normalizedAudio`, `artifacts.stems`;
- a Demucs command plan in the `source_separation` stage.

To run the Real Audio Transcription MVP:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 \
  --out storage/generated/song.real.audio-job.json \
  --work-dir storage/generated/song.audio-work \
  --real-transcription
```

For WAV files, the worker can read PCM directly. For MP3/M4A/FLAC/OGG/AAC,
`ffmpeg` must be available so the worker can normalize the source to mono WAV.
The MVP uses simple onset/tempo estimation, autocorrelation pitch tracking for
melody/bass candidates, and coarse chord inference from detected notes. It is a
draft generator for the existing Review UI, not a final transcription engine.

To choose the artifact workspace:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 \
  --out storage/generated/song.audio-job.json \
  --work-dir storage/generated/song.audio-work
```

If Demucs is installed and you want the worker to run source separation:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 \
  --out storage/generated/song.audio-job.json \
  --work-dir storage/generated/song.audio-work \
  --run-demucs
```

This creates stems for downstream melody, bass, and harmony recognition. The
current real transcription MVP still uses the full mix; future model adapters
can replace the simple tracker with stem-aware melody, bass, and chord models.

For end-to-end web UI testing without ML models, generate deterministic mock
events:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 --output storage/generated/song.mock.audio-job.json --mock-transcription
```

This keeps the worker honest by marking simulated stages as mocked while still
emitting melody, bass, and chord events that the web app can arrange.

## AI MP3 to MIDI SongIR module

The production transcription module exposes a canonical SongIR-first API:

```python
from workers.audio_analysis import TranscriptionConfig, transcribe_song

result = transcribe_song(
    "song.mp3",
    TranscriptionConfig(
        run_demucs=True,
        backend="auto",
    ),
)

result.song_ir
result.midi_file
result.chords
result.tempo
result.key
```

Pipeline stages:

1. import MP3/WAV/FLAC/M4A into mono 44.1 kHz WAV;
2. separate HTDemucs stems into vocals, bass, drums, other;
3. analyze BPM, beat grid, downbeats, key, time signature, and coarse sections;
4. extract piano notes with `piano_transcription_inference` for piano-only imports, with Basic Pitch/librosa/autocorrelation fallback;
5. extract simplified bass/root notes;
6. detect supported chord qualities from accompaniment plus melody/bass context;
7. build canonical `SongIR`;
8. export multi-track MIDI: Melody, Bass, Chord Guide, Metadata;
9. clean ghost notes, duplicates, vocal slides, short notes, octave errors, and sustained fragments;
10. export MIDI, SongIR JSON, and result JSON.

The module is intentionally piano-learning oriented. It prioritizes recognizable
melody, stable harmony, rhythm, playability, and noise reduction over dense
instrument-by-instrument transcription. When optional ML/DSP dependencies are
missing, it falls back to deterministic local analysis so the app can still
generate a reviewable draft.

The web app can already import model-filled stage outputs. A future worker may
either fill `symbolicDraft.tracks` directly or emit events from individual
stages:

```json
{
  "stages": [
    {
      "id": "melody_extraction",
      "status": "complete",
      "output": {
        "trackRole": "melody",
        "events": [{ "pitch": 64, "startBeat": 0, "durationBeats": 1, "confidence": 0.72 }]
      }
    },
    {
      "id": "bass_extraction",
      "status": "complete",
      "output": {
        "trackRole": "bass",
        "events": [{ "pitch": 40, "startBeat": 0, "durationBeats": 2, "confidence": 0.81 }]
      }
    },
    {
      "id": "chord_recognition",
      "status": "complete",
      "output": {
        "chords": [{ "root": "C", "quality": "maj", "beat": 0, "duration": 4, "confidence": 0.76 }]
      }
    }
  ],
  "symbolicDraft": {
    "title": "song",
    "tempoMap": [{ "beat": 0, "bpm": 104 }],
    "tracks": [],
    "chords": []
  }
}
```

## Local API server

For direct uploads from the web UI, run:

```sh
python3 -m workers.audio_analysis.audio_server --port 4173
```

This serves the repo like `python3 -m http.server`, plus:

```text
POST /api/audio-jobs
```

The endpoint accepts multipart form data:

- `audio`: MP3/WAV/FLAC/M4A/AAC/OGG file;
- `mockTranscription`: optional `1` for deterministic test notes;
- `realTranscription`: optional `1` to run the real-audio MVP;
- `runDemucs`: optional `1` to run Demucs when installed.

It saves uploads under `storage/uploads`, writes generated jobs under
`storage/generated`, and returns the complete job JSON to the browser.
