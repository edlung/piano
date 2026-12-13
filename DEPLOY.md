# Deploying Piano Trainer

Production-like deployment with Docker Compose — PostgreSQL, Redis, and the
Piano Trainer web application behind a single entry point.

## Quick smoke test

Before a full deploy, run the smoke script to validate the compose configuration
and run a comprehensive API smoke test:

```sh
# Config-only validation (safe, works with placeholder secrets):
./tools/smoke-prod.sh .env.prod.example

# Full smoke test (requires real secrets in .env.prod):
./tools/smoke-prod.sh .env.prod

# CI/local smoke test with test-only values:
cp .env.prod.ci.example .env.prod.ci
echo "SECRET_KEY=$(openssl rand -hex 32)" >> .env.prod.ci
./tools/smoke-prod.sh .env.prod.ci
```

The script validates:

1. **Env file** — detects placeholder secrets (`replace-with-*`, `change-me-*`, keys printed in this repository, `your-domain.example`) and fails early if real values are needed but placeholders remain.
2. **Compose config** — validates `docker compose config` against the env file.
3. **Health** — `GET /api/health` reads a table and returns 200, or 503 when the database does not answer.
4. **Postgres** — `pg_isready` inside the container.
5. **Auth flow** — registers a temporary smoke user (`smoke_<timestamp>`), logs in, and obtains a JWT token.
6. **Project CRUD** — creates a smoke project, lists it, retrieves it by ID, deletes it, and verifies the project is gone (404).
7. **Unauthorized access** — `GET /api/projects` without a token returns 401.
8. **Celery worker** — checks that the `celery-worker` container is running, and pings it via `celery inspect ping` (with retries).
9. **Cleanup** — deletes the smoke project via API. The smoke user is intentionally left in the database (acceptable for dev/CI).

Volumes are never deleted by the script. The script exits with code 0 on success, 1 on any failure.

### CI smoke testing

A `production-smoke` job in `.github/workflows/test.yml` runs the full smoke
script in CI on every push/PR to `main`.  It uses test-only secrets and
disables rate limiting (`RATE_LIMIT_ENABLED=0`).  See
`.env.prod.ci.example` for the CI env template.

### Local full-stack smoke

```sh
# 1. Copy CI template (test-only values, safe for local use) and add a key
cp .env.prod.ci.example .env.prod.ci
echo "SECRET_KEY=$(openssl rand -hex 32)" >> .env.prod.ci

# 2. Run full smoke
./tools/smoke-prod.sh .env.prod.ci

# 3. Cleanup after smoke
docker compose -f docker-compose.prod.yml --env-file .env.prod.ci down

# 4. Remove CI env file (optional — it's gitignored)
rm .env.prod.ci
```

### Smoke test limitations

- A temporary smoke user is created and **left in the database** after the test.
  This is acceptable for dev/CI environments.  For production, consider cleaning
  up the user or running smoke against a staging instance.
- Rate limiting must be **disabled** (`RATE_LIMIT_ENABLED=0`) when running the
  full smoke test, because the auth/project API calls happen in quick succession
  and would otherwise trigger the in-memory rate limiter.
- `celery inspect ping` is retried up to 3 times (non-fatal warning if it fails
  — the worker may still be initializing).

See `tools/smoke-prod.sh` for implementation details.

## Prerequisites

- **Docker** 24+ and **Docker Compose** v2+
- A domain name with DNS configured (optional — required for public access)
- A reverse proxy (nginx / Caddy / Traefik) with TLS for public deployment
- Enough disk space:
  - Audio uploads: budget at least 1 GB for trial use, more for regular use
  - Models: ~200 MB per transcription model checkpoint
  - Postgres data: grows with project count (typically < 100 MB)

## First production-like run

```sh
# 1. Copy template and fill in secrets
cp .env.prod.example .env.prod

# 2. Edit .env.prod — these three are mandatory:
#    - SECRET_KEY       (openssl rand -hex 32)
#    - CORS_ORIGINS     (https://your-domain.example)
#    - POSTGRES_PASSWORD (strong random password)

# 3. Build and start all services
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build

# 4. Check health
curl http://localhost:4173/api/health
# Expected: {"status":"ok","backend":"postgresql",...}

# 5. Open in browser
open http://localhost:4173
```

## Required environment variables

