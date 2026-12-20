"""Audio import services for YouTube/file -> MIDI -> timeline workflows."""

from __future__ import annotations

import logging
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import uuid
import wave
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from workers.audio_analysis.audio_io import SUPPORTED_SAMPLE_WIDTHS, read_wav_info
from workers.audio_analysis.ensemble import apply_tempo, consensus, silent_tail, write_timeline
from workers.audio_analysis.managed_process import (
    JobCancelled,
    cancellation_scope,
    checkpoint,
    run_managed,
)
from workers.audio_analysis.performance_analysis import capture_pedal, compare, envelope, pedal_curve, separate_hands
from workers.audio_analysis.song_transcriber import (
    BassNote,
    MelodyNote,
    SharedPreparation,
    SongIR,
    TranscriptionConfig,
    TranscriptionResult,
    export_midi,
    transcribe_song,
)

MAX_AUDIO_DURATION_SECONDS = 600
# A clip of the recording to transcribe: (start, end) in seconds, either open.
ClipRange = tuple[float | None, float | None]
MIN_CLIP_SECONDS = 3.0
MAX_AUDIO_SIZE_MB = 100
TEMP_FILE_TTL_HOURS = 24
# Default backends — overridable per job via run_demucs flag.
#   run_demucs=True  → basic_pitch (stems separated, each processed individually)
#   run_demucs=False → piano_transcription (full-range piano model, best for solo piano)
PRIMARY_AUDIO_IMPORT_BACKEND = "auto"
DEMUCS_AUDIO_IMPORT_BACKEND = "auto"
FALLBACK_AUDIO_IMPORT_BACKEND = "auto"
QUANTIZE_GRID = "1/64"
MIN_NOTE_DURATION_MS = 30
MERGE_GAP_MS = 15

SUPPORTED_UPLOAD_SUFFIXES = {".mp3", ".wav", ".flac", ".m4a"}
ALLOWED_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}
# Besides /watch?v=<id>, these paths show exactly one video.
YOUTUBE_VIDEO_PATHS = {"shorts", "live", "embed"}
# Embedded players of a whole playlist and of whatever a channel streams now.
YOUTUBE_EMBEDDED_LISTS = {"videoseries", "live_stream"}

STAGE_PROGRESS = {
    "queued": 0,
    "downloading_audio": 10,
    "validating_audio": 20,
    "converting_audio": 30,
    "separating_stems": 45,
    "detecting_tempo": 55,
    "transcribing_melody": 70,
    "detecting_chords": 78,
    "astra_vision": 80,
    "astra_arrange": 83,
    "cleaning_midi": 85,
    "building_timeline_track": 95,
    "completed": 100,
    "failed": 100,
}

STAGE_MESSAGES = {
    "queued": "Queued audio import.",
    "downloading_audio": "Downloading audio...",
    "validating_audio": "Validating audio...",
    "converting_audio": "Preparing audio...",
    "separating_stems": "Separating stems...",
    "detecting_tempo": "Detecting tempo...",
    "transcribing_melody": "Transcribing melody...",
    "detecting_chords": "Detecting chords...",
    "cleaning_midi": "Cleaning MIDI...",
    "building_timeline_track": "Adding MIDI to timeline...",
    "completed": "Done.",
    "failed": "Audio import failed.",
}


class AudioImportError(ValueError):
    """User-safe audio import failure."""


LOGGER = logging.getLogger(__name__)

AUDIO_TOO_LONG_MESSAGE = "The audio is too long. Please use a file shorter than 10 minutes."
AUDIO_TOO_LARGE_MESSAGE = "The audio file is too large."
MODEL_TIMEOUT_MESSAGE = "The transcription model took too long on this recording. Please try a shorter part of it."
MODEL_CRASHED_MESSAGE = "The transcription model failed on this recording. Please try the other model."


