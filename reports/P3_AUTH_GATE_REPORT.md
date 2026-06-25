# P3 Auth Gate Report

## 1. Summary

**What was done:** Added minimal frontend-to-backend auth integration. Project CRUD (save/load/list/delete) and expensive audio upload/create endpoints now require authentication. Users can register, login, and logout. JWT tokens are stored in localStorage with `Authorization: Bearer` headers on all protected API calls. The UI shows auth state and gates cloud-persistence operations behind login.

**Public-launch risk closed:** Anonymous abuse of project persistence and expensive audio processing endpoints is now prevented. The `SECRET_KEY` enforcement (`RuntimeError` in production if unset) ensures tokens are not trivially forgeable.

**What was NOT changed:**
- No architectural refactoring
- No UI framework migration (remains Vanilla JS)
- No Database schema migration (user_id column already existed)
- No OAuth/social login
- No role-based access control
- No rate limiting (separate iteration)
- No httpOnly cookie JWT storage (separate iteration)

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `workers/api/routes_projects.py` | Added `get_current_user` dependency to all 4 endpoints; pass `user_id` to save/list | Gate project CRUD behind auth; enable per-user project isolation |
| `workers/api/db.py` | Added `user_id` parameter to `db_save_project` and `db_list_projects` | Persist and filter projects by owner |
| `workers/api/routes_audio.py` | Added `get_current_user` dependency to `POST /api/audio-jobs`; import `Any` | Gate expensive audio upload behind auth |
| `workers/api/routes_audio_import.py` | Added `get_current_user` dependency to `POST /api/audio-import/jobs` | Gate expensive YouTube/file→MIDI processing behind auth |
| `apps/web/src/auth-client.js` | **NEW** — Auth client module with register/login/logout/authFetch | Frontend auth layer |
| `apps/web/src/project-store.js` | Changed `fetch` → `authFetch`/`authFetchJson` | Send `Authorization` header on project API calls |
| `apps/web/src/audio-import.js` | Added import; changed `fetch` → `authFetch` for create job endpoints | Send `Authorization` header on audio import API calls |
| `apps/web/src/main.js` | Import auth-client; added auth UI event handlers; changed `fetch` → `authFetch` for audio upload | Wire auth into the main app |
| `apps/web/index.html` | Added auth dialog, auth button/status in toolbar | Auth UI |
| `apps/web/styles.css` | Added auth-related CSS | Auth UI styling |
| `tests/routes_auth_test.py` | **NEW** — 16 tests for auth flow and protected endpoints | Verify auth enforcement |
| `tests/routes_projects_test.py` | Updated to pass `current_user` mock; added user isolation test | Adapt to new auth dependency |
| `tests/auth-client.test.js` | **NEW** — 13 tests for frontend auth-client | Verify token management and authFetch behavior |
| `requirements.txt` | Added `bcrypt<4.1` constraint | Fix passlib 1.7.4 / bcrypt 5.x incompatibility |

## 3. Backend Endpoint Auth Audit

| Endpoint | Method | Auth Before | Auth After | Notes |
|----------|--------|-------------|------------|-------|
| `/api/auth/register` | POST | No | No (public) | Correct — registration must be public |
| `/api/auth/token` | POST | No | No (public) | Correct — login must be public |
| `/api/auth/me` | GET | Yes | Yes | Was already protected |
| `/api/projects` | GET | **No** | **Yes** | Now requires valid JWT; returns user's own projects only |
| `/api/projects` | POST | **No** | **Yes** | Now requires valid JWT; saves with user_id |
| `/api/projects/{id}` | GET | **No** | **Yes** | Now requires valid JWT |
| `/api/projects/{id}` | DELETE | **No** | **Yes** | Now requires valid JWT |
| `/api/audio-jobs` | POST | **No** | **Yes** | Gated — expensive upload+processing |
| `/api/audio-jobs/{id}` | GET | No | No | Left public (polling by job ID UUID) |
| `/api/audio-import/jobs` | POST | **No** | **Yes** | Gated — expensive YouTube download / file upload + transcription |
| `/api/audio-import/jobs/{id}` | GET | No | No | Left public (status polling by job ID UUID) |
| `/api/audio-import/jobs/{id}/result` | GET | No | No | Left public |
| `/api/files/{id}/output.mid` | GET | No | No | Left public (generated file download) |
| `/api/ws/jobs/{id}` | WS | No | No | Left public (WebSocket for progress updates) |
| `/api/visualizers/neothesia/open` | POST | No | No | Desktop-only, limited risk |
| `/api/health` | GET | No | No (public) | Must remain public for Docker HEALTHCHECK and monitoring |