| Variable | Required | Example | Notes |
|---|---|---|---|
| `APP_ENV` | yes | `production` | Must be `production` |
| `SECRET_KEY` | yes in production | `a1b2c3...` (64 hex chars) | Generate with `openssl rand -hex 32`. The app does not start with a placeholder from this repository |
| `CORS_ORIGINS` | yes | `https://piano.example.com` | Comma-separated; never `*` in production |
| `DATABASE_URL` | no (composed) | `postgresql://piano:...@postgres:5432/piano` | Pre-set in compose; or URL for external DB |
| `REDIS_URL` | no (composed) | `redis://redis:6379/0` | Pre-set in compose |
| `POSTGRES_USER` | yes | `piano` | |
| `POSTGRES_PASSWORD` | yes | strong password | |
| `POSTGRES_DB` | yes | `piano` | |
| `MAX_UPLOAD_SIZE_MB` | no | `100` | Default: 100 |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | no | `1440` | JWT lifetime in minutes (24h default) |
| `JWT_ALGORITHM` | no | `HS256` | JWT signing algorithm |
| `CELERY_ENABLED` | no | `1` | Set `0` to disable background tasks |
| `PIANO_TRANSCRIPTION_MODEL_DIR` | no | `storage/models/piano_transcription` | Custom model directory |
| `PIANO_TRANSCRIPTION_CHECKPOINT_PATH` | no | `.../checkpoint.pth` | Specific checkpoint file |
| `RATE_LIMIT_ENABLED` | no | `1` | Set `0` to disable in-memory rate limiting |

### Environment template files

| File | Purpose | Git-tracked |
|---|---|---|
| `.env.example` | Development env template | Yes |
| `.env.prod.example` | Production env template with placeholder secrets | Yes |
| `.env.prod.ci.example` | CI/local smoke test template with test-only values | Yes |
| `.env.prod` | Actual production env (gitignored) | No |
| `.env.prod.ci` | Actual CI env values (gitignored) | No |

## Storage volumes

| Volume / Directory | Purpose | Persistence |
|---|---|---|
| `piano_uploads` | Uploaded audio files (MIDI, MP3, WAV) | Named volume — survives container restart |
| `piano_generated` | Generated MIDI and audio output | Named volume |
| `piano_projects` | Saved project files | Named volume |
| `piano_audio_import` | Audio import job files (YouTube downloads, stems) | Named volume |
| `piano_models` | Piano transcription model checkpoints | Named volume |
| `piano_pgdata` | PostgreSQL data directory | Named volume |
| `piano_redisdata` | Redis RDB/AOF persistence | Named volume |

All named volumes are defined in `docker-compose.prod.yml` and persist
across `docker compose down` unless `-v` is used.

## Security checklist

- [ ] **Set strong SECRET_KEY** — 64+ hex characters, random, never shared
- [ ] **Set production CORS_ORIGINS** — exact `https://` domain, never `*`
- [ ] **Do not expose Postgres/Redis** — ports are commented out in compose by default
- [ ] **Put a reverse proxy in front** — nginx, Caddy, or Traefik with TLS for public access
- [ ] **Configure automated backups** — at minimum, pg_dump Postgres nightly
- [ ] **Consider rate limiting at proxy** — the app has built-in in-memory rate limiting on auth/audio endpoints; add proxy-level limiting for multi-worker deployments
- [ ] **Use environment-specific .env.prod** — never commit `.env.prod` to git
- [ ] **Keep Docker and images updated** — run `docker compose pull` periodically for base images

## Reverse proxy example (Caddy)

```
piano.example.com {
    reverse_proxy localhost:4173
}
```

Caddy auto-provisions TLS. For nginx, use `proxy_pass http://localhost:4173;`
and pair with certbot for Let's Encrypt.

## Architecture

The production compose stack runs four services:

| Service | Container | Purpose |
|---|---|---|
| `web` | `piano-web` | FastAPI app on port 4173 |
| `celery-worker` | `piano-celery-worker` | Background audio transcription jobs |
| `postgres` | `piano-postgres` | User data, projects, job metadata |
| `redis` | `piano-redis` | Celery broker/backend, session cache |

## Operations

```sh
# --- View logs ---
docker compose -f docker-compose.prod.yml logs -f web
docker compose -f docker-compose.prod.yml logs -f celery-worker
docker compose -f docker-compose.prod.yml logs -f --tail=100   # last 100 lines

# --- Restart everything ---
docker compose -f docker-compose.prod.yml restart

# --- Restart individual services ---
docker compose -f docker-compose.prod.yml restart web
docker compose -f docker-compose.prod.yml restart celery-worker

# --- Stop ---
docker compose -f docker-compose.prod.yml down

# --- Rebuild after code changes ---
docker compose -f docker-compose.prod.yml up -d --build

# --- Rebuild without cache (clean build) ---
docker compose -f docker-compose.prod.yml build --no-cache
docker compose -f docker-compose.prod.yml up -d

# --- Backup Postgres ---
docker compose -f docker-compose.prod.yml exec postgres \
    pg_dump -U piano piano > backup-$(date +%Y%m%d).sql

# --- Restore Postgres ---
docker compose -f docker-compose.prod.yml exec -T postgres \
    psql -U piano piano < backup-20240601.sql

# --- Destroy everything (including data) ---
docker compose -f docker-compose.prod.yml down -v
```

### Celery worker management

**View worker logs:**
```sh
docker compose -f docker-compose.prod.yml logs -f celery-worker
```

**Restart the worker** (e.g. after deploying new transcription code):
```sh
docker compose -f docker-compose.prod.yml restart celery-worker
```