def explain_transcription_error(error: BaseException) -> AudioImportError | None:
    """Turn a known low-level transcription failure into a user-safe error.

    Without this every one of them reached the user as "Transcription failed.",
    which also suggested trying another model when the real fix was a shorter
    clip (model timeout) or a server setup problem (missing model or ffmpeg).
    Returns ``None`` for anything not recognised, which stays generic.
    """
    if isinstance(error, AudioImportError):
        return None
    if isinstance(error, subprocess.TimeoutExpired):
        return AudioImportError(MODEL_TIMEOUT_MESSAGE)
    if isinstance(error, subprocess.CalledProcessError):
        return AudioImportError(MODEL_CRASHED_MESSAGE)
    if isinstance(error, RuntimeError):
        text = str(error)
        if "ffmpeg is required" in text:
            return AudioImportError("ffmpeg is required to prepare audio.")
        if "is not installed" in text:
            return AudioImportError(f"The selected transcription model is not installed on the server ({text})")
    return None


# Cancellation is one exception type across both pipeline contracts.
AudioImportCancelled = JobCancelled

YT_DLP_TIMEOUT_SECONDS = float(os.getenv("YT_DLP_TIMEOUT_SECONDS", "600"))
FFMPEG_TIMEOUT_SECONDS = float(os.getenv("FFMPEG_TIMEOUT_SECONDS", "300"))


@dataclass(slots=True)
class TimelineMidiNote:
    id: str
    pitch: int
    start: float
    duration: float
    velocity: int
    hand: str
    confidence: float = 0.5


@dataclass(slots=True)
class TimelineMidiTrack:
    id: str
    type: str
    name: str
    source: str
    notes: list[TimelineMidiNote]
    analysis: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class AudioToMidiResult:
    midi_path: str
    song_ir: SongIR
    timeline_track: TimelineMidiTrack
    analysis: dict[str, Any]


def new_job_id() -> str:
    """Collision-resistant job id (full 128-bit UUID)."""
    return f"job_{uuid.uuid4().hex}"


def _raise_if_cancelled(cancel_check: Callable[[], bool] | None) -> None:
    checkpoint(cancel_check)


def sanitize_filename(filename: str) -> str:
    """Make an uploaded name safe to store, keeping its extension.

    The stem and the extension are cleaned apart: a stem without Latin letters
    ("Прелюдия.wav") disappears completely, and stripping the leftovers from the
    whole name used to take the dot with them, leaving a file called "wav".
    """
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", Path(filename).name).rstrip(".-")
    stem, dot, extension = name.rpartition(".")
    if not dot:
        return name.strip(".-") or "audio"
    return f"{stem.strip('.-') or 'audio'}.{extension}"


def validate_youtube_url(url: str) -> str:
    parsed = urlparse((url or "").strip())
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in {"http", "https"} or host not in ALLOWED_YOUTUBE_HOSTS:
        raise AudioImportError("Invalid YouTube URL.")
    if parsed.username or parsed.password:
        raise AudioImportError("Invalid YouTube URL.")
    # Only pages of a single video: a channel, a playlist or search results
    # would make the downloader fetch the whole list.  The browser applies the
    # same rule in isValidYouTubeUrl (apps/web/src/audio-import.js).
    path = parsed.path.strip("/")
    if host == "youtu.be":
        video = path
    elif path == "watch":
        video = parse_qs(parsed.query).get("v", [""])[0]
    else:
        page, _, video = path.partition("/")
        if page not in YOUTUBE_VIDEO_PATHS:
            video = ""
    if not re.fullmatch(r"[A-Za-z0-9_-]+", video) or video in YOUTUBE_EMBEDDED_LISTS:
        raise AudioImportError("Invalid YouTube URL.")
    return parsed.geturl()


def parse_quantize_grid(value: str) -> float:
    if value == "1/16":
        return 0.25
    if value == "1/8":
        return 0.5
    if value == "1/32":
        return 0.125
    if value == "1/64":
        return 0.0625
    return 0.25


