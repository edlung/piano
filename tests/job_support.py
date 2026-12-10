"""Shared fixtures for durable-job tests: temp SQLite DB and fake heavy backends.

Not collected by pytest (no ``_test`` suffix).  Fakes replace only the heavy
ML/yt-dlp boundary; the database, runner, executor, routes and lifecycle code
under test are the real implementations.
"""

from __future__ import annotations

import tempfile
import threading
import time
from pathlib import Path

from workers.api import db as db_module
from workers.api import job_runner
from workers.audio_analysis.audio_import import (
    AudioImportError,
    AudioToMidiResult,
    TimelineMidiNote,
    TimelineMidiTrack,
)
from workers.audio_analysis.managed_process import JobCancelled

MIDI_BYTES = b"MThd\x00\x00\x00\x06\x00\x01\x00\x01\x01\xe0MTrk\x00\x00\x00\x04\x00\xff/\x00"


class TempDatabase:
    """Point the DB layer at a fresh SQLite file (never storage/piano.db)."""

    def __init__(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="piano_jobs_")
        self.root = Path(self._tmp.name)
        self.path = self.root / "jobs.sqlite3"
        self._saved = (db_module.SQLITE_PATH, db_module.DATABASE_URL)

    def __enter__(self) -> TempDatabase:
        db_module.SQLITE_PATH = self.path
        db_module.DATABASE_URL = ""
        db_module._migrate_sqlite(self.path)
        return self

    def __exit__(self, *exc: object) -> None:
        db_module.SQLITE_PATH, db_module.DATABASE_URL = self._saved
        self._tmp.cleanup()


class FakeUpload:
    def prepare_upload(self, filename, content, job_dir, cancel_check=None, clip=None):
        job_dir = Path(job_dir)
        job_dir.mkdir(parents=True, exist_ok=True)
        wav = job_dir / "input.wav"
        wav.write_bytes(content or b"RIFF")
        return wav


class FakeYouTube:
    def __init__(self) -> None:
        self.urls: list[str] = []

    def extract_audio(self, url, job_dir, cancel_check=None, clip=None):
        self.urls.append(url)
        job_dir = Path(job_dir)
        job_dir.mkdir(parents=True, exist_ok=True)
        wav = job_dir / "input.wav"
        wav.write_bytes(b"RIFF-youtube")
        return wav


class FakeTranscriber:
    """Controllable stand-in for the ML transcription stage.

    Modes: ``ok``; ``fail`` (user-safe error); ``cooperative`` (runs until
    released, honours the cancellation check); ``noninterruptible`` (runs
    until released, ignores cancellation — like one model inference).
    """

    def __init__(self, mode: str = "ok") -> None:
        self.mode = mode
        self.calls = 0
        self.backends = []
        self.active = 0
        self.max_active = 0
        self.entered = threading.Event()
        self.release = threading.Event()
        self.exited = threading.Event()
        self._lock = threading.Lock()

    def transcribe_to_midi(self, input_wav, job_id, output_dir, run_demucs=False, cancel_check=None, backend="auto"):
        with self._lock:
            self.calls += 1
            self.backends.append(backend)
            self.active += 1
            self.max_active = max(self.max_active, self.active)
        self.entered.set()
        try:
            if self.mode == "fail":
                raise AudioImportError("No usable notes were detected.")
            if self.mode == "cooperative":
                deadline = time.monotonic() + 30
                while not self.release.is_set() and time.monotonic() < deadline:
                    if cancel_check is not None and cancel_check():
                        raise JobCancelled("cancelled")
                    time.sleep(0.02)
            elif self.mode == "noninterruptible":
                self.release.wait(timeout=30)
            output = Path(output_dir)
            output.mkdir(parents=True, exist_ok=True)
            midi = output / "output.mid"
            midi.write_bytes(MIDI_BYTES)
            track = TimelineMidiTrack(
                id=f"track_{job_id}",
                type="midi",
                name="Generated MIDI",
                source="audio_import",
                notes=[TimelineMidiNote(f"{job_id}-1", 60, 0.0, 1.0, 80, "right")],
                analysis={"tempo": 120, "key": "C", "duration": 1.0},
            )
            return AudioToMidiResult(midi_path=str(midi), song_ir=None, timeline_track=track, analysis=track.analysis)
        finally:
            with self._lock:
                self.active -= 1
            self.exited.set()


class FakeServices:
    """Install fake heavy services on the runner for the duration of a test."""

    def __init__(self, transcriber: FakeTranscriber) -> None:
        self.transcriber = transcriber
        self.youtube = FakeYouTube()
        self._saved = (
            job_runner.uploaded_audio_service,
            job_runner.youtube_audio_service,
            job_runner.audio_to_midi_service,
        )

    def __enter__(self) -> FakeServices:
        job_runner.uploaded_audio_service = FakeUpload()
        job_runner.youtube_audio_service = self.youtube
        job_runner.audio_to_midi_service = self.transcriber
        return self

    def __exit__(self, *exc: object) -> None:
        (
            job_runner.uploaded_audio_service,
            job_runner.youtube_audio_service,
            job_runner.audio_to_midi_service,
        ) = self._saved


class FastTiming:
    """Shorten lease/heartbeat/poll intervals so lease behaviour is testable."""

    def __init__(self, lease: float = 1.0, heartbeat: float = 0.2, poll: float = 0.05, max_processing: int = 1) -> None:
        self.values = {
            "JOB_LEASE_SECONDS": lease,
            "JOB_HEARTBEAT_SECONDS": heartbeat,
            "JOB_CONTROL_POLL_SECONDS": poll,
            "JOB_MAX_PROCESSING": max_processing,
        }
        self._saved = {name: getattr(job_runner, name) for name in self.values}

    def __enter__(self) -> FastTiming:
        for name, value in self.values.items():
            setattr(job_runner, name, value)
        return self

    def __exit__(self, *exc: object) -> None:
        for name, value in self._saved.items():
            setattr(job_runner, name, value)


async def create_queued_job(root: Path, job_id: str = "job_1", **overrides) -> str:
    job_dir = root / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    source = job_dir / "source"
    source.write_bytes(b"RIFF-source-" + job_id.encode())
    values = {
        "kind": db_module.JOB_KIND_AUDIO_IMPORT,
        "source_type": "file",
        "file_name": "song.wav",
        "file_path": str(source),
        "job_dir": str(job_dir),
        "status": db_module.JOB_STATUS_QUEUED,
        "stage": "queued",
    }
    values.update(overrides)
    outcome = await db_module.db_create_job(job_id, **values)
    assert outcome == "created", outcome
    return job_id


async def wait_for(predicate, timeout: float = 10.0, interval: float = 0.02):
    import asyncio

    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = await predicate()
        if result:
            return result
        await asyncio.sleep(interval)
    raise AssertionError("condition not met within timeout")
