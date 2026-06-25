# P4 Security Hardening Report

**Date:** 2026-06-24
**Branch:** `main`
**Status:** Complete

---

## 1. Summary

Two P3-remaining high-priority security risks are now closed:

1. **Project ownership gap** — authenticated users could load/delete any project
   by guessing its ID. Now `GET` and `DELETE /api/projects/{id}` enforce
   `project.user_id == current_user.user_id`. Inaccessible projects return
   **404** (not 403) to avoid leaking existence information.

2. **No rate limiting** — auth endpoints (`/register`, `/token`) and audio
   create/upload endpoints were unprotected against brute-force and abuse.
   An in-memory IP-based rate limiter now protects all four endpoints with
   configurable limits and an enable/disable toggle.

Additionally, the frontend now shows user-friendly messages for HTTP 429
responses instead of generic errors.

---

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `workers/api/rate_limit.py` | **New file** — custom in-memory IP-based rate limiter | Rate limiting for auth/audio endpoints |
| `workers/api/db.py` | Added `db_get_project_for_user()`, `db_delete_project_for_user()` | Ownership-aware project access |
| `workers/api/routes_projects.py` | `load_project` and `delete_project_endpoint` now use ownership-aware DB functions | Fix project ownership gap |
| `workers/api/routes_auth.py` | Added `Depends(create_limit(...))` to register and login | Rate limit auth endpoints |
| `workers/api/routes_audio.py` | Added `Depends(create_limit(...))` to `create_audio_job_endpoint` | Rate limit audio upload |
| `workers/api/routes_audio_import.py` | Added `Depends(create_limit(...))` to `create_audio_import_job` | Rate limit audio import |
| `apps/web/src/auth-client.js` | Added 429-specific error messages in register, login, and authFetchJson | Clear user-facing errors |
| `apps/web/src/audio-import.js` | Added 429-specific error message in `readApiJson()` | Clear user-facing errors |
| `tests/routes_projects_test.py` | Added 5 ownership enforcement tests + helper methods | Regression coverage |
| `tests/routes_auth_test.py` | Added `RateLimiterTests` class (6 tests) | Unit test coverage for limiter |
| `.env.example` | Added `RATE_LIMIT_ENABLED=1` | Document new config option |
| `.env.prod.example` | Added `RATE_LIMIT_ENABLED=1` | Document new config option |
| `docker-compose.prod.yml` | Added `RATE_LIMIT_ENABLED: ${RATE_LIMIT_ENABLED:-1}` to web service env | Pass config to production container |
| `DEPLOY.md` | Added "Rate limiting" section, updated security checklist, env table | Document new feature |

---

## 3. Project Ownership Hardening

### Old behavior

- `GET /api/projects/{id}` called `db_load_project(id)` — returned any project
  regardless of `user_id`, as long as the caller had any valid JWT.
- `DELETE /api/projects/{id}` called `db_delete_project(id)` — deleted any
  project regardless of ownership.

### New behavior

- Both endpoints now use ownership-aware DB functions:
  - `db_get_project_for_user(project_id, user_id)` — queries `WHERE id = $1 AND user_id = $2`
  - `db_delete_project_for_user(project_id, user_id)` — deletes `WHERE id = $1 AND user_id = $2`
- If the project doesn't exist OR belongs to another user, returns **404**.
  The 404 response is identical in both cases to avoid leaking existence.

### DB functions changed/added

| Function | SQL (PostgreSQL) | SQL (SQLite) |
|---|---|---|
| `db_get_project_for_user(id, uid)` | `SELECT data FROM projects WHERE id = $1 AND user_id = $2` | `SELECT data FROM projects WHERE id = ? AND user_id = ?` |
| `db_delete_project_for_user(id, uid)` | `DELETE FROM projects WHERE id = $1 AND user_id = $2` | `DELETE FROM projects WHERE id = ? AND user_id = ?` |

Existing `db_load_project()` and `db_delete_project()` are **preserved**
for backward compatibility (they are used internally by other code paths).

### 404 vs 403 decision

**Chose 404 over 403** because:
- 403 confirms "the resource exists but you can't access it", leaking existence.
- 404 treats "not found" and "not yours" identically — an attacker cannot
  distinguish between guessing a valid-but-inaccessible ID and a nonexistent ID.
- This follows the security best practice of not revealing resource existence.

### SQLite/PostgreSQL support

Both new functions have dual-driver implementations — PostgreSQL via `asyncpg`
and SQLite via `aiosqlite`. Tests run against SQLite. The `AND user_id = ?`
clause is identical across both drivers.

### Tests added

