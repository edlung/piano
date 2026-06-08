# Project status

## Current stage

The project is at **MVP stage 5d: Background audio processing**.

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
- MIDI parser and faithful piano-roll mapping.
- Falling-note piano roll (full 88 keys).
- Practice chunks, loops, count-in, metronome, wait mode.
- Right/left/both hand practice modes.
- Web MIDI and virtual keyboard input.
- Practice scoring and progress storage.
- Harmony analysis and chord-guided left hand.
- Manual note editor with timeline scrubbing.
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
- FastAPI backend: async server, CORS, proper REST API.
- API routes: `POST /api/audio-jobs`, `GET/POST /api/projects`, `GET/DELETE /api/projects/{id}`, `GET /api/health`.
- **PostgreSQL support**: `asyncpg` connection pool, JSONB columns, TIMESTAMPTZ.
- **Database driver abstraction**: `DATABASE_URL` env var selects PostgreSQL; falls back to SQLite for dev.
- **docker-compose.yml**: PostgreSQL 16 + Redis 7 Alpine for local development.
- `.python-version` for pyenv; `Makefile` with test/start/db-up/db-down/celery-worker targets.
- GitHub Actions CI pipeline (`test.yml`): JS + Python tests on push/PR.
- **Celery + Redis**: background audio transcription via `process_audio_job` task.
- **Async job polling**: `GET /api/audio-jobs/{id}` returns status (pending/processing/complete/failed).
- **Sync fallback**: if Redis unavailable, audio jobs process inline (no behaviour change).

## Not done yet

- User authentication and multi-user isolation.
- Deployable web application (Docker for the app, cloud hosting).
- Public song catalog with proper licensing.

## Current stage

**MVP stage 5d: Background audio processing.**

Celery + Redis handle audio transcription in background tasks.
The FastAPI endpoint enqueues jobs and the frontend polls for status.
Redis and PostgreSQL are available via `docker compose up -d`.
The app still works without them (SQLite + inline processing fallback).

Next: user authentication and multi-user isolation.
