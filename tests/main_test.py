"""Tests for the FastAPI application (workers.api.main)."""

import unittest
from unittest import mock


class FastAPIAppTests(unittest.TestCase):
    """Test that the FastAPI app can be constructed and has correct metadata."""

    def test_app_creation(self):
        """Verify the app can be imported and has expected metadata."""
        from workers.api.main import app

        self.assertEqual(app.title, "Piano Beginner Arranger")
        self.assertEqual(app.version, "1.0.0")

    def test_health_endpoint_registered(self):
        """Verify /api/health route exists."""
        from workers.api.main import app

        routes = [
            (r.path, r.methods) for r in app.routes
            if hasattr(r, "path") and hasattr(r, "methods")
        ]
        health_routes = [r for r in routes if r[0] == "/api/health"]
        self.assertEqual(len(health_routes), 1, "Health endpoint is registered")
        self.assertIn("GET", health_routes[0][1], "Health accepts GET")

    def test_router_prefixes(self):
        """Verify all API routers are mounted at expected prefixes."""
        from workers.api.main import app

        route_paths = set()
        for r in app.routes:
            if hasattr(r, "path"):
                route_paths.add(r.path)

        # Check that audio import routes exist
        audio_import_paths = [p for p in route_paths if p.startswith("/api/audio-import")]
        self.assertTrue(len(audio_import_paths) > 0, "Audio import routes exist")

        # Check that project routes exist
        project_paths = [p for p in route_paths if p.startswith("/api/projects")]
        self.assertTrue(len(project_paths) > 0, "Project routes exist")

        # Check that audio job routes exist
        audio_job_paths = [p for p in route_paths if p.startswith("/api/audio-jobs")]
        self.assertTrue(len(audio_job_paths) > 0, "Audio job routes exist")

        # Check that visualizer routes exist
        viz_paths = [p for p in route_paths if p.startswith("/api/visualizers")]
        self.assertTrue(len(viz_paths) > 0, "Visualizer routes exist")

    def test_cors_middleware(self):
        """Verify CORS middleware is configured."""
        from workers.api.main import app

        cors_middlewares = [
            m for m in app.user_middleware
            if m.cls.__name__ == "CORSMiddleware"
        ]
        self.assertEqual(len(cors_middlewares), 1, "CORS middleware is configured")

    def test_lifespan_registered(self):
        """Verify lifespan is set on the app."""
        from workers.api.main import app

        self.assertIsNotNone(app.router.lifespan_context, "Lifespan is registered")


class MainFunctionTests(unittest.TestCase):
    """Test the main() entry-point (without actually starting the server)."""

    def test_main_function_importable(self):
        from workers.api.main import main
        self.assertTrue(callable(main))


if __name__ == "__main__":
    unittest.main()