In `tests/routes_projects_test.py`:
1. `test_user_can_load_own_project` — User A saves, User A loads → success
2. `test_user_cannot_load_other_user_project` — User A saves, User B loads → 404
3. `test_user_can_delete_own_project` — User A saves, User A deletes → success
4. `test_user_cannot_delete_other_user_project` — User A saves, User B deletes → 404
5. `test_unauthenticated_cannot_load_project` — No token → 401

---

## 4. Rate Limiting

### Implementation choice: custom in-memory limiter

Chose a **custom in-memory limiter** over `slowapi` because:
- `slowapi` requires `request: Request` in every route function signature,
  which would break direct-handler-call test patterns.
- The custom limiter uses a FastAPI `Depends` factory — the limiter's own
  `request: Request` parameter is resolved by FastAPI's nested dependency
  injection, so route handlers don't need to declare it.
- No new dependencies required in `requirements.txt`.
- Suitable for single-process MVP deployments.

### Implementation details

- File: `workers/api/rate_limit.py`
- Storage: `dict[str, list[float]]` — keyed by `ip:path`, values are sorted
  request timestamps.
- Algorithm: sliding window — timestamps older than `window_seconds` are
  dropped on each check; if `len(stamps) >= max_requests`, return 429.
- Periodic cleanup: removes entries with no recent timestamps (runs at most
  once per 60 seconds).
- IP extraction: prefers `X-Forwarded-For` header, falls back to
  `request.client.host`.

### Endpoints protected

| Endpoint | Method | Limit | Window |
|---|---|---|---|
| `/api/auth/register` | POST | 5 | 60 s |
| `/api/auth/token` | POST | 10 | 60 s |
| `/api/audio-jobs` | POST | 3 | 60 s |
| `/api/audio-import/jobs` | POST | 3 | 60 s |

### Configuration

| Variable | Default | Description |
|---|---|---|
| `RATE_LIMIT_ENABLED` | `1` | Set to `0` to disable all rate limiting |

### Behavior on 429

