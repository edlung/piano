# P6 Production Validation Report

**Date:** 2026-06-24
**Branch:** main
**Author:** Oleksandr Kliuiev / Claude Code

## 1. Summary

P6 was a **pre-deploy validation iteration** focused on production-readiness testing.
The smoke validation script was extended from a simple health check to a comprehensive
API-level smoke test covering auth flow, project CRUD, unauthorized access enforcement,
database health, and Celery worker responsiveness.

A new `production-smoke` CI job was added to the GitHub Actions test workflow,
validating the full 4-service Docker Compose stack on every push and PR to `main`.

All unit tests (30 JS + 149 Python) pass, linting and type checks are clean,
Docker image builds successfully, and the full smoke test passes with 12/12 checks.

**Verdict: the project is ready for a first real deployment.**

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `tools/smoke-prod.sh` | Rewritten — expanded from health-only to full API validation (auth, project CRUD, postgres, celery, unauthorized checks) | P6 core deliverable: production-like stack validation |
| `.env.prod.ci.example` | Created — CI-friendly env template with test-only values | Enables reproducible full-stack smoke testing in CI and locally |
| `.github/workflows/test.yml` | Added `production-smoke` job — builds compose stack, runs smoke script, always cleans up | Automated production validation in CI pipeline |
| `.gitignore` | Added `.env.prod` and `.env.prod.ci` to gitignore | Prevent accidental commit of filled-in env files |
| `DEPLOY.md` | Updated Quick smoke test section, added CI/local smoke instructions, env template table, smoke limitations | Documentation for enhanced smoke validation |

## 3. Smoke Script Enhancements

### Checks Added

The smoke script (`tools/smoke-prod.sh`) was expanded from a single health check to
a comprehensive 12-point validation:

1. **Env file validation** — detects placeholder secrets (`replace-with-*`, `changeme`, `your-domain.example`, CORS `*`) and fails early with a clear error message.
2. **Compose config validation** — `docker compose config` dry-run (works even with placeholder secrets).
3. **Health check** — `GET /api/health` returns 200 with postgres/celery status.
4. **Postgres health** — `pg_isready` inside the container.
5. **Auth register** — `POST /api/auth/register` creates a smoke user (`smoke_<timestamp>`).
6. **Auth login** — `POST /api/auth/token` returns a valid JWT (verified length > 10 chars).
7. **Unauthorized access** — `GET /api/projects` without token returns 401.
8. **Project create** — `POST /api/projects` with Bearer token creates a project, returns ID.
9. **Project list** — `GET /api/projects` with token includes the created project.
10. **Project get** — `GET /api/projects/{id}` returns project with expected title.
11. **Project delete** — `DELETE /api/projects/{id}` returns `ok=True`.
12. **Project verify deletion** — `GET /api/projects/{id}` after delete returns 404.

### Auth Flow

- Creates a unique smoke user with `smoke_<unix_timestamp>` username
- Handles 409 conflict gracefully (user already exists from previous run) — proceeds to login
- Extracts JWT token using Python's `json.load()` — no `jq` dependency
- Token stored in bash variable, passed via `Authorization: Bearer` header using bash arrays for correct quoting

### Project CRUD Flow

- Sends a minimal `ProjectData` payload: `{"version": 2, "song": {"title": "smoke-test-project"}}`
- Full lifecycle: create → list → get → delete → verify gone
- Project ID extracted from `SaveResponse.id`

### Celery Checks

- Container running status via `docker compose ps`
- `celery inspect ping` with up to 3 retries (3-second intervals)
- Non-fatal warning on ping failure (worker may still be initializing)

### Example Env Behavior

- When `ENV_FILE` contains "example" → config-only mode, skip service start
- When `ENV_FILE` has real values → also runs `detect_placeholders()` to catch unreplaced secrets
- Detects: `replace-with-*`, `changeme`, placeholder CORS origins, wildcard CORS
- Fails early with a clear error message pointing to the CI template

### Limitations

- Smoke user is left in the database (acceptable for dev/CI; documented)
- Rate limiting must be disabled (`RATE_LIMIT_ENABLED=0`) for the full smoke because auth/project API calls happen in quick succession
- Requires `python3` on the host for JSON parsing (no `jq` dependency)
- `celery inspect ping` may be flaky during initialization — retried 3 times, non-fatal