class YouTubeAudioService:
    """Validate and download YouTube audio into a job-specific temp directory.

    Storage policy: downloaded source audio is placed under the job temp
    directory outside the public web root. It is intermediate-only and should
    be removed by scheduled cleanup after TEMP_FILE_TTL_HOURS. The API never
    exposes the source audio path or a source-audio download URL.
    """

    def __init__(
        self,
        max_duration_seconds: int = MAX_AUDIO_DURATION_SECONDS,
        max_size_mb: int = MAX_AUDIO_SIZE_MB,
        runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
    ) -> None:
        self.max_duration_seconds = max_duration_seconds
        self.max_size_mb = max_size_mb
        self.runner = runner

    def validate_url(self, url: str) -> str:
        return validate_youtube_url(url)

    def extract_audio(
        self,
        url: str,
        job_dir: Path,
        cancel_check: Callable[[], bool] | None = None,
        clip: ClipRange | None = None,
    ) -> Path:
        safe_url = self.validate_url(url)
        wanted = self._match_filter(clip)
        job_dir.mkdir(parents=True, exist_ok=True)
        output_template = job_dir / "youtube-source.%(ext)s"
        command = [
            sys.executable,
            "-m",
            "yt_dlp",
            "--ignore-config",
            "--no-playlist",
        ]
        # Use this environment's downloader and its bundled challenge solver.
        # Node is installed on the app host, but yt-dlp only enables Deno by
        # default. Without a JS runtime YouTube can return unusable URLs (403).
        node = shutil.which("node")
        if node:
            command.extend(["--js-runtimes", f"node:{node}"])
        command.extend(
            [
                "--no-cache-dir",
                # Keep the compressed stream: the size limit is about the
                # download.  Unpacked to WAV, 48 kHz stereo reaches 100 MB in
                # nine minutes; convert_to_wav makes the small mono file.
                "--format",
                "bestaudio/best",
                "--max-filesize",
                f"{self.max_size_mb}M",
                "--match-filter",
                wanted,
                "-o",
                str(output_template),
                safe_url,
            ]
        )
        try:
            result = run_cancellable(
                command, runner=self.runner, cancel_check=cancel_check, timeout=YT_DLP_TIMEOUT_SECONDS
            )
        except FileNotFoundError as exc:
            raise AudioImportError("yt-dlp is not installed on the server.") from exc
        except subprocess.TimeoutExpired as exc:
            raise AudioImportError("Downloading audio from YouTube took too long.") from exc
        except subprocess.CalledProcessError as exc:
            raise AudioImportError("Could not download audio from this YouTube link.") from exc

        # A download stopped by --max-filesize leaves its beginning as ".part".
        candidates = [path for path in sorted(job_dir.glob("youtube-source.*")) if path.suffix != ".part"]
        if not candidates:
            raise AudioImportError(self._explain_skip(result.stdout or ""))
        source = candidates[0]
        self._validate_size(source)
        return self.convert_to_wav(source, job_dir / "input.wav", cancel_check=cancel_check, clip=clip)

    def _match_filter(self, clip: ClipRange | None) -> str:
        """What yt-dlp may download: the time limit is about the part in use.

        convert_to_wav checks the exact length of that part afterwards.
        """
        start, end = clip or (None, None)
        start = start or 0.0
        if end is None:
            return f"duration <= {math.ceil(self.max_duration_seconds + start)}"
        if end - start > self.max_duration_seconds:
            raise AudioImportError(AUDIO_TOO_LONG_MESSAGE)
        return "!is_live"

    @staticmethod
    def _explain_skip(output: str) -> str:
        """Name the limit that stopped yt-dlp: it skips a video with exit code 0."""
        if "larger than max-filesize" in output:
            return AUDIO_TOO_LARGE_MESSAGE
        if "does not pass filter (duration" in output:
            return AUDIO_TOO_LONG_MESSAGE
        return "Could not download audio from this YouTube link."

    def convert_to_wav(
        self,
        source: Path,
        target: Path,
        cancel_check: Callable[[], bool] | None = None,
        clip: ClipRange | None = None,
    ) -> Path:
        return convert_to_wav(source, target, self.runner, cancel_check=cancel_check, clip=clip)

    def _validate_size(self, path: Path) -> None:
        max_bytes = self.max_size_mb * 1024 * 1024
        if path.stat().st_size > max_bytes:
            raise AudioImportError(AUDIO_TOO_LARGE_MESSAGE)


