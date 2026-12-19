import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import wave
from pathlib import Path
from unittest import mock

from workers.audio_analysis import song_transcriber
from workers.audio_analysis.audio_import import (
    PRIMARY_AUDIO_IMPORT_BACKEND,
    AudioImportCancelled,
    AudioImportError,
    AudioToMidiService,
    TimelineMidiNote,
    UploadedAudioService,
    YouTubeAudioService,
    build_timeline_track,
    convert_to_wav,
    dedupe_timeline_notes,
    explain_transcription_error,
    normalize_clip,
    preserve_transcribed_piano_notes,
    run_cancellable,
    select_piano_practice_notes,
    validate_youtube_url,
)
from workers.audio_analysis.audio_io import read_wav_info, read_wav_mono_float32
from workers.audio_analysis.managed_process import JobCancelled, run_managed
from workers.audio_analysis.song_transcriber import (
    BassNote,
    Chord,
    MelodyNote,
    Section,
    SongIR,
    TranscriptionResult,
)


class AudioImportTest(unittest.TestCase):
    def test_youtube_url_validation_rejects_non_youtube(self):
        self.assertEqual(
            validate_youtube_url("https://www.youtube.com/watch?v=abc123"),
            "https://www.youtube.com/watch?v=abc123",
        )
        self.assertEqual(validate_youtube_url("https://youtu.be/abc123"), "https://youtu.be/abc123")
        with self.assertRaises(AudioImportError):
            validate_youtube_url("https://example.com/watch?v=abc123")
        with self.assertRaises(AudioImportError):
            validate_youtube_url("file:///etc/passwd")

    def test_youtube_url_validation_takes_pages_of_one_video(self):
        """The same lists are checked for the browser in audio-import.test.js."""
        for url in (
            "https://www.youtube.com/watch?v=abc123&list=PL1",
            "https://m.youtube.com/watch?app=desktop&v=abc123",
            "https://music.youtube.com/watch?v=abc123",
            "https://www.youtube.com/shorts/abc123",
            "https://www.youtube.com/live/abc123?si=x",
            "https://www.youtube.com/embed/abc123",
            "https://youtu.be/abc123?t=10",
        ):
            with self.subTest(url=url):
                self.assertEqual(validate_youtube_url(url), url)
        for url in (
            "https://www.youtube.com/@pianist?v=abc123",
            "https://www.youtube.com/channel/UC1",
            "https://www.youtube.com/playlist?list=PL1&v=abc123",
            "https://www.youtube.com/results?search_query=piano&v=abc123",
            "https://www.youtube.com/redirect?q=http://127.0.0.1/x.mp3&v=abc123",
            "https://www.youtube.com/embed/videoseries?list=PL1",
            "https://www.youtube.com/embed/live_stream?channel=UC1",
            "https://www.youtube.com/watch?v=",
            "https://www.youtube.com/live/",
            "https://www.youtube.com/",
            "https://youtu.be/",
            "https://youtu.be/@pianist",
        ):
            with self.subTest(url=url), self.assertRaises(AudioImportError):
                validate_youtube_url(url)

    def test_uploaded_names_keep_their_extension(self):
        """A stem without Latin letters used to take the extension with it."""
        service = UploadedAudioService()
        for name, safe in (
            ("song.wav", "song.wav"),
            ("Лунная соната.wav", "audio.wav"),
            ("Прелюдия №1 Bach.flac", "1-Bach.flac"),
            ("Шопен — Вальс.MP3", "audio.MP3"),
            ("Für Elise.m4a", "F-r-Elise.m4a"),
            ("夜曲.wav", "audio.wav"),
            ("(1).wav", "1.wav"),
            (".wav", "audio.wav"),
            ("song.mp3.", "song.mp3"),
            ("../../etc/запись.wav", "audio.wav"),
        ):
            with self.subTest(name=name):
                self.assertEqual(service.validate_filename(name), safe)
                self.assertEqual(service.validate_filename(safe), safe, "the stored name is validated again")
        for name in ("wav", "Прелюдия", "запись.мп3", "Концерт №2. Часть 1", "..", ""):
            with self.subTest(name=name), self.assertRaises(AudioImportError):
                service.validate_filename(name)

    def test_upload_validation_rejects_unsupported_files(self):
        service = UploadedAudioService()
        with self.assertRaises(AudioImportError):
            service.validate_filename("movie.mp4")
        with self.assertRaises(AudioImportError):
            service.save_temporary_file("song.mp3", b"", Path(tempfile.gettempdir()))

    def test_timeline_track_creation_splits_hands(self):
        track = build_timeline_track(_demo_song_ir(), "job_test")

        self.assertEqual(track.type, "midi")
        self.assertEqual(track.source, "audio_import")
        self.assertEqual([note.hand for note in track.notes], ["left", "right", "right"])
        self.assertEqual(track.notes[0].start, 0)
        self.assertEqual(track.analysis["tempo"], 120)
        self.assertEqual(track.analysis["durationBeats"], 4)

    def test_timeline_dedupes_full_range_and_bass_pass_duplicates(self):
        notes = dedupe_timeline_notes(
            [
                TimelineMidiNote("melody-low", 48, 0.0, 1.0, 82, "left"),
                TimelineMidiNote("bass-low", 48, 0.0, 0.75, 76, "left"),
                TimelineMidiNote("melody-high", 64, 0.5, 0.5, 80, "right"),
            ]
        )

        self.assertEqual([(note.pitch, note.start) for note in notes], [(48, 0.0), (64, 0.5)])
        self.assertEqual(notes[0].duration, 1.0)
        self.assertEqual(notes[0].velocity, 82)

    def test_piano_practice_note_selection_limits_dense_clusters(self):
        selected = select_piano_practice_notes(
            [
                MelodyNote(36, 0.0, 0.5, 0.8, 80),
                MelodyNote(40, 0.01, 0.5, 0.7, 78),
                MelodyNote(60, 0.0, 0.5, 0.72, 78),
                MelodyNote(64, 0.0, 0.5, 0.75, 80),
                MelodyNote(67, 0.0, 0.5, 0.82, 82),
                MelodyNote(71, 0.0, 0.5, 0.84, 84),
                MelodyNote(72, 1.0, 1.5, 0.9, 88),
            ]
        )

        self.assertEqual([note.pitch for note in selected[:3]], [36, 67, 71])
        self.assertEqual(len([note for note in selected if note.start < 0.1]), 3)

    def test_faithful_cleanup_preserves_polyphony_dynamics_and_lengths(self):
        preserved = preserve_transcribed_piano_notes(
            [
                MelodyNote(36, 0.0, 0.5, 0.8, 50),
                MelodyNote(40, 0.01, 0.7, 0.7, 62),
                MelodyNote(60, 0.0, 0.25, 0.72, 91),
                MelodyNote(64, 0.0, 1.4, 0.75, 84),
                MelodyNote(67, 0.0, 0.08, 0.82, 100),
            ]
        )

        self.assertEqual([note.pitch for note in preserved], [36, 60, 64, 67, 40])
        self.assertEqual([note.velocity for note in preserved[:4]], [50, 91, 84, 100])
        self.assertGreater(preserved[2].end - preserved[2].start, 1.0)

    def test_audio_to_midi_service_builds_public_result(self):
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "input.wav"
            _write_silent_wav(wav)
            service = AudioToMidiService(transcriber=_fake_transcriber)

            result = service.transcribe_to_midi(str(wav), "job_unit", Path(tmp) / "out")

            self.assertTrue(Path(result.midi_path).exists())
            self.assertEqual(Path(result.midi_path).name, "output.mid")
            self.assertEqual(result.analysis["key"], "A minor")
            self.assertEqual(result.analysis["backend"], PRIMARY_AUDIO_IMPORT_BACKEND)
            self.assertEqual(result.timeline_track.source, "audio_import")
            self.assertGreater(len(result.timeline_track.notes), 0)

    def test_transcription_failures_reach_the_user_as_their_real_cause(self):
        cases = [
            (subprocess.TimeoutExpired(["model"], 1100), "took too long"),
            (subprocess.CalledProcessError(1, ["model"], "", "Killed"), "failed on this recording"),
            (RuntimeError("Transkun V2 is not installed on the server."), "model is not installed"),
            (
                RuntimeError("ffmpeg is required to import MP3/FLAC/M4A or resample WAV to 44.1 kHz."),
                "ffmpeg is required",
            ),
        ]
        for error, expected in cases:
            explained = explain_transcription_error(error)
            self.assertIsInstance(explained, AudioImportError, error)
            self.assertIn(expected, str(explained))
        # Unknown errors and errors that are already user-safe stay as they are.
        self.assertIsNone(explain_transcription_error(ValueError("boom")))
        self.assertIsNone(explain_transcription_error(AudioImportError("No usable notes were detected.")))

        def timing_out(input_file, config):
            raise subprocess.TimeoutExpired(["model"], 1100)

        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "input.wav"
            _write_silent_wav(wav)
            service = AudioToMidiService(transcriber=timing_out)
            with (
                self.assertLogs("workers.audio_analysis.audio_import", "ERROR"),
                self.assertRaisesRegex(AudioImportError, "took too long"),
            ):
                service.transcribe_to_midi(str(wav), "job_slow", Path(tmp) / "out", backend="piano_transcription")

    def test_audio_to_midi_service_honours_cancellation_check(self):
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "input.wav"
            _write_silent_wav(wav)
            service = AudioToMidiService(transcriber=_fake_transcriber)

            with self.assertRaises(AudioImportCancelled):
                service.transcribe_to_midi(
                    str(wav),
                    "job_cancel",
                    Path(tmp) / "out",
                    cancel_check=lambda: True,
                )

    def test_run_cancellable_terminates_child_on_cancel(self):
        with self.assertRaises(AudioImportCancelled):
            run_cancellable(
                ["sleep", "30"],
                cancel_check=lambda: True,
            )


