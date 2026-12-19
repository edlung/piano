"""Tests for the FastAPI application (workers.api.main)."""

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from workers.api import db as db_module


class FastAPIAppTests(unittest.TestCase):
    """Test that the FastAPI app can be constructed and has correct metadata."""

    def test_app_creation(self):
        """Verify the app can be imported and has expected metadata."""
        from workers.api.main import app

        self.assertEqual(app.title, "Piano Beginner Arranger")
        self.assertEqual(app.version, "1.5.0")

    def test_health_endpoint_registered(self):
        """Verify /api/health route exists."""
        from workers.api.main import app

        routes = [(r.path, r.methods) for r in app.routes if hasattr(r, "path") and hasattr(r, "methods")]
        health_routes = [r for r in routes if r[0] == "/api/health"]
        self.assertEqual(len(health_routes), 1, "Health endpoint is registered")
        self.assertIn("GET", health_routes[0][1], "Health accepts GET")

    def test_router_prefixes(self):
        """Verify all API routers are mounted at expected prefixes."""
        from workers.api.main import app

        # FastAPI >=0.139 keeps included routers behind _IncludedRouter, so
        # inspect the materialised OpenAPI paths instead of app.routes.
        route_paths = set(app.openapi()["paths"].keys())

        audio_import_paths = [p for p in route_paths if p.startswith("/api/audio-import")]
        self.assertTrue(len(audio_import_paths) > 0, "Audio import routes exist")

        project_paths = [p for p in route_paths if p.startswith("/api/projects")]
        self.assertTrue(len(project_paths) > 0, "Project routes exist")

        audio_job_paths = [p for p in route_paths if p.startswith("/api/audio-jobs")]
        self.assertTrue(len(audio_job_paths) > 0, "Audio job routes exist")

    def test_server_starts_no_program_for_a_visitor(self):
        """The Neothesia launcher took a file from anyone, signed in or not."""
        from workers.api.main import app

        answer = TestClient(app).post(
            "/api/visualizers/neothesia/open?filename=song.mid",
            content=b"MThd\x00\x00\x00\x06",
            headers={"Content-Type": "audio/midi"},
        )
        # The static site takes every address no route owns and only answers GET.
        self.assertIn(answer.status_code, (404, 405))
        self.assertFalse([path for path in app.openapi()["paths"] if "visualizer" in path])

    def test_cors_middleware(self):
        """Verify CORS middleware is configured."""
        from workers.api.main import app

        cors_middlewares = [m for m in app.user_middleware if m.cls.__name__ == "CORSMiddleware"]
        self.assertEqual(len(cors_middlewares), 1, "CORS middleware is configured")

    def test_lifespan_registered(self):
        """Verify lifespan is set on the app."""
        from workers.api.main import app

        self.assertIsNotNone(app.router.lifespan_context, "Lifespan is registered")


class HealthEndpointTests(unittest.TestCase):
    """/api/health is what Docker, CI and the release checklist go by."""

    def setUp(self):
        self._folder = tempfile.TemporaryDirectory(prefix="piano_health_test_")
        self.addCleanup(self._folder.cleanup)
        self.database = Path(self._folder.name) / "secret-place.db"
        patched = mock.patch.object(db_module, "SQLITE_PATH", self.database)
        patched.start()
        self.addCleanup(patched.stop)

    def ask(self):
        from workers.api.main import app

        return TestClient(app).get("/api/health")  # no lifespan: nothing recreates the tables

    def test_a_working_database_answers_200(self):
        import asyncio

        asyncio.run(db_module.init_db())
        answer = self.ask()
        self.assertEqual(answer.status_code, 200)
        self.assertEqual(answer.json()["status"], "ok")
        self.assertNotIn("secret-place", answer.text)

    def test_a_broken_database_answers_503_and_names_no_reason(self):
        self.database.write_bytes(b"not a database " * 400)
        with self.assertLogs("piano.db", level="ERROR") as log:
            answer = self.ask()
        self.assertEqual(answer.status_code, 503)
        self.assertEqual(answer.json()["status"], "error")
        self.assertLessEqual(set(answer.json()), {"status", "backend", "executor", "celery"})
        self.assertNotIn("secret-place", answer.text)
        self.assertIn("not a database", log.output[0])


class MainFunctionTests(unittest.TestCase):
    """Test the main() entry-point (without actually starting the server)."""

    def test_the_development_server_is_for_this_machine_only(self):
        from workers.api.main import main

        with mock.patch("uvicorn.run") as run:
            main()
        self.assertEqual(run.call_args.kwargs["host"], "127.0.0.1")


if __name__ == "__main__":
    unittest.main()