class UploadedAudioService:
    """Validate uploaded audio and normalize it into a job temp directory."""

    def __init__(
        self,
        max_duration_seconds: int = MAX_AUDIO_DURATION_SECONDS,
        max_size_mb: int = MAX_AUDIO_SIZE_MB,
        runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
    ) -> None:
        self.max_duration_seconds = max_duration_seconds
        self.max_size_mb = max_size_mb
        self.runner = runner

    def validate_filename(self, filename: str) -> str:
        safe = sanitize_filename(filename)
        suffix = Path(safe).suffix.lower()
        if suffix not in SUPPORTED_UPLOAD_SUFFIXES:
            raise AudioImportError("This file format is not supported.")
        return safe

    def save_temporary_file(self, filename: str, content: bytes, job_dir: Path) -> Path:
        safe = self.validate_filename(filename)
        if not content:
            raise AudioImportError("The uploaded audio file is empty.")
        max_bytes = self.max_size_mb * 1024 * 1024
        if len(content) > max_bytes:
            raise AudioImportError(AUDIO_TOO_LARGE_MESSAGE)
        job_dir.mkdir(parents=True, exist_ok=True)
        source = job_dir / safe
        source.write_bytes(content)
        return source

    def prepare_upload(
        self,
        filename: str,
        content: bytes,
        job_dir: Path,
        cancel_check: Callable[[], bool] | None = None,
        clip: ClipRange | None = None,
    ) -> Path:
        source = self.save_temporary_file(filename, content, job_dir)
        wav_path = convert_to_wav(source, job_dir / "input.wav", self.runner, cancel_check=cancel_check, clip=clip)
        duration = audio_duration_seconds(wav_path)
        if duration > self.max_duration_seconds:
            raise AudioImportError(AUDIO_TOO_LONG_MESSAGE)
        return wav_path