class ManagedProcessTest(unittest.TestCase):
    """Sol B06: managed subprocesses must not deadlock and must honour timeouts."""

    CHATTY = [
        sys.executable,
        "-c",
        "import sys; sys.stdout.buffer.write(b'x' * 4194304); sys.stderr.write('e' * 200000)",
    ]

    def test_chatty_child_completes_without_pipe_deadlock(self):
        started = time.monotonic()
        result = run_managed(self.CHATTY, cancel_check=lambda: False, timeout=20)
        self.assertLess(time.monotonic() - started, 15)
        self.assertEqual(result.returncode, 0)
        self.assertLessEqual(len(result.stdout), 64 * 1024)  # bounded tail, not 4 MiB in memory

    def test_timeout_is_honoured_with_a_cancel_callback(self):
        started = time.monotonic()
        with self.assertRaises(subprocess.TimeoutExpired):
            run_managed([sys.executable, "-c", "import time; time.sleep(30)"], cancel_check=lambda: False, timeout=0.3)
        self.assertLess(time.monotonic() - started, 3)

    def test_cancel_kills_whole_process_group_and_reaps_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            pid_file = Path(tmp) / "grandchild.pid"
            script = (
                "import subprocess, sys, time; "
                "p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)']); "
                f"open({str(pid_file)!r}, 'w').write(str(p.pid)); time.sleep(60)"
            )
            cancel = threading.Event()
            errors = []

            def run():
                try:
                    run_managed([sys.executable, "-c", script], cancel_check=cancel.is_set, timeout=30)
                except BaseException as exc:  # noqa: BLE001
                    errors.append(exc)

            worker = threading.Thread(target=run)
            worker.start()
            deadline = time.monotonic() + 10
            while not pid_file.exists() and time.monotonic() < deadline:
                time.sleep(0.05)
            time.sleep(0.1)
            cancel.set()
            worker.join(10)
            self.assertFalse(worker.is_alive())
            self.assertIsInstance(errors[0], JobCancelled)
            grandchild = int(pid_file.read_text())
            time.sleep(0.2)
            with self.assertRaises(ProcessLookupError):
                os.kill(grandchild, 0)

    def test_nonzero_exit_reports_stderr_tail(self):
        with self.assertRaises(subprocess.CalledProcessError) as ctx:
            run_managed([sys.executable, "-c", "import sys; sys.stderr.write('boom'); sys.exit(3)"])
        self.assertEqual(ctx.exception.returncode, 3)
        self.assertIn("boom", ctx.exception.stderr)


