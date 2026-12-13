# Project status

## Piano Trainer 1.0, 13 December 2026

See the [user guide and verification scope](../reports/V1_2026-12-13.md). Learner settings and best course results use a separate additive table, independent of the project format. The Mac mini keeps up to seven verified daily snapshots in the signed-in owner’s private home directory.

Motion is the default. Production and DEV use separate SQLite stores and local workers on the same Mac mini, with a shared transcription slot. See [operations](MAC_MINI.md), [release checks](RELEASE_CHECKLIST.md), [SQLite recovery](BACKUP_RESTORE.md) and the [improvement report](../reports/IMPROVEMENTS_2026-12-12.md).

## Previous architecture milestones

The project is working through
[reports/ARCHITECTURE_CONSENSUS_2026-10-11.md](../reports/ARCHITECTURE_CONSENSUS_2026-10-11.md)
(decisions D1-D8, four phases).  All four phases are implemented; the progress
ledger is [reports/implementation-progress.json](../reports/implementation-progress.json),
which also records what is measured and what is not.  Independent review was
dropped by the project owner on 2026-10-29, so "implemented" means the
executor's own tests and checks pass, not that a reviewer accepted it.

After the four phases, D1's remaining work was done: the behaviour owners the
decision asks for are extracted, and the state-store that was "either used or
deleted" is deleted.

Before that, the project was at **MVP stage 5d: Background audio processing**.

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

## Who owns what (D1)

The frontend is still Vanilla JS and Canvas; what changed is that the behaviour
has owners instead of one module holding all of it.  `main.js` wires the DOM and
orchestrates; it no longer owns the document, the attempt or the canvas.

| Owner | Module | Holds |
|---|---|---|
| Document | `document-controller.js` | song, time map, validation report, editable base and played arrangement, harmony, interval indexes, undo, document identity |
| Practice attempt | `practice-session.js` | live evaluation, judged notes, hit/miss/extra counts, progress key and record |
| Renderer | `renderer.js` | the roll's canvas, theme and layer caches, batched note fills, layout measurements, render profile |
| Transport | `transport.js` | the audio clock, lookahead scheduling, voice generations |
| Audio | `audio-engine.js` | sample loading, the bounded decoded cache, voices |
| Import | `audio-import.js`, `audio-import-ui.js` | the import lifecycle and its dialog |

Each owner is changed through named commands and is unit-tested without the
DOM: `tests/document-controller.test.js`, `tests/practice-session.test.js`,
`tests/renderer.test.js` (a fake 2D context), `tests/transport.test.js`.
`state.*` in `main.js` is now only the session the application itself keeps —
playback flags, selection, pointer gestures, input and latency.

## Transcription backends

The audio pipeline supports pluggable backends (auto-detected at runtime):

| Backend | Status | Description |
|---|---|---|
| `autocorr` | always available | Autocorrelation pitch tracking (no dependencies) |
| `librosa` | available | Improved DSP: chroma chords, HPSS, beat tracking |
| `basic_pitch` | optional | Spotify neural model for melody transcription |
| `piano_transcription` | optional | Piano-specific neural model (torch); `auto` prefers it when installed |
| `fake_heavy` | always available | Deterministic stand-in for a heavy model, for tests and E2E |

`AUDIO_TRANSCRIPTION_BACKEND` pins what `auto` resolves to.  Model packages are
detected without being imported, so a process that never transcribes does not
pay torch's import cost.

Use `--backend` to select: `python3 -m workers.audio_analysis.audio_pipeline song.mp3 --out job.json --real-transcription --backend librosa`

Or `--list-backends` to see what's available.

## Done

- Browser piano trainer UI.
- MIDI parser and faithful piano-roll mapping.
- Falling-note piano roll with a zoomable pitch window shared with the keys
  (the full 88 keys are one of its settings, not the only one).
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
- Project persistence supports local `.piano.json` files, pinned browser copies
  and opt-in profile sync in «Мои пьесы». The server checks ownership and
  revision numbers. Each browser can save a separate copy on conflict.
- «План» opens daily exercises, a per-measure map, rhythm and flow history,
  and the recording comparison. See [the test report](../reports/STUDIO_2026-12-12.md).
- `requirements.txt` with all Python dependencies; `.venv/`-based isolation.
- Per-note error tracking: missed notes and timing errors saved to localStorage.
- Exercise generation: interval isolation, rhythm drills, hands-separate, tempo ramp.
- FastAPI backend: async server, CORS, proper REST API.
- API routes: `POST /api/audio-jobs`, `GET/POST /api/projects`, `GET/PUT/DELETE /api/projects/{id}`, `GET /api/health`, `GET /api/performance`.
- **PostgreSQL support**: `asyncpg` connection pool, JSONB columns, TIMESTAMPTZ.
- **Database driver abstraction**: `DATABASE_URL` env var selects PostgreSQL; falls back to SQLite for dev.
- **docker-compose.yml**: PostgreSQL 16 + Redis 7 Alpine for local development.
- `.python-version` for pyenv; `Makefile` with test/start/db-up/db-down/celery-worker targets.
- GitHub Actions CI pipeline (`test.yml`): JS + Python tests on push/PR.
- **Celery + Redis**: background audio transcription via `process_audio_job` task.
- **Async job polling**: `GET /api/audio-jobs/{id}` returns status (pending/processing/complete/failed).
- **Sync fallback**: if Redis unavailable, audio jobs process inline (no behaviour change).

## Not done yet

- Public song catalog with proper licensing.

## Container and CI background

Docker production image and compose stack are ready, and CI runs JS, Python,
E2E, Docker and production-smoke jobs.  As of phase 4 every check gates: no
`|| true` anywhere in the pipeline, ruff and its formatter are installed and
blocking, mypy covers `workers/api`, `tsc --checkJs` covers `apps/web/src`, and
the migration gate applies, reverses and re-applies the head.

The frontend has real offline support: one service worker precaches exactly
what the build emits, never caches the API, and waits for the user before a new
version takes over.  `tests/e2e` runs against the built app served by FastAPI
with a throwaway database and the stand-in transcription backend.

JWT registration and login exist on the server, but no login UI is offered yet;
account-only flows are replaced by local file flows (D5).

Count-in and the metronome moved from the header into the practice row above
the keys, so they are reachable at phone width (measured at 390 px: both
toggles visible, 32 px tall, inside the viewport, and switchable).

Next: first production deploy, and the device measurements the acceptance
criteria ask for (first sound, renderer p95, working set, MIDI-to-speaker
latency).