**Temporarily disable the worker** if audio transcription is not needed:
```sh
docker compose -f docker-compose.prod.yml stop celery-worker
```
To re-enable:
```sh
docker compose -f docker-compose.prod.yml up -d celery-worker
```

To disable entirely (scale to zero):
```sh
docker compose -f docker-compose.prod.yml up -d --scale celery-worker=0
```

**Check Redis connectivity** (Celery depends on Redis):
```sh
docker compose -f docker-compose.prod.yml exec redis redis-cli ping
# Expected: PONG
```

**Check Celery worker status:**
```sh
docker compose -f docker-compose.prod.yml exec celery-worker \
    celery -A workers.celery_app inspect ping
# Expected: {'celery@piano-celery-worker': {'ok': 'pong'}}
```

**Check active/running jobs:**
```sh
docker compose -f docker-compose.prod.yml exec celery-worker \
    celery -A workers.celery_app inspect active
```

### Database migrations

Migrations run automatically at application startup via Alembic (called from
`init_db()` in `workers/api/db.py`). No manual migration step is needed.

If Alembic is not available in the image, the app falls back to creating tables
directly with `CREATE TABLE IF NOT EXISTS`.

## Auth

Authentication is enforced for project persistence and audio processing:
- **Register** at `POST /api/auth/register`
- **Login** at `POST /api/auth/token` (returns JWT)
- **Frontend** stores the JWT in `localStorage` and adds `Authorization: Bearer <token>` to protected API calls
- **Protected endpoints**: project CRUD, audio upload, audio import create

### SECRET_KEY stability

The `SECRET_KEY` environment variable is used to sign and verify JWTs.
**If `SECRET_KEY` changes between restarts, all existing tokens become invalid**
and users will be logged out. Generate a strong random key once and keep it
stable across deployments:

```sh
openssl rand -hex 32
```

### Token storage security

For the MVP, JWTs are stored in `localStorage` in the browser. This is
vulnerable to XSS (cross-site scripting) attacks — if malicious JavaScript
executes on the page, it can read the token.

For stronger production security in a future iteration, migrate to httpOnly,
Secure, SameSite cookies with `Set-Cookie` from the `/api/auth/token` endpoint.

## Known limitations

- **Audio transcription is CPU/GPU heavy** — the Celery worker processes one
  job at a time (`--concurrency=1`). Large audio files can take minutes.
  For CPU-heavy workloads, consider a larger host or a dedicated worker machine.
- **Local Docker volumes are not object storage** — `piano_uploads`,
  `piano_models`, etc. live on the Docker host filesystem. For multi-host
  deployments, consider S3-compatible storage or NFS.
- **In-memory rate limiting only** — the app includes in-memory rate limiting for
  auth and audio endpoints (see Rate Limiting section below).  For multi-worker
  deployments, add an additional layer at your reverse proxy (Caddy, nginx, Traefik).
- **No CI/CD image publish** — images are built locally or in CI but not
  pushed to a container registry. Add registry push steps to CI for production.
- **Celery worker runs on the same host** — the `celery-worker` service shares
  the Docker host with `web`. For GPU-accelerated transcription, a separate
  machine with NVIDIA runtime configuration is recommended (not included in
  this iteration).
- **TEMP_FILE_TTL_HOURS is hardcoded** — temp file cleanup TTL is a code
  constant (24h), not yet configurable via environment variable.

## Rate limiting

The application includes in-memory IP-based rate limiting on public-facing
endpoints to protect against brute-force and abuse.  This is suitable for
single-process deployments.  For multi-worker or high-traffic setups, add
rate limiting at your reverse proxy as well.

### Protected endpoints

| Endpoint | Method | Limit |
|---|---|---|
| `/api/auth/register` | POST | 5 requests / minute |
| `/api/auth/token` | POST | 10 requests / minute |
| `/api/audio-jobs` | POST | 3 requests / minute |
| `/api/audio-import/jobs` | POST | 3 requests / minute |

### Configuration

| Variable | Default | Description |
|---|---|---|
| `RATE_LIMIT_ENABLED` | `1` | Set to `0` to disable rate limiting entirely (tests / trusted internal deployments) |

When a limit is exceeded, the API returns HTTP **429 Too Many Requests** with
the detail `"Too many requests. Please wait and try again."`.

### Limitations of in-memory rate limiting

- Counters are lost on application restart.
- Counters are **per-process** — behind a load balancer with multiple workers,
  each worker has its own counter, so the effective limit is `N × limit`.
- For production with >1 worker, supplement with proxy-level rate limiting
  (e.g. Caddy `rate_limit`, nginx `limit_req_zone`).

### Disabling rate limiting

```sh
# In .env or environment:
RATE_LIMIT_ENABLED=0
```

This is appropriate for:
- Test environments (the test suite sets this automatically)
- Trusted internal deployments behind a VPN
- Development machines
