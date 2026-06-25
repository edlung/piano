import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from workers.api import routes_visualizers


class VisualizerApiTest(unittest.TestCase):
    def test_safe_midi_filename(self):
        self.assertEqual(routes_visualizers.safe_midi_filename("../My Song!.midi"), "My-Song.mid")
        self.assertEqual(routes_visualizers.safe_midi_filename(""), "piano-trainer.mid")

    def test_launch_neothesia_skips_non_macos(self):
        with patch("workers.api.routes_visualizers.platform.system", return_value="Linux"):
            self.assertFalse(routes_visualizers.launch_neothesia(Path("/tmp/Neothesia.app"), Path("/tmp/song.mid")))

    def test_launch_neothesia_uses_open_on_macos(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / "Neothesia.app"
            midi = Path(tmp) / "song.mid"
            with (
                patch("workers.api.routes_visualizers.platform.system", return_value="Darwin"),
                patch("workers.api.routes_visualizers.subprocess.Popen") as popen,
            ):
                self.assertTrue(routes_visualizers.launch_neothesia(app, midi))
                popen.assert_called_once()
                self.assertEqual(popen.call_args.args[0], ["open", "-a", str(app), str(midi)])

    def test_open_endpoint_saves_midi_and_launches_app(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / "Neothesia.app"
            app.mkdir()
            out_dir = Path(tmp) / "visualizer"
            request = _FakeRequest(b"MThd\x00\x00\x00\x06")

            with (
                patch("workers.api.routes_visualizers.OUTPUT_DIR", out_dir),
                patch("workers.api.routes_visualizers.resolve_neothesia_app", return_value=app),
                patch("workers.api.routes_visualizers.launch_neothesia", return_value=True) as launch,
            ):
                response = _run_async(routes_visualizers.open_neothesia(request, "../My Song!.mid"))

            midi_path = out_dir / "My-Song.mid"
            self.assertTrue(midi_path.exists())
            self.assertEqual(midi_path.read_bytes(), b"MThd\x00\x00\x00\x06")
            self.assertEqual(response.midiPath, str(midi_path))
            self.assertTrue(response.opened)
            launch.assert_called_once_with(app, midi_path)


class _FakeRequest:
    def __init__(self, body: bytes):
        self._body = body

    async def body(self):
        return self._body


def _run_async(awaitable):
    import asyncio

    return asyncio.run(awaitable)


if __name__ == "__main__":
    unittest.main()