- HTTP status: **429 Too Many Requests**
- Response body: `{"detail": "Too many requests. Please wait and try again."}`
- Frontend: shows user-friendly message ("Too many registration attempts.
  Please wait and try again." / "Too many requests. Please wait and try again.")

### Limitations

- **In-memory only** — counters are lost on restart.
- **Per-process** — in multi-worker deployments (gunicorn with >1 worker, or
  multiple containers behind a load balancer), each process has its own
  counter. The effective limit becomes `N_workers × limit`.
- **No persistent storage** — not suitable for production at scale without
  a Redis-backed store.
- **IP-based** — shared IPs (NAT, corporate networks) share the same limit.
- **Not bypassable per-user** — no admin/trusted-user allowlist.

### Recommendations for scale

For production with >1 worker, supplement with:
- Reverse-proxy rate limiting (Caddy `rate_limit`, nginx `limit_req_zone`)
- Or migrate to a Redis-backed limiter (e.g., `slowapi` with Redis backend)

---

## 5. Frontend Error Handling

### Changes

**`apps/web/src/auth-client.js`:**
- `register()` — added 429-specific error: "Too many registration attempts.
  Please wait and try again."
- `login()` — added 429-specific error: "Too many login attempts. Please wait
  and try again."
- `authFetchJson()` — added 429-specific error: "Too many requests. Please
  wait and try again."

**`apps/web/src/audio-import.js`:**
- `readApiJson()` — added 429-specific error: "Too many requests. Please
  wait and try again."

All other API calls flow through `authFetchJson` or `readApiJson`, so they
inherit the 429 handling automatically. `project-store.js` uses
`authFetchJson` and is covered.

---

## 6. Env & Docs

### `.env.example`
Added:
```
# --- Rate limiting ---
RATE_LIMIT_ENABLED=1
```

### `.env.prod.example`
Added:
```
# --- Rate limiting ---
RATE_LIMIT_ENABLED=1
```

### `docker-compose.prod.yml`
Added to `web` service environment:
```yaml
RATE_LIMIT_ENABLED: ${RATE_LIMIT_ENABLED:-1}
```

### `DEPLOY.md`
- Updated security checklist: removed "no rate limiting" item, added note
  about proxy-level supplement for multi-worker.
- Added new "Rate limiting" section with:
  - Protected endpoints table with limits
  - Configuration variable documentation
  - Limitations of in-memory approach
  - Instructions for disabling
- Added `RATE_LIMIT_ENABLED` to the environment variables table.

---

## 7. Tests

| Command | Result | Notes |
|---|---|---|
| `npm test` | **30 passed, 0 failed** | All JS unit tests |
| `npm run build` | **Build succeeded** | Vite production bundle |
| `.venv/bin/python3 -m pytest tests/ -v` | **149 passed** | All Python tests, including 5 new ownership + 6 new rate limiter tests |
| `.venv/bin/python3 -m ruff check workers/ tests/` | Pre-existing warnings only | No new issues from P4 changes |
| `.venv/bin/python3 -m mypy workers/api/ --show-error-codes` | **no issues found** | All 13 source files pass type check |
| `docker build . -t piano-trainer:test` | **Build succeeded** | Multi-stage build (Node + Python) |
| `docker compose -f docker-compose.prod.yml --env-file .env.prod.example config` | **Valid config** | `RATE_LIMIT_ENABLED: "1"` confirmed |

### New test details

**Ownership tests** (`tests/routes_projects_test.py`):
- `test_user_can_load_own_project` — PASS
- `test_user_cannot_load_other_user_project` — PASS (404)
- `test_user_can_delete_own_project` — PASS
- `test_user_cannot_delete_other_user_project` — PASS (404)
- `test_unauthenticated_cannot_load_project` — PASS (401)

**Rate limiter tests** (`tests/routes_auth_test.py`):
- `test_allows_requests_under_limit` — PASS
- `test_blocks_after_limit_exceeded` — PASS (429)
- `test_reset_clears_limits` — PASS
- `test_disabled_limiter_allows_all` — PASS
- `test_different_paths_have_separate_limits` — PASS
- `test_x_forwarded_for_respected` — PASS

---

## 8. Remaining Issues

### Blockers
- None

### High
- **No Redis-backed rate limiting** — in-memory limiter loses state on restart
  and doesn't work correctly with >1 worker. For production at scale, add
  Redis-backed rate limiting or proxy-level limiting.
- **Token storage in localStorage** — XSS vulnerability. Migrate to httpOnly
  cookies with `Set-Cookie` from `/api/auth/token`.

### Medium
- **No password reset flow** — if a user loses their password, there is no
  recovery mechanism.
- **No email verification** — any email can be used at registration without
  verification.
- **No account lockout** — rate limiting helps but doesn't lock accounts after
  repeated failed login attempts specifically.

### Low
- **No admin audit log** — no record of who accessed/deleted which project.
- **No per-user rate limit override** — trusted users cannot be exempted from
  rate limits.
- **`X-Forwarded-For` trust model** — the app trusts the first IP in
  `X-Forwarded-For`. Behind untrusted proxies, this could be spoofed. In
  production, ensure only your reverse proxy can reach the app directly.

---

## 9. Risks

- **Rate limiter doesn't interfere with Docker healthcheck** — the healthcheck
  calls `GET /api/health` which has no rate limit. Verified.
- **Rate limiter doesn't limit static files** — `StaticFiles` are mounted
  directly and bypass the limiter. Verified.
- **Backward compatibility** — project `list` and `save` endpoints are
  unchanged. Only `load` and `delete` have stricter ownership checks.
  Existing clients that share project IDs between users will now get 404
  instead of the project data. This is the intended security fix.
- **Test isolation** — rate limiter tests reset state via `reset_limits()`
  and toggle `RATE_LIMIT_ENABLED` in setUp/tearDown. Other tests call route
  handlers directly (bypassing FastAPI Depends), so the limiter doesn't run
  in those tests.
- **No performance regression** — the rate limiter adds O(1) amortized work
  per request (dict lookup + list filter of typically <20 items).

---

## 10. Suggested Next Step

**P5: Session hardening** — migrate JWT storage from `localStorage` to
httpOnly Secure SameSite cookies. This would require:
- Setting `Set-Cookie` header in `/api/auth/token` response
- Adding a logout endpoint that clears the cookie
- Adding CSRF protection (double-submit cookie pattern or `X-Requested-With`
  header check)
- Updating the frontend to not manually manage tokens
- The current `Authorization: Bearer` header approach can be kept as a
  fallback for API clients.

This is the highest-impact remaining security improvement because it
addresses the XSS token theft risk documented in DEPLOY.md.

---

## Appendix A: Rate Limiter Architecture

```
Request → FastAPI → Depends(create_limit(N, T))
                         ↓
                   _limiter(request: Request)
                         ↓
                   RATE_LIMIT_ENABLED? ─── No ──→ pass
                         ↓ Yes
                   extract IP from X-Forwarded-For / request.client
                         ↓
                   key = f"{ip}:{path}"
                         ↓
                   prune old timestamps (> T seconds)
                         ↓
                   len(stamps) >= N? ─── Yes ──→ HTTP 429
                         ↓ No
                   stamps.append(now)
                         ↓
                       pass
```

## Appendix B: Ownership Check Flow

```
Request → GET/DELETE /api/projects/{id}
                ↓
          get_current_user → JWT valid? ─── No ──→ 401
                ↓ Yes
          db_get_project_for_user(id, user_id)
                ↓
          project.user_id == current_user.user_id?
                ↓ Yes                    ↓ No
          return project             return None → 404
```