class AudioToMidiService:
    """Run audio transcription and turn the result into a timeline track."""

    def __init__(
        self,
        transcriber: Callable[[str | Path, TranscriptionConfig], TranscriptionResult] = transcribe_song,
    ) -> None:
        self.transcriber = transcriber

    def transcribe_to_midi(
        self,
        input_wav_path: str,
        job_id: str,
        output_dir: Path | None = None,
        run_demucs: bool = False,
        cancel_check: Callable[[], bool] | None = None,
        backend: str = "auto",
    ) -> AudioToMidiResult:
        # The scope makes the check visible to checkpoints inside the
        # transcriber stages, DSP loops and managed subprocesses.
        if cancel_check is None:
            return self._transcribe_to_midi(input_wav_path, job_id, output_dir, run_demucs, None, backend)
        with cancellation_scope(cancel_check):
            return self._transcribe_to_midi(input_wav_path, job_id, output_dir, run_demucs, cancel_check, backend)

    def _transcribe_to_midi(
        self,
        input_wav_path: str,
        job_id: str,
        output_dir: Path | None,
        run_demucs: bool,
        cancel_check: Callable[[], bool] | None,
        backend: str = "auto",
    ) -> AudioToMidiResult:
        try:
            output = output_dir or Path(input_wav_path).parent
            output.mkdir(exist_ok=True, parents=True)
            # Only intermediates created by this invocation are temporary.
            # The original upload, normalized input and final MIDI remain intact.
            with tempfile.TemporaryDirectory(dir=output, prefix="inference-") as scratch:
                result = self._run_transcription(
                    input_wav_path, job_id, Path(scratch), run_demucs, cancel_check, backend
                )
                _raise_if_cancelled(cancel_check)
                output_midi = output / "output.mid"
                Path(result.midi_path).replace(output_midi)
                result.midi_path = str(output_midi)
            track = result.timeline_track
            if backend in {"compare", "ensemble"} and "comparison" in track.analysis:
                cutoff = silent_tail(input_wav_path) if backend == "ensemble" else None
                consensus(track, backend == "ensemble", TimelineMidiNote, silent_from=cutoff)
            if backend in {"piano_transcription", "transkun", "compare", "ensemble"}:
                apply_tempo(track)
                if "tempoEvents" in track.analysis or backend == "ensemble":
                    write_timeline(track, result.midi_path)
            return result
        except Exception as exc:
            explained = explain_transcription_error(exc)
            if explained is None:
                raise
            stderr = getattr(exc, "stderr", None)
            LOGGER.error(
                "Transcription for job %s failed (%s)%s",
                job_id,
                explained,
                f"; model stderr: {stderr[-2000:]}" if stderr else "",
                exc_info=exc,
            )
            raise explained from exc

    def _run_transcription(
        self,
        input_wav_path: str,
        job_id: str,
        output_dir: Path | None,
        run_demucs: bool,
        cancel_check: Callable[[], bool] | None,
        backend: str = "auto",
        preparation: SharedPreparation | None = None,
    ) -> AudioToMidiResult:
        output = output_dir or Path(input_wav_path).parent
        if backend in {"compare", "ensemble"}:
            # Both passes share the same host reservation, timeout and cancellation scope.
            preparation = SharedPreparation()
            passes: list[AudioToMidiResult] = []
            failures: list[Exception] = []
            for model in ("piano_transcription", "transkun"):
                _raise_if_cancelled(cancel_check)
                folder = output if model == "piano_transcription" else output / model
                folder.mkdir(exist_ok=True, parents=True)
                try:
                    passes.append(
                        self._run_transcription(
                            input_wav_path, job_id, folder, run_demucs, cancel_check, model, preparation
                        )
                    )
                except JobCancelled:
                    raise
                except (AudioImportError, RuntimeError, subprocess.SubprocessError) as exc:
                    failures.append(exc)
                _raise_if_cancelled(cancel_check)
            if not passes:
                raise failures[0]
            if failures:
                surviving = passes[0]
                surviving.timeline_track.analysis["modelWarning"] = "single_pass"
                surviving.analysis["modelWarning"] = "single_pass"
                return surviving
            first, second = passes
            comparison = compare(first.timeline_track, second.timeline_track)
            first.timeline_track.analysis["comparison"] = comparison
            first.analysis["backend"] = backend
            return first
        primary = (
            backend
            if backend != "auto"
            else (DEMUCS_AUDIO_IMPORT_BACKEND if run_demucs else PRIMARY_AUDIO_IMPORT_BACKEND)
        )
        try:
            _raise_if_cancelled(cancel_check)
            result = self._transcribe(input_wav_path, output, primary, run_demucs, preparation)
            _raise_if_cancelled(cancel_check)
            cleaned = cleanup_song_ir_for_timeline(result.song_ir)
            track = build_timeline_track(cleaned, job_id)
            if not track.notes:
                raise AudioImportError("No usable notes were detected.")
        except AudioImportCancelled:
            raise
        except OSError:
            raise
        except Exception:
            if backend != "auto":
                raise
            _raise_if_cancelled(cancel_check)
            result = self._transcribe(input_wav_path, output, FALLBACK_AUDIO_IMPORT_BACKEND, run_demucs)
            _raise_if_cancelled(cancel_check)
            cleaned = cleanup_song_ir_for_timeline(result.song_ir)
            track = build_timeline_track(cleaned, job_id)
            if not track.notes:
                raise AudioImportError("No usable notes were detected.") from None

        separate_hands(track.notes, cleaned.tempo)
        track.analysis.update(
            waveform=envelope(input_wav_path),
            pedal=cleaned.metadata.get("pedal", []),
            engine=cleaned.metadata.get("backend", "auto"),
            separation=cleaned.metadata.get("demucs", {}),
            parts=cleaned.metadata.get("parts", {}),
            meter=cleaned.time_signature,
            beatGrid=cleaned.beat_grid[:10000],
            downbeats=cleaned.downbeats[:4096],
            harmony=[{"name": c.name, "start": c.start, "end": c.end} for c in cleaned.chords[:4096]],
            phrases=[
                {"label": s.label, "start": s.start, "end": s.end, "confidence": s.confidence}
                for s in cleaned.sections[:1024]
            ],
        )
        # Match the two MIDI channels to the same deduped keys the student sees.

        cleaned.melody = [
            MelodyNote(
                n.pitch,
                n.start * 60 / cleaned.tempo,
                (n.start + n.duration) * 60 / cleaned.tempo,
                n.confidence,
                n.velocity,
            )
            for n in track.notes
            if n.hand == "right"
        ]
        cleaned.bass = [
            BassNote(
                n.pitch,
                n.start * 60 / cleaned.tempo,
                (n.start + n.duration) * 60 / cleaned.tempo,
                n.confidence,
                n.velocity,
            )
            for n in track.notes
            if n.hand == "left"
        ]
        cleaned_midi = output / "output.mid"
        export_midi(cleaned, cleaned_midi)
        return AudioToMidiResult(
            midi_path=str(cleaned_midi),
            song_ir=cleaned,
            timeline_track=track,
            analysis={
                "tempo": round(cleaned.tempo, 3),
                "key": cleaned.key,
                "duration": round(cleaned.duration, 3),
                "backend": cleaned.metadata.get("backend", "auto"),
                "demucs": cleaned.metadata.get("demucs", {}),
            },
        )

    def _transcribe(
        self,
        input_wav_path: str,
        output: Path,
        backend: str,
        run_demucs: bool,
        preparation: SharedPreparation | None = None,
    ) -> TranscriptionResult:
        with capture_pedal() as pedal:
            result = self.transcriber(
                input_wav_path,
                TranscriptionConfig(
                    work_dir=output / "work",
                    preparation=preparation,
                    output_dir=output,
                    run_demucs=run_demucs,
                    backend=backend,
                    quantize_grid=parse_quantize_grid(QUANTIZE_GRID),
                    min_note_seconds=MIN_NOTE_DURATION_MS / 1000,
                    merge_gap_seconds=MERGE_GAP_MS / 1000,
                    max_melody_notes=20_000,
                    max_bass_notes=8_000,
                ),
            )
        result.song_ir.metadata["pedal"] = pedal_curve(pedal, result.song_ir.duration, result.song_ir.tempo)
        return result


