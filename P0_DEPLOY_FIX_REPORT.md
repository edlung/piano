# P0 Deploy Fix Report

## 1. Summary

All four P0 deploy blockers from the audit are now closed:

| Blocker | Status |
|---|---|
| Dockerfile doesn't build frontend / missing artifacts | ✅ Fixed — multi-stage build |
| Insecure SECRET_KEY default | ✅ Fixed — mandatory in production |
| ruff.toml / pyproject.toml conflict | ✅ Fixed — ruff.toml deleted, single config |
| No .dockerignore | ✅ Fixed — comprehensive exclusions |

Docker image builds successfully (~410 MB), all tests pass (29 JS + 121 Python), mypy reports no issues.

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `Dockerfile` | Rewritten as multi-stage build | Stage 1 builds frontend via Vite; Stage 2 runs Python with uvicorn |
| `.dockerignore` | Created | Exclude venv, node_modules, caches, runtime dirs from Docker context |
| `workers/api/auth.py` | SECRET_KEY logic hardened | Production refuses to start without SECRET_KEY; dev uses safe default |
| `.env.example` | Updated | Documented APP_ENV and SECRET_KEY behavior |
| `ruff.toml` | **Deleted** | Resolved config conflict; pyproject.toml is single source of truth |

## 3. Dockerfile

### Multi-stage structure

**Stage 1 — `frontend-builder`** (node:22-slim)
- Copies `package.json`, `package-lock.json`, `vite.config.js`
- Runs `npm ci` (package-lock.json exists)
- Copies `apps/web/` (source + assets including 24MB piano samples)
- Runs `npm run build` → outputs to `storage/static/`

**Stage 2 — Python runtime** (python:3.12-slim)
- Installs `ffmpeg` (required for audio processing)
- Copies `requirements.txt`, runs `pip install --no-cache-dir`
- Copies `workers/`, `alembic.ini`, `storage/alembic/`
- Copies `storage/static/` from Stage 1 (frontend build)
- Creates runtime directories: `storage/uploads`, `storage/generated`, `storage/projects`, `storage/audio-import`, `storage/models`

**CMD:** `uvicorn workers.api.main:app --host 0.0.0.0 --port 4173`

**HEALTHCHECK:** Uses existing `/api/health` endpoint (HTTP GET via Python urllib), interval 30s, timeout 5s, start period 10s, 3 retries.

**Image size:** ~410 MB (mostly ffmpeg + Python + piano samples)

## 4. SECRET_KEY Behavior

| Environment | APP_ENV / ENVIRONMENT | SECRET_KEY | Result |
|---|---|---|---|
| Development | `development` (default) | Not set | Uses `piano-dev-key--not-for-production-use-only` |
| Development | `development` | Set | Uses the provided value |
| Production | `production` | Set | Uses the provided value ✅ |
| Production | `production` | **Not set** | **Raises RuntimeError at import time** 🛑 |
| Test | not set (defaults to `development`) | Not set | Uses dev key (all 121 tests pass) |

**Env vars used:** `APP_ENV` (primary), `ENVIRONMENT` (fallback), `SECRET_KEY`.

**Key behavior:** `APP_ENV` takes precedence over `ENVIRONMENT`. If neither is set, defaults to `"development"`. In production, missing `SECRET_KEY` is a hard crash — the app will not import, ensuring no insecure deployments.

## 5. Ruff Config

**Before:**
- `ruff.toml`: `select = ["E","F","W","I","UP","B"]`, no SIM, no line-length
- `pyproject.toml`: `select = ["E","F","I","W","UP","B","SIM"]`, `line-length = 120`
- ruff.toml took precedence → SIM rules were silently disabled

**After:**
- `ruff.toml` deleted
- `pyproject.toml` is the single configuration source
- `SIM` rules now active (5 new findings identified, not fixed per iteration scope)

**Impact:** 5 new `SIM` findings (SIM105 ×4, SIM108 ×1) — all are code style improvements in `audio_pipeline.py`, `routes_audio.py`, `routes_audio_import.py`, `transcription_backends.py`. Total ruff findings: 65 (40 auto-fixable, 7 unsafe-fixable).

## 6. Checks Run

| Command | Result | Notes |
|---|---|---|
| `npm test` | ✅ 29 passed, 0 failed | All JS unit tests pass |
| `npm run build` | ✅ Success | Vite build outputs to storage/static/ |
| `python -m pytest tests/` | ✅ 121 passed, 47 subtests | All Python tests pass |
| `ruff check workers/ tests/` | ⚠️ 65 findings | 5 new SIM findings from ruff.toml removal |
| `mypy workers/api/` | ✅ No issues | 12 source files |
| `docker build . -t piano-trainer:test` | ✅ Success | Image tagged, health check configured |
| `SECRET_KEY behavior tests` | ✅ All 4 scenarios correct | Dev, custom, production+key, ENVIRONMENT fallback |
| `.dockerignore verification` | ✅ No `__pycache__` in image | Context size: 26MB → clean |

## 7. Remaining Issues

### Blockers
- None remaining from the original P0 list.

### High
- `SECRET_KEY` is still not rotated/cycled — JWT tokens signed with the same key forever (no key rotation mechanism)
- No CI/CD pipeline to build and push Docker images
- `ffmpeg` in the image adds significant weight (~100–150MB); could be moved to a separate audio-worker image

### Medium
- 5 new SIM ruff findings not auto-fixed (user constraint)
- Health check uses `python -c "import urllib.request..."` — Python startup adds ~50ms overhead per health probe; could use `curl` instead but would require installing curl in the image
- No `USER` directive in Dockerfile — container runs as root

### Low
- `storage/alembic/versions/__pycache__` exists in repo (but excluded from Docker via .dockerignore)
- `package-lock.json` present but not validated in CI

## 8. Risks

1. **ruff.toml deletion:** Projects/tools that explicitly reference `ruff.toml` (e.g., `ruff check --config ruff.toml`) will break. Verified: Makefile uses bare `ruff check` which auto-discovers `pyproject.toml` — no breakage.
2. **SECRET_KEY RuntimeError:** If any deployment pipeline imports `workers.api` without setting `SECRET_KEY` and `APP_ENV=production`, it will crash. This is intentional but may surprise operators during first deploy.
3. **ENVIRONMENT vs APP_ENV:** Using both env vars as fallback could cause confusion. Recommendation: standardize on `APP_ENV` for future iterations and eventually remove `ENVIRONMENT` fallback.
4. **Docker HEALTHCHECK:** Uses Python urllib which adds slight overhead. Not a risk, but note that the image doesn't include `curl` or `wget`.

## 9. Suggested Next Step

**Add a CI job that builds and validates the Docker image on every push to main.** This would catch Dockerfile regressions immediately. A minimal GitHub Actions workflow:

```yaml
docker:
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v4
    - run: docker build -t piano-trainer:ci .
    - run: docker run --rm piano-trainer:ci python -m pytest tests/ -x
```

This ensures the Docker build stays green and the app works inside the container.