## 4. CI Production Smoke

### Added

Yes — a new `production-smoke` job was added to `.github/workflows/test.yml`.

### Workflow/Job Name

- **Workflow:** `Test` (existing)
- **Job:** `production-smoke` (new)

### What It Runs

1. Checkout code
2. Create `.env.prod.ci` with test-only values (inline heredoc)
3. `docker compose up -d --build` (4 services: web, celery-worker, postgres, redis)
4. `./tools/smoke-prod.sh .env.prod.ci` (full 12-point validation)
5. On failure: dump logs from all 4 services
6. Always: `docker compose down --volumes` + remove `.env.prod.ci`

### Cleanup Behavior

- `docker compose down --volumes` runs in an `if: always()` step
- Removes containers, networks, and volumes
- Deletes the `.env.prod.ci` file
- No image pushed to any registry
- No secrets used (test-only values)

### Runtime/Timeout

- **Timeout:** 15 minutes
- **Expected runtime:** ~5-7 minutes (build ~3 min, startup ~1 min, smoke ~30s)
- **Runs on:** `ubuntu-latest`

### Limitations

- Uses SQLite for the single-container `docker-build` job, but PostgreSQL for the full `production-smoke` job
- Does not test audio transcription (requires models not in CI)
- Does not test external services (YouTube download, etc.)
- Volumes are destroyed after the test (CI isolation)

## 5. Env Templates

### `.env.prod.ci.example` (New)

Created a CI-friendly environment template with:

| Variable | CI Value | Notes |
|---|---|---|
| `APP_ENV` | `production` | Matches production mode |
| `SECRET_KEY` | `test-secret-for-ci-only-do-not-use-in-prod` | Fixed test key |
| `CORS_ORIGINS` | `http://localhost:4173` | Localhost for CI |
| `POSTGRES_USER` | `piano` | Default |
| `POSTGRES_PASSWORD` | `test-password-ci-only` | Test-only |
| `POSTGRES_DB` | `piano` | Default |
| `RATE_LIMIT_ENABLED` | `0` | Disabled for CI smoke |
| `MAX_UPLOAD_SIZE_MB` | `100` | Default |
| `CELERY_ENABLED` | `1` | Enabled |

### `.gitignore` Update

Added `.env.prod` and `.env.prod.ci` to prevent accidental commits of filled-in env files.
Template files (`.env.prod.example`, `.env.prod.ci.example`) remain tracked.

## 6. Deploy Documentation Updates

`DEPLOY.md` was updated with:

- **Quick smoke test** section rewritten to reflect all 9 validation areas
- **CI smoke testing** subsection describing the GitHub Actions job
- **Local full-stack smoke** subsection with step-by-step instructions
- **Smoke test limitations** subsection documenting:
  - Smoke user left in DB
  - Rate limiting must be disabled
  - Celery ping retry behavior
- **Environment template files** table documenting all 5 env files

## 7. Checks Run

| Command | Result | Important Output |
|---|---|---|
| `npm test` | ✓ PASS | 30 JS tests passed, 149 Python tests passed, 0 failed |
| `npm run build` | ✓ PASS | Vite build: 127.57 kB JS + 20.41 kB CSS in 233ms |
| `ruff check workers/ tests/` | ✓ PASS | All checks passed! |
| `mypy workers/api/ --show-error-codes` | ✓ PASS | Success: no issues found in 13 source files |
| `docker build . -t piano-trainer:test` | ✓ PASS | Multi-stage build successful |
| `docker compose config` (with `.env.prod.example`) | ✓ PASS | All 4 services defined |
| `./tools/smoke-prod.sh .env.prod.example` | ✓ PASS | Config-only mode, 4 services listed |
| `./tools/smoke-prod.sh .env.prod.ci` (full) | ✓ PASS | **12/12 checks passed** |

## 8. Full Smoke Result

### Env Used

`.env.prod.ci` (copy of `.env.prod.ci.example`)

### Services Started