def cleanup_song_ir_for_timeline(song_ir: SongIR) -> SongIR:
    # Audio Import should preserve the transcription, not create a beginner
    # arrangement. Keep polyphony and model dynamics; only remove obvious
    # duplicates/fragments and split hands later for UI controls.
    song_ir.metadata["parts"] = {"lead": len(song_ir.melody), "bass": len(song_ir.bass)}
    song_ir.melody = preserve_transcribed_piano_notes([*song_ir.melody, *song_ir.bass])
    song_ir.bass = []
    return song_ir


def preserve_transcribed_piano_notes(notes: list[MelodyNote | BassNote]) -> list[MelodyNote]:
    filtered: list[MelodyNote] = []
    for note in notes:
        pitch = min(108, max(21, int(note.pitch)))
        velocity = min(127, max(1, int(note.velocity)))
        confidence = float(note.confidence)
        if confidence < 0.18:
            continue
        if note.end - note.start < MIN_NOTE_DURATION_MS / 1000:
            continue
        filtered.append(MelodyNote(pitch, note.start, note.end, confidence, velocity))
    deduped = dedupe_song_notes(filtered, start_tolerance=0.018)
    return merge_adjacent_practice_notes(sorted(deduped, key=lambda item: (item.start, item.pitch)))


def select_piano_practice_notes(notes: list[MelodyNote | BassNote]) -> list[MelodyNote]:
    filtered = []
    for note in notes:
        pitch = min(108, max(21, int(note.pitch)))
        velocity = min(110, max(45, int(note.velocity)))
        confidence = float(note.confidence)
        if confidence < 0.28:
            continue
        if note.end - note.start < MIN_NOTE_DURATION_MS / 1000:
            continue
        filtered.append(MelodyNote(pitch, note.start, note.end, confidence, velocity))
    filtered.sort(key=lambda item: (quantize_time(item.start, 0.0625), item.pitch, -item.confidence))

    onset_groups: dict[float, list[MelodyNote]] = {}
    for note in filtered:
        onset = quantize_time(note.start, 0.075)
        onset_groups.setdefault(onset, []).append(note)

    selected: list[MelodyNote] = []
    for onset in sorted(onset_groups):
        group = dedupe_song_notes(onset_groups[onset])
        low = [note for note in group if note.pitch < 60]
        high = [note for note in group if note.pitch >= 60]

        if low:
            selected.append(max(low, key=lambda item: (item.confidence, item.end - item.start)))
        if high:
            selected.extend(sorted(high, key=lambda item: (item.pitch, item.confidence), reverse=True)[:2])
        elif not low:
            selected.extend(sorted(group, key=lambda item: (item.pitch, item.confidence), reverse=True)[:2])

    return merge_adjacent_practice_notes(sorted(selected, key=lambda item: (item.start, item.pitch)))