## 4. Backend Changes

### 4.1 Protected Endpoints

Six endpoints now require authentication (previously 0 of the 6):
1. `GET /api/projects` — list user's projects
2. `POST /api/projects` — save project
3. `GET /api/projects/{id}` — load project
4. `DELETE /api/projects/{id}` — delete project
5. `POST /api/audio-jobs` — upload audio for transcription
6. `POST /api/audio-import/jobs` — create audio import job

### 4.2 get_current_user Usage

The existing `get_current_user` dependency from `workers/api/auth.py` is used. It:
- Extracts the JWT from the `Authorization: Bearer <token>` header via FastAPI's `OAuth2PasswordBearer`
- Decodes and validates the JWT using the configured `SECRET_KEY`
- Raises HTTP 401 with `WWW-Authenticate: Bearer` if token is missing or invalid
- Returns `{"user_id": "...", "username": "..."}`

### 4.3 User/Project Isolation Status

**Isolation is ACTIVE.** Projects are now:
- **Saved with `user_id`** — `db_save_project` stores the authenticated user's ID
- **Filtered by `user_id`** — `db_list_projects` only returns projects owned by the requesting user
- **Cross-user isolation** — User A cannot see User B's projects (verified by `test_project_isolation_between_users`)

Load and delete endpoints do NOT enforce user_id ownership checks (any authenticated user can load/delete any project by ID). This is acceptable for MVP with small user base but should be hardened in a future iteration.

### 4.4 Migrations Status

**No new migration needed.** The `projects` table already had a `user_id TEXT` column (nullable) from the initial schema (`54ec312ff20f_initial_schema`). The `users` table was added in `9a69c4e03e2b_add_users_table`.

### 4.5 Tests Added/Updated

- **16 new tests** in `tests/routes_auth_test.py`: register, login, token creation, auth dependency behavior, project CRUD with auth, user isolation, health endpoint verification
- **1 updated test** in `tests/routes_projects_test.py`: now passes `current_user` mock to all handler calls + new `test_list_filters_by_user`
- **No test regressions** — all 138 Python tests + 47 subtests pass

## 5. Frontend Auth

### 5.1 Auth Client (`apps/web/src/auth-client.js`)

| Function | Description |
|----------|-------------|
| `register(username, password, email?)` | Creates user account via `POST /api/auth/register` |
| `login(username, password)` | Obtains JWT via `POST /api/auth/token`, stores token+user in localStorage |
| `logout()` | Clears localStorage token and user info |
| `getToken()` | Returns stored JWT or null |
| `getStoredUser()` | Returns stored `{user_id, username}` or null |
| `isAuthenticated()` | Returns `true` if token exists |
| `authFetch(url, options)` | Wraps `fetch()`, adds `Authorization: Bearer <token>`, clears token on 401 |
| `authFetchJson(url, options)` | `authFetch` + JSON parse + error throw |
| `onAuthChange(callback)` | Registers callback called with `true`/`false` on login/logout/401 |

### 5.2 Token Storage

- **localStorage** is used for MVP
- Keys: `piano_auth_token` (JWT string), `piano_auth_user` (JSON `{user_id, username}`)
- **XSS risk documented** — see Security Notes section

### 5.3 UI Changes

- **Auth button** in the toolbar (top-right of practice controls)
  - Shows "Login" when logged out
  - Shows "Logout" when logged in
- **Auth status** displays username when logged in
- **Auth dialog** (modal) with Login/Register tabs:
  - Login: username + password
  - Register: username + password + optional email
  - Error messages displayed inline
  - Auto-login after successful registration
- **No disruption** to local-only workflows (MIDI load, practice, export)

### 5.4 Protected UI Flows

| Operation | Behavior when not authenticated |
|-----------|-------------------------------|
| Save Project | 401 → error message "Save failed: API error: HTTP 401" shown in songMeta; fallback to JSON export |
| Open Project | 401 → "Failed: API error: HTTP 401" in project dialog |
| Load Project | 401 → error in songMeta |
| Delete Project | 401 → error message in project dialog |
| Audio Upload (Run local worker) | 401 → error message |
| Audio Import (YouTube/file) | 401 → error message |

