# Project status

## Current stage

The project is at **MVP stage 5b: FastAPI backend**.

This means the app can already be used end-to-end for MIDI and for local
audio-analysis job creation with a proper async web framework:

1. load MIDI, Demo Song, Audio Job JSON, Arrangement JSON, Mock Audio, or an audio file through the FastAPI server;
2. create a beginner piano arrangement;
3. practice falling notes by chunks;
4. evaluate playing through MIDI/virtual keyboard input;
5. review low-confidence notes and chords;
6. accept, mute, or manually correct doubtful audio-derived material;
7. export MIDI, arrangement JSON, and practice report JSON;
8. preview original audio and Demucs stems in the browser;
9. save and load projects persistently via `/api/projects`.

## Transcription backends

The audio pipeline supports pluggable backends (auto-detected at runtime):

| Backend | Status | Description |
|---|---|---|
| `autocorr` | always available | Autocorrelation pitch tracking (no dependencies) |
| `librosa` | available | Improved DSP: chroma chords, HPSS, beat tracking |
| `basic_pitch` | not installed | Spotify neural model for melody transcription |

Use `--backend` to select: `python3 -m workers.audio_analysis.audio_pipeline song.mp3 --out job.json --real-transcription --backend librosa`

Or `--list-backends` to see what's available.

## Done

- Browser piano trainer UI.
- MIDI parser and beginner arranger.
- Falling-note piano roll.
- Practice chunks, loops, count-in, metronome, wait mode.
- Right/left/both hand practice modes.
- Web MIDI and virtual keyboard input.
- Practice scoring and progress storage.
- Harmony analysis and chord-guided left hand.
- Manual note editor.
- Fingering hints.
- Tutor focus.
- MIDI export.
- Arrangement JSON import/export.
- Practice report export.
- Audio job JSON import.
- Audio upload command generator.
- Local audio API server for `/api/audio-jobs`.
- Mock audio transcription job in the Python worker.
- Real Audio Transcription MVP in the Python worker.
- Direct WAV transcription without extra dependencies.
- MP3/M4A/FLAC/OGG/AAC normalization through `ffmpeg` when available.
- Confidence review for notes and chords.
- Manual review actions: accept note, accept chord, mute chord, edit chord.
- Review completion flow: accept all notes/chords and explicit complete status.
- Pluggable transcription backend architecture (autocorr, librosa, basic_pitch).
- librosa-based improved beat tracking, HPSS-assisted melody/bass, chroma chord recognition.
- Demucs stem mapping: stems directory is passed to backends for stem-aware transcription.
- Audio/stem preview in web UI with HTML5 `<audio>` players.
- Project persistence: save/load/delete projects via `POST/GET/DELETE /api/projects`.
- `requirements.txt` with all Python dependencies; `.venv/`-based isolation.
- Per-note error tracking: missed notes and timing errors saved to localStorage.
- Exercise generation: interval isolation, rhythm drills, hands-separate, tempo ramp.
- FastAPI backend: async server, SQLite storage, CORS, proper REST API.
- API routes: `POST /api/audio-jobs`, `GET /api/projects`, `POST /api/projects`, `DELETE /api/projects/{id}`.

## Not done yet

- User authentication and multi-project management.
- Background audio processing (Celery/Redis).
- Deployable web application (Docker, cloud hosting).
- PostgreSQL migration.

## Next recommended milestone

**MVP stage 5: Production backend + dedicated ML models.**

1. Set up FastAPI with proper routing, async workers, and PostgreSQL.
2. Integrate Demucs + Basic Pitch + dedicated bass/chord models when Python 3.14 wheels are available.
3. Add user authentication and multi-project management.
4. Add exercise generation from error patterns.
5. Deploy as a real web application.
