"""Tests for auth flow and auth-protected endpoints.

Uses direct function calls (no TestClient) to avoid httpx dependency.
"""

import os
import tempfile
import unittest
from pathlib import Path

# Ensure no DATABASE_URL so tests use SQLite
if "DATABASE_URL" in os.environ:
    del os.environ["DATABASE_URL"]

from workers.api import db as db_module


class AuthFlowTests(unittest.TestCase):
    """Test register, login, and /me endpoints via direct handler calls."""

    @classmethod
    def setUpClass(cls):
        cls._tmpdir = tempfile.TemporaryDirectory(prefix="piano_auth_test_")
        cls._sqlite_path = Path(cls._tmpdir.name) / "test_auth.db"
        cls._orig_sqlite_path = db_module.SQLITE_PATH
        db_module.SQLITE_PATH = cls._sqlite_path

    @classmethod
    def tearDownClass(cls):
        db_module.SQLITE_PATH = cls._orig_sqlite_path
        cls._tmpdir.cleanup()

    def setUp(self):
        import asyncio

        if self._sqlite_path.exists():
            self._sqlite_path.unlink()
        asyncio.run(db_module.init_db())

    # ------------------------------------------------------------------
    # Auth endpoint handler tests (direct function calls)
    # ------------------------------------------------------------------

    def test_register_creates_user(self):
        import asyncio

        from workers.api.models import UserCreate
        from workers.api.routes_auth import register

        payload = UserCreate(username="newuser", password="secret123", email="new@example.com")
        result = asyncio.run(register(payload))
        self.assertEqual(result.username, "newuser")
        self.assertEqual(result.email, "new@example.com")
        self.assertTrue(result.id)

    def test_register_duplicate_username_fails(self):
        import asyncio

        from workers.api.models import UserCreate
        from workers.api.routes_auth import register

        asyncio.run(register(UserCreate(username="dupuser", password="secret123")))
        with self.assertRaises(Exception) as ctx:
            asyncio.run(register(UserCreate(username="dupuser", password="different")))
        self.assertIn("409", str(ctx.exception))

    def test_login_returns_token(self):
        import asyncio

        from workers.api.models import UserCreate
        from workers.api.routes_auth import login, register

        asyncio.run(register(UserCreate(username="loginuser", password="mypassword")))
        result = asyncio.run(login(UserCreate(username="loginuser", password="mypassword")))
        self.assertTrue(result.access_token)
        self.assertTrue(len(result.access_token) > 10, "Token should be a JWT string")
        self.assertEqual(result.token_type, "bearer")
        self.assertEqual(result.username, "loginuser")

    def test_login_wrong_password_fails(self):
        import asyncio

        from workers.api.models import UserCreate
        from workers.api.routes_auth import login, register

        asyncio.run(register(UserCreate(username="badpwuser", password="correct")))
        with self.assertRaises(Exception) as ctx:
            asyncio.run(login(UserCreate(username="badpwuser", password="wrong")))
        self.assertIn("401", str(ctx.exception))

    def test_login_nonexistent_user_fails(self):
        import asyncio

        from workers.api.models import UserCreate
        from workers.api.routes_auth import login

        with self.assertRaises(Exception) as ctx:
            asyncio.run(login(UserCreate(username="ghost", password="nothing")))
        self.assertIn("401", str(ctx.exception))

    def test_me_requires_auth(self):
        """get_current_user raises 401 when no valid token."""
        import asyncio

        from workers.api.auth import get_current_user

        # Passing None / invalid token should raise 401
        with self.assertRaises(Exception) as ctx:
            asyncio.run(get_current_user(token=None))
        self.assertIn("401", str(ctx.exception))

    def test_me_returns_user_with_valid_token(self):
        import asyncio

        from workers.api.models import UserCreate
        from workers.api.routes_auth import me, register

        asyncio.run(register(UserCreate(username="meuser", password="secret123")))
        # Look up the user_id from DB after registration
        user_record = asyncio.run(db_module.db_get_user_by_username("meuser"))
        mock_user = {"user_id": user_record["id"], "username": "meuser"}
        result = asyncio.run(me(current_user=mock_user))
        self.assertEqual(result.username, "meuser")

    # ------------------------------------------------------------------
    # Auth dependency tests
    # ------------------------------------------------------------------

    def test_get_current_user_raises_401_for_none(self):
        import asyncio

        from workers.api.auth import get_current_user

        with self.assertRaises(Exception) as ctx:
            asyncio.run(get_current_user(token=None))
        self.assertIn("401", str(ctx.exception))

    def test_get_current_user_raises_401_for_invalid_token(self):
        import asyncio

        from workers.api.auth import get_current_user

        with self.assertRaises(Exception) as ctx:
            asyncio.run(get_current_user(token="invalid.jwt.token"))
        self.assertIn("401", str(ctx.exception))

    def test_get_current_user_optional_returns_none(self):
        import asyncio

        from workers.api.auth import get_current_user_optional

        result = asyncio.run(get_current_user_optional(token=None))
        self.assertIsNone(result)

    # ------------------------------------------------------------------
    # Token round-trip
    # ------------------------------------------------------------------

    def test_create_and_decode_token(self):
        from workers.api.auth import create_access_token, decode_access_token

        token = create_access_token({"sub": "user-1", "username": "tester"})
        payload = decode_access_token(token)
        self.assertIsNotNone(payload)
        self.assertEqual(payload["sub"], "user-1")
        self.assertEqual(payload["username"], "tester")

    # ------------------------------------------------------------------
    # Protected project endpoints — direct handler calls
    # ------------------------------------------------------------------

    MOCK_USER = {"user_id": "test-user-auth", "username": "authtest"}

    def test_save_and_list_project_authenticated(self):
        import asyncio

        from workers.api.models import ProjectData
        from workers.api.routes_projects import delete_project_endpoint, list_projects, load_project, save_project

        # Save
        data = ProjectData(version=2, song={"title": "Auth Test Project", "sourceType": "midi"})
        save_result = asyncio.run(save_project(data, current_user=self.MOCK_USER))
        self.assertTrue(save_result.ok)
        project_id = save_result.id

        # List
        list_result = asyncio.run(list_projects(current_user=self.MOCK_USER))
        self.assertEqual(len(list_result), 1)
        self.assertEqual(list_result[0]["title"], "Auth Test Project")
        self.assertEqual(list_result[0]["id"], project_id)

        # Load
        load_result = asyncio.run(load_project(project_id, current_user=self.MOCK_USER))
        self.assertEqual(load_result["song"]["title"], "Auth Test Project")

        # Delete
        delete_result = asyncio.run(delete_project_endpoint(project_id, current_user=self.MOCK_USER))
        self.assertTrue(delete_result.ok)
        self.assertEqual(delete_result.id, project_id)

        # Verify deleted
        with self.assertRaises(Exception) as ctx:
            asyncio.run(load_project(project_id, current_user=self.MOCK_USER))
        self.assertIn("404", str(ctx.exception))

    def test_project_isolation_between_users(self):
        import asyncio

        from workers.api.models import ProjectData
        from workers.api.routes_projects import list_projects, save_project

        user_a = {"user_id": "user-a-iso", "username": "a"}
        user_b = {"user_id": "user-b-iso", "username": "b"}

        # User A saves a project
        data = ProjectData(version=2, song={"title": "User A Secret", "sourceType": "midi"})
        asyncio.run(save_project(data, current_user=user_a))

        # User B sees empty list
        list_b = asyncio.run(list_projects(current_user=user_b))
        self.assertEqual(len(list_b), 0)

        # User A sees their project
        list_a = asyncio.run(list_projects(current_user=user_a))
        self.assertEqual(len(list_a), 1)
        self.assertEqual(list_a[0]["title"], "User A Secret")

    # ------------------------------------------------------------------
    # Health check is a simple route — verify it's registered
    # ------------------------------------------------------------------

    def test_health_endpoint_registered(self):
        from workers.api.main import app

        routes = [(r.path, r.methods) for r in app.routes if hasattr(r, "path") and hasattr(r, "methods")]
        health_routes = [r for r in routes if r[0] == "/api/health"]
        self.assertEqual(len(health_routes), 1, "Health endpoint is registered")
        self.assertIn("GET", health_routes[0][1])

    # ------------------------------------------------------------------
    # Verify project routes require get_current_user dependency
    # ------------------------------------------------------------------

    def test_profile_summary_carries_no_score_or_raw_notes_and_survives_a_legacy_update(self):
        import asyncio

        from workers.api.models import ProjectDocumentV3
        from workers.api.routes_projects import practice_overview, save_project, update_project

        owner = {"user_id": "a", "username": "alice"}
        journal = {"version": 1, "events": [["a", 5, 30, 1]]}
        project = ProjectDocumentV3(
            version=3,
            revision=1,
            documentId="score",
            song={"title": "Andante", "notes": [{"pitch": 64}], "tracks": []},
            provenance={"lesson": {"journal": journal, "sessions": [{"secret": "raw"}]}},
        )
        created = asyncio.run(save_project(project, current_user=owner))
        other = {"user_id": "b", "username": "bob"}
        self.assertEqual(asyncio.run(practice_overview(current_user=other)), [])
        expected = [{"id": created.id, "title": "Andante", "documentId": "score", "journal": journal}]
        self.assertEqual(asyncio.run(practice_overview(current_user=owner)), expected)
        project.provenance = {"lesson": {"position": {"beat": 4}}}
        project.revision += 1
        asyncio.run(update_project(created.id, project, current_user=owner))
        self.assertEqual(asyncio.run(practice_overview(current_user=owner)), expected)

    def test_project_routes_have_auth_dependency(self):
        """Verify that project route handlers accept current_user parameter."""
        import inspect

        from workers.api.routes_projects import (
            delete_project_endpoint,
            list_projects,
            load_project,
            save_project,
        )

        for handler in [list_projects, save_project, load_project, delete_project_endpoint]:
            sig = inspect.signature(handler)
            params = list(sig.parameters.keys())
            self.assertIn("current_user", params, f"{handler.__name__} should have current_user parameter")