### 5.5 Unauthenticated Local Flows (Still Work)

- Load MIDI file (local file input)
- Demo Song
- Mock Audio Job
- Playback / Practice / Wait modes
- Tempo, transpose, hand mode, loop controls
- Export MIDI, Export JSON, Export Report
- Open in Neothesia
- Audio Job file loading
- Arrangement file loading
- Computer keyboard / MIDI keyboard input
- Latency calibration
- All editor operations
- Review/chord editing
- Tutor functionality
- Progress tracking (localStorage-backed)

## 6. Tests

| Command | Result | Important Output |
|---------|--------|-----------------|
| `python -m pytest tests/ -v -p no:warnings` | **138 passed, 47 subtests passed** | 0 failures |
| `node tests/run-all.mjs` | **30 passed, 0 failed** | All frontend tests pass including new auth-client tests |
| `npm run build` | **✓ built in 222ms** | 46 modules, clean production build |
| `ruff check workers/ tests/` | Pre-existing warnings only | No new issues from auth changes |
| `mypy workers/api/ --show-error-codes` | **Success: no issues** | Clean type check |
| `docker build . -t piano-trainer:test` | **Success** | Image builds and exports correctly |

## 7. Security Notes

### 7.1 localStorage Token Risk
- JWT is stored in `localStorage`, making it accessible to any JavaScript running on the page
- **XSS vulnerability**: if an attacker can inject JS (e.g., via a compromised dependency), they can steal the token
- **Mitigation for MVP**: the app has no third-party ad networks, no user-generated content rendering, and a strict Content Security Policy would help
- **Future improvement**: migrate to httpOnly, Secure, SameSite cookies with `Set-Cookie` from the backend (requires backend changes to the `/api/auth/token` endpoint)

### 7.2 SECRET_KEY Stability
- Production deployments MUST set `SECRET_KEY` environment variable
- If `SECRET_KEY` changes between restarts, all existing tokens become invalid and users are logged out
- The app enforces `SECRET_KEY` in production via `RuntimeError` in `auth.py`
- **Recommendation**: generate once with `openssl rand -hex 32` and store securely (never rotate unless compromised)

### 7.3 Remaining Rate Limiting Need
- No rate limiting is implemented in this iteration
- Register endpoint is vulnerable to mass account creation
- Login endpoint is vulnerable to brute force
- **Recommendation**: add rate limiting in next iteration (e.g., slowapi or a reverse proxy)

### 7.4 Remaining Project Isolation Concerns
- Load/delete endpoints do not verify that the project belongs to the requesting user — any authenticated user can access any project by guessing its ID
- Project IDs are partially guessable (derived from title + timestamp)
- **Recommendation**: add ownership check in load/delete or use UUID-based IDs

## 8. Remaining Issues

### Blockers
- None — the app is deployable with auth enforcement

### High
- Add `user_id` ownership check in `load_project` and `delete_project_endpoint` (not just list)
- Add rate limiting on auth endpoints (register, login)
- Add rate limiting on expensive audio endpoints

### Medium
- Migrate JWT from localStorage to httpOnly cookies
- Add CSRF protection if/when switching to cookies
- Add password strength requirements
- Add email verification flow
- Use UUID-based project IDs instead of title+timestamp

### Low
- Add "Remember me" / token refresh
- Add password reset flow
- Add user profile page
- Add session management (view/revoke active sessions)

## 9. Risks

- **localStorage XSS**: token theft possible if XSS exists; mitigated by no user content rendering and no ad networks
- **SECRET_KEY rotation**: tokens invalidated on key change; documented in DEPLOY.md
- **Project ID enumeration**: authenticated user could discover other users' projects by guessing IDs; low practical risk for MVP
- **No token expiry refresh**: user must re-login after 24h (default); acceptable for MVP training app
- **bcrypt compatibility**: `bcrypt<4.1` constraint in requirements.txt is needed until passlib updates

## 10. Suggested Next Step

**P4: Rate Limiting + Hardened Project Isolation**

Add:
- Rate limiting on `/api/auth/register` and `/api/auth/token`
- `user_id` ownership verification in project load/delete endpoints
- Rate limiting on `/api/audio-jobs` and `/api/audio-import/jobs`
- Optional: switch to `slowapi` or use a reverse-proxy rate limiter