class YouTubeServiceTest(unittest.TestCase):
    """Sol B05: one cancellation-aware convert_to_wav with the real call signature."""

    def test_convert_to_wav_accepts_cancel_check(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "youtube-source.wav"
            _write_silent_wav(source)
            target = YouTubeAudioService().convert_to_wav(source, Path(tmp) / "input.wav", cancel_check=lambda: False)
            self.assertTrue(target.exists())

    def test_extract_audio_end_to_end_with_injected_downloader(self):
        def fake_runner(command, **kwargs):
            if "yt_dlp" in command:
                self.assertEqual(command[:3], [sys.executable, "-m", "yt_dlp"])
                self.assertEqual(command[command.index("--js-runtimes") + 1], "node:/usr/bin/node")
            output_template = Path(command[command.index("-o") + 1])
            _write_silent_wav(output_template.parent / "youtube-source.wav")
            return subprocess.CompletedProcess(command, 0, "", "")

        with (
            tempfile.TemporaryDirectory() as tmp,
            mock.patch("workers.audio_analysis.audio_import.shutil.which", return_value="/usr/bin/node"),
        ):
            wav = YouTubeAudioService(runner=fake_runner).extract_audio(
                "https://www.youtube.com/watch?v=abc123", Path(tmp), cancel_check=lambda: False
            )
            self.assertEqual(wav.name, "input.wav")
            self.assertTrue(wav.exists())

    def test_extract_audio_observes_cancellation_before_download(self):
        calls = []
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(JobCancelled):
            YouTubeAudioService(runner=lambda *a, **k: calls.append(a)).extract_audio(
                "https://youtu.be/abc", Path(tmp), cancel_check=lambda: True
            )
        self.assertEqual(calls, [])


class YouTubeLimitsTest(unittest.TestCase):
    """The limits are about the download and the part in use, not about the unpacked WAV."""

    def extract(self, *, downloaded: dict[str, int], output="", clip=None, wav_seconds=5) -> int:
        """Run extract_audio with stand-ins for yt-dlp and ffmpeg and a 1 MB limit."""
        self.commands: list[list[str]] = []

        def runner(command, **_kwargs):
            self.commands.append(command)
            if "yt_dlp" not in command:
                _write_silent_wav(Path(command[-1]), seconds=wav_seconds)
                return subprocess.CompletedProcess(command, 0, "", "")
            folder = Path(command[command.index("-o") + 1]).parent
            for name, size in downloaded.items():
                (folder / name).write_bytes(b"\0" * size)
            return subprocess.CompletedProcess(command, 0, output, "")

        with tempfile.TemporaryDirectory() as tmp:
            service = YouTubeAudioService(max_size_mb=1, runner=runner)
            return service.extract_audio("https://youtu.be/abc123", Path(tmp), clip=clip).stat().st_size

    def option(self, name: str) -> str:
        command = self.commands[0]
        return command[command.index(name) + 1]

    def test_size_limit_applies_to_the_compressed_download(self):
        size = self.extract(downloaded={"youtube-source.webm": 900_000}, wav_seconds=20)
        self.assertGreater(size, 1024 * 1024, "the unpacked recording may be larger than the limit")
        self.assertEqual(self.option("--format"), "bestaudio/best")
        self.assertNotIn("--audio-format", self.commands[0], "the downloader must not unpack the audio")
        with self.assertRaisesRegex(AudioImportError, "too large"):
            self.extract(downloaded={"youtube-source.webm": 1_100_000})

    def test_time_limit_applies_to_the_chosen_part(self):
        for clip, expected in (
            (None, "duration <= 600"),
            ((None, 60.0), "!is_live"),
            ((1200.0, 1500.0), "!is_live"),
            ((2400.0, None), "duration <= 3000"),
            ((12.5, None), "duration <= 613"),
        ):
            with self.subTest(clip=clip):
                self.extract(downloaded={"youtube-source.webm": 1000}, clip=clip)
                self.assertEqual(self.option("--match-filter"), expected)
        with self.assertRaisesRegex(AudioImportError, "too long"):
            self.extract(downloaded={"youtube-source.webm": 1000}, clip=(1200.0, 2100.0))
        self.assertEqual(self.commands, [], "a part over ten minutes is refused before downloading")

    def test_a_video_skipped_by_the_downloader_names_the_limit(self):
        """yt-dlp exits with 0 when a limit stops it; the reason is only in its output."""
        with self.assertRaisesRegex(AudioImportError, "too long"):
            self.extract(
                downloaded={}, output="[download] Recital does not pass filter (duration <= 600), skipping ..\n"
            )
        # The beginning of an aborted download must not pass for the recording.
        with self.assertRaisesRegex(AudioImportError, "too large"):
            self.extract(
                downloaded={"youtube-source.webm.part": 900_000},
                output="\r[download] File is larger than max-filesize (2000000 bytes > 1048576 bytes). Aborting.\n",
            )
        with self.assertRaisesRegex(AudioImportError, "Could not download"):
            self.extract(downloaded={}, output="[download] Concert does not pass filter (!is_live), skipping ..\n")


class TranscriberCheckpointTest(unittest.TestCase):
    """Sol B07: later transcriber stages never start after cancellation."""

    def test_stages_after_cancellation_do_not_run(self):
        cancel = threading.Event()
        stages = []

        def fake_import(path, work_dir):
            stages.append("import_audio")
            return song_transcriber.AudioMetadata(str(path), str(path), 1.0, 44100, None, 1, "audio/wav", "x")

        def fake_separate(path, work_dir, run_demucs=True):
            stages.append("separate_audio")
            cancel.set()  # cancellation arrives while this stage runs
            return song_transcriber.Stems(str(path), str(path), str(path), str(path), {"fallback_to_mix": True})

        def later(name):
            def stage(*args, **kwargs):
                stages.append(name)
                raise AssertionError(f"{name} must not run after cancellation")

            return stage

        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "input.wav"
            _write_silent_wav(wav)
            with (
                mock.patch.object(song_transcriber, "import_audio", fake_import),
                mock.patch.object(song_transcriber, "separate_audio", fake_separate),
                mock.patch.object(song_transcriber, "analyze_song", later("analyze_song")),
                mock.patch.object(song_transcriber, "extract_melody", later("extract_melody")),
                mock.patch.object(song_transcriber, "detect_harmony", later("detect_harmony")),
                self.assertRaises(JobCancelled),
            ):
                AudioToMidiService().transcribe_to_midi(str(wav), "job_x", Path(tmp) / "out", False, cancel.is_set)
        self.assertEqual(stages, ["import_audio", "separate_audio"])

    def test_legacy_pipeline_honours_cancellation(self):
        from workers.audio_analysis.audio_pipeline import create_audio_job

        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "input.wav"
            _write_silent_wav(wav)
            with self.assertRaises(JobCancelled):
                create_audio_job(wav, real_transcription=True, work_dir=Path(tmp) / "w", cancel_check=lambda: True)

    def test_convert_to_wav_copies_valid_wav(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.wav"
            target = Path(tmp) / "target.wav"
            _write_silent_wav(source)
            result = convert_to_wav(source, target)
            self.assertTrue(result.exists())
            self.assertEqual(result.name, "target.wav")

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg is not installed")
    def test_24_bit_wav_is_converted_for_the_models(self):
        """Recorders write 24 bits; a plain copy stopped at the block reader."""
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "recorder.wav"
            _write_silent_wav(source, sample_width=3)
            target = convert_to_wav(source, Path(tmp) / "input.wav")
            self.assertEqual(read_wav_info(target).sample_width, 2)
            samples, sample_rate = read_wav_mono_float32(target)
            self.assertEqual((len(samples), sample_rate), (44100, 44100))

    def test_normalize_clip_accepts_open_and_closed_ranges(self):
        self.assertIsNone(normalize_clip(None, None))
        self.assertIsNone(normalize_clip("", ""))
        self.assertIsNone(normalize_clip(0, None))
        self.assertEqual(normalize_clip("12.5", None), (12.5, None))
        self.assertEqual(normalize_clip(None, 30), (None, 30.0))
        self.assertEqual(normalize_clip(10, 40), (10.0, 40.0))

    def test_normalize_clip_rejects_bad_ranges(self):
        for start, end in [("abc", None), (-1, None), (10, 11), (40, 10), (float("nan"), None)]:
            with self.subTest(start=start, end=end), self.assertRaises(AudioImportError):
                normalize_clip(start, end)

    def test_convert_to_wav_passes_clip_to_ffmpeg(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.wav"
            target = Path(tmp) / "target.wav"
            _write_silent_wav(source)
            commands = []

            def fake_runner(command, **_kwargs):
                commands.append(command)
                _write_silent_wav(Path(command[-1]))
                return subprocess.CompletedProcess(command, 0, "", "")

            convert_to_wav(source, target, runner=fake_runner, clip=(5.0, 20.0))
            self.assertEqual(len(commands), 1, "a clipped WAV is cut by ffmpeg, never copied as is")
            command = commands[0]
            self.assertIn("-ss", command)
            self.assertEqual(command[command.index("-ss") + 1], "5.000")
            self.assertEqual(command[command.index("-to") + 1], "20.000")
            self.assertGreater(command.index("-ss"), command.index("-i"), "seek after -i is sample-exact")


def _fake_transcriber(input_file, config):
    output_dir = Path(config.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    midi = output_dir / "fake.mid"
    midi.write_bytes(b"MThd\x00\x00\x00\x06\x00\x01\x00\x01\x01\xe0MTrk\x00\x00\x00\x04\x00\xff/\x00")
    song_ir = _demo_song_ir()
    song_ir.metadata["backend"] = config.backend
    return TranscriptionResult(
        song_ir=song_ir,
        midi_file=str(midi),
        song_ir_file=str(output_dir / "fake.song-ir.json"),
        json_file=str(output_dir / "fake.json"),
        chords=song_ir.chords,
        tempo=song_ir.tempo,
        key=song_ir.key,
    )


def _demo_song_ir():
    return SongIR(
        title="demo",
        tempo=120,
        key="A minor",
        time_signature="4/4",
        duration=2.0,
        melody=[
            MelodyNote(60, 0.0, 0.5, 0.8, 80),
            MelodyNote(64, 0.5, 1.0, 0.8, 82),
        ],
        bass=[BassNote(48, 0.0, 1.0, 0.7, 76)],
        chords=[Chord("Am", 0.0, 2.0, 0.7)],
        sections=[Section("intro", 0.0, 2.0)],
    )


def _write_silent_wav(path: Path, *, seconds: int = 1, sample_width: int = 2):
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(sample_width)
        wav.setframerate(44100)
        wav.writeframes(b"\x00" * sample_width * 44100 * seconds)


if __name__ == "__main__":
    unittest.main()