All 4 services healthy:
- `piano-web` (FastAPI on port 4173)
- `piano-celery-worker` (Celery worker)
- `piano-postgres` (PostgreSQL 16)
- `piano-redis` (Redis 7)

### Health Result

```
✓ GET /api/health returns 200
  Response: {"status":"ok","backend":"postgresql","version":"PostgreSQL 16.14",...}
```

### Auth Result

```
✓ POST /api/auth/register — user created (status 201)
✓ POST /api/auth/token — JWT obtained (length 200)
```

### Project CRUD Result

```
✓ POST /api/projects → created id=smoke-test-project-260624-131453
✓ GET /api/projects → project in list (status 200)
✓ GET /api/projects/{id} → title='smoke-test-project'
✓ DELETE /api/projects/{id} → deleted (ok=True)
✓ GET /api/projects/{id} after delete → 404 (gone)
```

### Unauthorized Access Result

```
✓ GET /api/projects (no token) → 401 (unauthorized)
```

### Postgres Result

```
✓ Postgres is healthy (pg_isready)
```

### Celery Result

```
✓ celery-worker container is running
✓ celery inspect ping — responsive (attempt 1)
  celery@ece67141fe2f: OK — pong (1 node online)
```

### Cleanup Result

```
✓ docker compose down --volumes: all volumes and network removed
```

### Summary

**12 passed, 0 failed** — all production validation checks pass.

## 9. Remaining Issues

### Blockers

- None

### High

- None

### Medium

- **In-memory rate limiting is per-process** — behind a load balancer with N workers, effective limit is N×configured. Supplement with proxy-level rate limiting for multi-worker deployments. (Pre-existing, documented in DEPLOY.md)
- **No CI/CD image registry push** — images are built in CI but not pushed to a container registry. Add registry push steps for automated production deployment. (Pre-existing, documented in DEPLOY.md)

### Low

- **Smoke user accumulation** — each full smoke run creates a unique user that stays in the database. For frequently-tested production instances, consider a periodic cleanup job or a dedicated smoke user. The current approach is acceptable for dev/CI.
- **Token storage security** — JWTs are in localStorage (XSS-vulnerable). Migrate to httpOnly cookies for stronger production security. (Pre-existing, documented in DEPLOY.md)
- **`celery inspect ping` formatting** — stdout includes terminal escape sequences (celery output coloring). The smoke script handles this gracefully via grep but the raw output could be cleaner.

## 10. Risks

| Risk | Severity | Mitigation |
|---|---|---|
| Smoke script adds ~5 min to CI | Low | Runs in parallel with other jobs; timeout set to 15 min |
| `.env.prod.ci.example` could be mistaken for real config | Low | File header explicitly warns with "TEST VALUES — NOT FOR PRODUCTION"; CI values are clearly labelled |
| Celery ping flakiness in CI | Low | 3 retries with 3s delay; non-fatal warning on failure |
| Compose stack may fail in CI due to resource limits | Medium | ubuntu-latest has 7GB RAM, 4 CPUs — sufficient for 4 lightweight services; 15-min timeout provides buffer |

## 11. Go/No-Go Recommendation

**GO for first deploy.**

All validation checks pass:
- 179 unit tests (30 JS + 149 Python) — all green
- Lint and type checks — clean
- Docker image builds successfully with non-root user
- 4-service production stack starts correctly with PostgreSQL, Redis, Celery
- Full API smoke test validates auth, project CRUD, authorization enforcement (12/12)
- CI pipeline automatically validates production readiness on every push/PR

The project has a solid foundation for a first real deployment. Remaining medium/low
issues are pre-existing, documented, and non-blocking for an initial deploy.

## 12. Suggested Next Step

**Deploy to a staging VPS** with the production compose stack and run the full smoke
test against the staging instance. This validates:
- Real network connectivity (DNS, TLS via reverse proxy)
- Real secrets management
- Disk/storage persistence across restarts
- Actual user-facing workflows

Steps for staging deploy:
```sh
# On staging host
git clone <repo>
cp .env.prod.example .env.prod
# Fill in real SECRET_KEY, CORS_ORIGINS, POSTGRES_PASSWORD
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
./tools/smoke-prod.sh .env.prod
# Configure reverse proxy (Caddy/nginx) with TLS
```