def dedupe_song_notes(notes: list[MelodyNote], start_tolerance: float = 0.075) -> list[MelodyNote]:
    deduped: list[MelodyNote] = []
    bins: dict[tuple[int, int], list[MelodyNote]] = defaultdict(list)
    for note in sorted(notes, key=lambda item: (item.pitch, -item.confidence)):
        bucket = int(note.start / max(start_tolerance, 1e-8))
        duplicate = next(
            (
                existing
                for idx in (bucket - 1, bucket, bucket + 1)
                for existing in bins.get((note.pitch, idx), ())
                if abs(existing.start - note.start) <= start_tolerance
            ),
            None,
        )
        if duplicate:
            duplicate.end = max(duplicate.end, note.end)
            duplicate.confidence = max(duplicate.confidence, note.confidence)
            duplicate.velocity = max(duplicate.velocity, note.velocity)
            continue
        bins[note.pitch, bucket].append(note)
        deduped.append(note)
    return deduped


def merge_adjacent_practice_notes(notes: list[MelodyNote]) -> list[MelodyNote]:
    merged: list[MelodyNote] = []
    for note in notes:
        if merged and merged[-1].pitch == note.pitch and 0 <= note.start - merged[-1].end <= MERGE_GAP_MS / 1000:
            merged[-1].end = max(merged[-1].end, note.end)
            merged[-1].confidence = max(merged[-1].confidence, note.confidence)
            continue
        merged.append(note)
    return merged


def quantize_time(value: float, grid_seconds: float) -> float:
    return round(value / grid_seconds) * grid_seconds


def build_timeline_track(song_ir: SongIR, job_id: str) -> TimelineMidiTrack:
    notes: list[TimelineMidiNote] = []
    for role, collection in (("right", song_ir.melody), ("left", song_ir.bass)):
        for index, note in enumerate(collection, start=1):
            # Neural models pad the last inference window. Keep the playable
            # timeline, exported note-offs and waveform within the real clip.
            if 0 < song_ir.duration <= note.start:
                continue
            start_beat = seconds_to_beats(note.start, song_ir.tempo)
            duration_beat = max(0.125, seconds_to_beats(note.end - note.start, song_ir.tempo))
            if song_ir.duration > 0:
                duration_beat = min(duration_beat, seconds_to_beats(song_ir.duration - note.start, song_ir.tempo))
            pitch = min(108, max(21, int(note.pitch)))
            hand = "left" if pitch < 60 or role == "left" else "right"
            notes.append(
                TimelineMidiNote(
                    id=f"{job_id}-{role}-{index}",
                    pitch=pitch,
                    start=round(start_beat, 6),
                    duration=round(duration_beat, 6),
                    velocity=min(127, max(1, int(note.velocity))),
                    hand=hand,
                    confidence=note.confidence,
                )
            )
    notes = dedupe_timeline_notes(notes)
    return TimelineMidiTrack(
        id=f"track_{job_id.removeprefix('job_')}",
        type="midi",
        name="Generated MIDI",
        source="audio_import",
        notes=notes,
        analysis={
            "tempo": round(song_ir.tempo, 3),
            "key": song_ir.key,
            "duration": round(song_ir.duration, 3),
            "durationBeats": round(seconds_to_beats(song_ir.duration, song_ir.tempo), 6),
        },
    )


def dedupe_timeline_notes(notes: list[TimelineMidiNote]) -> list[TimelineMidiNote]:
    deduped: list[TimelineMidiNote] = []
    latest: dict[int, TimelineMidiNote] = {}
    for note in sorted(notes, key=lambda item: (item.start, item.pitch, -item.velocity)):
        duplicate = latest.get(note.pitch)
        if duplicate and note.start - duplicate.start > 0.025:
            duplicate = None
        if duplicate:
            duplicate.duration = max(duplicate.duration, note.duration)
            duplicate.velocity = max(duplicate.velocity, note.velocity)
            duplicate.hand = "left" if duplicate.pitch < 60 else "right"
            continue
        latest[note.pitch] = note
        deduped.append(note)
    return sorted(deduped, key=lambda item: (item.start, item.pitch))


def timeline_track_to_dict(track: TimelineMidiTrack) -> dict[str, Any]:
    return {
        "id": track.id,
        "type": track.type,
        "name": track.name,
        "source": track.source,
        "notes": [
            {
                "id": note.id,
                "pitch": note.pitch,
                "start": note.start,
                "duration": note.duration,
                "velocity": note.velocity,
                "hand": note.hand,
                "confidence": note.confidence,
            }
            for note in track.notes
        ],
        "analysis": track.analysis,
    }


def seconds_to_beats(seconds: float, bpm: float) -> float:
    return seconds * bpm / 60