# ---------------------------------------------------------------------------
# Rate limiter unit tests
# ---------------------------------------------------------------------------


class RateLimiterTests(unittest.TestCase):
    """Unit tests for the in-memory rate limiter."""

    def setUp(self):
        from workers.api.rate_limit import reset_limits

        reset_limits()
        # Ensure rate limiting is enabled for these tests
        import workers.api.rate_limit as rl_mod

        self._orig_enabled = rl_mod.RATE_LIMIT_ENABLED
        rl_mod.RATE_LIMIT_ENABLED = True

    def tearDown(self):
        import workers.api.rate_limit as rl_mod

        rl_mod.RATE_LIMIT_ENABLED = self._orig_enabled

    def _make_request(self, path="/api/auth/register", client_ip="127.0.0.1"):
        from starlette.requests import Request

        scope = {
            "type": "http",
            "method": "POST",
            "path": path,
            "headers": [],
            "client": (client_ip, 12345),
            "server": ("localhost", 4173),
        }
        return Request(scope)

    def test_allows_requests_under_limit(self):
        import asyncio

        from workers.api.rate_limit import create_limit

        limiter = create_limit(5, 60)
        req = self._make_request()
        # Should not raise for first 5 requests
        for _ in range(5):
            asyncio.run(limiter(req))

    def test_blocks_after_limit_exceeded(self):
        import asyncio

        from workers.api.rate_limit import create_limit

        limiter = create_limit(3, 60)
        req = self._make_request()
        for _ in range(3):
            asyncio.run(limiter(req))
        # 4th request should raise 429
        with self.assertRaises(Exception) as ctx:
            asyncio.run(limiter(req))
        self.assertIn("429", str(ctx.exception))

    def test_reset_clears_limits(self):
        import asyncio

        from workers.api.rate_limit import create_limit, reset_limits

        limiter = create_limit(2, 60)
        req = self._make_request()
        for _ in range(2):
            asyncio.run(limiter(req))
        # Reset
        reset_limits()
        # Should work again
        for _ in range(2):
            asyncio.run(limiter(req))

    def test_disabled_limiter_allows_all(self):
        import asyncio

        import workers.api.rate_limit as rl_mod

        rl_mod.RATE_LIMIT_ENABLED = False
        limiter = rl_mod.create_limit(2, 60)
        req = self._make_request()
        # Should never block
        for _ in range(20):
            asyncio.run(limiter(req))

    def test_different_paths_have_separate_limits(self):
        import asyncio

        from workers.api.rate_limit import create_limit

        limiter = create_limit(2, 60)
        req_a = self._make_request("/api/auth/register")
        req_b = self._make_request("/api/auth/token")
        for _ in range(2):
            asyncio.run(limiter(req_a))
        # /api/auth/token should still work
        for _ in range(2):
            asyncio.run(limiter(req_b))

    def test_x_forwarded_for_respected(self):
        import asyncio

        from starlette.requests import Request

        from workers.api.rate_limit import create_limit, reset_limits

        reset_limits()
        limiter = create_limit(2, 60)

        scope = {
            "type": "http",
            "method": "POST",
            "path": "/api/auth/register",
            "headers": [(b"x-forwarded-for", b"10.0.0.1, 10.0.0.2")],
            "client": ("127.0.0.1", 12345),
            "server": ("localhost", 4173),
        }
        req = Request(scope)
        for _ in range(2):
            asyncio.run(limiter(req))
        # Different IP via X-Forwarded-For, different limit counter
        scope2 = {**scope, "headers": [(b"x-forwarded-for", b"10.0.0.99")]}
        req2 = Request(scope2)
        # Should not be blocked (different IP)
        asyncio.run(limiter(req2))


if __name__ == "__main__":
    unittest.main()