def run_cancellable(
    command: list[str],
    *,
    runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
    cancel_check: Callable[[], bool] | None = None,
    timeout: float | None = None,
) -> subprocess.CompletedProcess[str]:
    """Run a subprocess under cooperative cancellation and an explicit timeout.

    The default runner delegates to :func:`run_managed`, which drains output
    to temporary files (no pipe deadlock), honours *timeout* and terminates only
    the child's process group on cancellation.  An injected *runner* (tests,
    alternative transports) is called after a cancellation checkpoint.
    """
    if runner is not subprocess.run:
        checkpoint(cancel_check)
        return runner(command, check=True, capture_output=True, text=True, timeout=timeout)
    return run_managed(command, cancel_check=cancel_check, timeout=timeout)


def normalize_clip(start: Any, end: Any) -> ClipRange | None:
    """Validate an optional ``(start, end)`` clip in seconds.

    Either bound may be missing (``None``/empty): the clip then runs from the
    start or to the end of the recording.  Returns ``None`` when there is no
    clip at all.
    """

    def parse(value: Any) -> float | None:
        if value is None or value == "":
            return None
        try:
            number = float(value)
        except (TypeError, ValueError) as exc:
            raise AudioImportError("Invalid clip range.") from exc
        if not math.isfinite(number) or number < 0:
            raise AudioImportError("Invalid clip range.")
        return number

    clip_start, clip_end = parse(start), parse(end)
    if clip_start is not None and clip_start <= 0:
        clip_start = None
    if clip_start is None and clip_end is None:
        return None
    if clip_end is not None and clip_end - (clip_start or 0.0) < MIN_CLIP_SECONDS:
        raise AudioImportError("Invalid clip range: the clip is shorter than 3 seconds.")
    return (clip_start, clip_end)


def convert_to_wav(
    source: Path,
    target: Path,
    runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
    cancel_check: Callable[[], bool] | None = None,
    clip: ClipRange | None = None,
) -> Path:
    target.parent.mkdir(parents=True, exist_ok=True)
    if clip is None and source.suffix.lower() == ".wav":
        try:
            info = read_wav_info(source)
            # Only what the later stages can read is copied as is; recorders
            # write 24 bits, which the block reader does not decode.
            if info.sample_width in SUPPORTED_SAMPLE_WIDTHS and info.duration_seconds <= MAX_AUDIO_DURATION_SECONDS:
                if source.resolve() != target.resolve():
                    shutil.copyfile(source, target)
                return target
        except (wave.Error, EOFError):
            pass
    command = [
        "ffmpeg",
        "-y",
        "-i",
        str(source),
        *clip_arguments(clip),
        "-ac",
        "1",
        "-ar",
        "44100",
        "-c:a",
        "pcm_s16le",
        str(target),
    ]
    try:
        run_cancellable(command, runner=runner, cancel_check=cancel_check, timeout=FFMPEG_TIMEOUT_SECONDS)
    except FileNotFoundError as exc:
        raise AudioImportError("ffmpeg is required to prepare audio.") from exc
    except subprocess.TimeoutExpired as exc:
        raise AudioImportError("Preparing the audio took too long.") from exc
    except subprocess.CalledProcessError as exc:
        raise AudioImportError("Could not prepare this audio file.") from exc
    duration = audio_duration_seconds(target)
    if duration > MAX_AUDIO_DURATION_SECONDS:
        raise AudioImportError(AUDIO_TOO_LONG_MESSAGE)
    if clip is not None and duration < 1.0:
        raise AudioImportError("Invalid clip range: the clip is outside the recording.")
    return target


def clip_arguments(clip: ClipRange | None) -> list[str]:
    """ffmpeg output options cutting ``clip`` (seeking after ``-i`` is exact)."""
    if clip is None:
        return []
    clip_start, clip_end = clip
    arguments: list[str] = []
    if clip_start:
        arguments += ["-ss", f"{clip_start:.3f}"]
    if clip_end is not None:
        arguments += ["-to", f"{clip_end:.3f}"]
    return arguments


def audio_duration_seconds(path: Path) -> float:
    with wave.open(str(path), "rb") as wav:
        sample_rate = wav.getframerate()
        if sample_rate <= 0:
            return 0.0
        return wav.getnframes() / sample_rate
