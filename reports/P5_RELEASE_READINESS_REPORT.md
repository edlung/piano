# P5 Release Readiness Report

**Date:** 2026-06-24
**Project:** Piano Trainer
**Branch:** main

---

## 1. Summary

P5 pre-deploy cleanup completed. The project is ready for a first production deploy.

Key achievements:
- **Ruff linting is clean** — 107 lint warnings resolved (76 auto-fixed, 31 manually fixed). Zero remaining.
- **Dependency lock files are in place** — `requirements.lock.txt` generated (146 packages); `package-lock.json` verified valid.
- **Makefile targets are complete** — added `dev-frontend`, `build-frontend`, `setup-js`; fixed `lint`/`typecheck` to report errors properly.
- **Documentation is consistent** — fixed contradictory rate-limiting statement in DEPLOY.md; added smoke-test section; verified ports/volumes/env-vars across all files.
- **Production smoke script** created at `tools/smoke-prod.sh` — validates compose config, optionally starts stack, runs health checks.
- **All tests pass** — 30 JS tests, 149 Python tests, ruff clean, mypy clean, Vite build OK, Docker build OK, compose config valid.

No architectural changes, no database migrations, no new dependencies, no UI changes. The project is aligned and documented for a first real deploy.

---

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `workers/audio_analysis/audio_pipeline.py` | Added `# noqa: E402` to imports after warning-suppression code; fixed SIM108 ternary | Imports must follow env-var/warning setup that runs before library loads |
| `workers/api/db.py` | `result` → `_` (F841); `loop` → `_` (F841) | Unused variables |
| `workers/api/routes_audio.py` | Added `import contextlib`; replaced 2× `try-except-pass` with `contextlib.suppress`; added `# noqa: B008` for FastAPI Depends/File/Form | SIM105 (contextlib.suppress); B008 (FastAPI standard pattern) |
| `workers/api/routes_audio_import.py` | Added `import contextlib`; replaced `try-except-pass` with `contextlib.suppress`; added `# noqa: B008` | SIM105; B008 |
| `workers/api/routes_auth.py` | Added `# noqa: B008` for `Depends(get_current_user)` | B008 — FastAPI standard pattern |
| `workers/api/routes_projects.py` | Added `# noqa: B008` to 4 Depends() calls; fixed B904 exception chaining (`raise ... from exc`) | B008; B904 |
| `workers/audio_analysis/audio_import.py` | Fixed B904 — `raise AudioImportError(...) from None` | Exception chaining in except handler |
| `workers/audio_analysis/transcription_backends.py` | Added `import contextlib` at module level; replaced `try-except-pass` with `contextlib.suppress`; `other_stem` → `_` (F841) | F821 (undefined name); SIM105; F841 |
| `tests/db_test.py` | Added `# noqa: E402` to import after env-patching | E402 — import must come after `os.environ` patch |
| `Makefile` | Added `dev-frontend`, `build-frontend`, `setup-js` targets; fixed `lint` to not suppress errors; narrowed `typecheck` scope; fixed `db-up` example password | Coverage & correctness |
| `DEPLOY.md` | Fixed contradictory rate-limiting statement; added smoke-test section | Accuracy |
| `requirements.lock.txt` | **Created** (146 lines) | Reproducibility |
| `tools/smoke-prod.sh` | **Created** (executable) | Production smoke validation |
| `reports/P5_RELEASE_READINESS_REPORT.md` | **Created** | This report |

---

## 3. Ruff Cleanup

### Before
- 107 warnings across `workers/` and `tests/`
- 23 files needed formatting
- Categories: I001 (import sorting), F401 (unused imports), F841 (unused locals), E402 (imports not at top), B008 (function calls in defaults), SIM105 (try-except-pass), SIM108 (if-else ternary), B904 (exception chaining), UP017 (datetime.UTC)

### Fixes applied
- **Ruff format**: 23 files reformatted
- **Ruff check --fix**: 76 safe auto-fixes (import sorting, unused imports, datetime.UTC alias)
- **Manual fixes (31)**:
  - E402 (13): `# noqa: E402` on imports that must follow warning-suppression / env-patching code
  - F841 (3): Changed unused variables to `_`
  - SIM105 (4): Replaced `try-except-pass` with `contextlib.suppress()`
  - SIM108 (1): Converted if-else block to ternary
  - B904 (2): Added `from exc` / `from None` to exception re-raises
  - B008 (8): Added `# noqa: B008` for FastAPI `Depends()`/`File()`/`Form()` — these are standard FastAPI dependency injection patterns
  - F821 (1): Added missing `import contextlib` at module level

### After
```
All checks passed!
```

### Remaining warnings
Zero.

### Suppressed warnings (documented)
- **B008** (8 locations in 4 route files): FastAPI dependency injection (`Depends`, `File`, `Form`). Not fixable — this is the framework's intended usage pattern.
- **E402** (13 locations in `audio_pipeline.py` + 1 in `tests/db_test.py`): Imports placed after configuration code that must run first (`os.environ` setup, warning filters, env patching).

---

## 4. Dependency Reproducibility

### requirements.lock.txt
- **Status**: Created (was missing)
- **Contents**: 146 packages with exact versions, generated via `pip freeze`
- **Generation**: `make lock` (runs `pip freeze > requirements.lock.txt`)

### package-lock.json
- **Status**: Present and valid
- **Format**: lockfileVersion 3, 57 packages
- **Regeneration**: `npm install` will update if needed

### Dockerfile dependency source
- Uses `requirements.txt` (not lock file)
- This is acceptable — `requirements.txt` has minimum version pins; lock file is for development reproducibility
- The Makefile `lock` target exists for those who want to freeze exact versions

### Makefile lock/setup status
- `make lock`: Works correctly
- `make setup`: Installs Python deps + test/lint tools. Now also prints a hint to run `make setup-js`
- `make setup-js`: **New** — runs `npm install` for frontend dependencies

---

## 5. Makefile & Scripts

### Targets verified/added

| Target | Status | Notes |
|---|---|---|
| `start` | Existing | Backend via uvicorn |
| `dev-frontend` | **New** | `npm run dev` — Vite dev server |
| `build-frontend` | **New** | `npm run build` — Vite production build |
| `test-js` | Existing | Node test runner |
| `test-py` | Existing | pytest |
| `test` | Existing | Both JS + Python |
| `setup` | Updated | Now also prints `make setup-js` hint |
| `setup-js` | **New** | `npm install` for frontend deps |
| `lint` | Fixed | No longer suppresses errors with `2>/dev/null` |
| `typecheck` | Fixed | Scope narrowed to `workers/api/`; no longer suppresses errors |
| `db-up` / `db-down` | Existing | Docker compose for dev DB |
| `lock` | Existing | `pip freeze > requirements.lock.txt` |
| `celery-worker` | Existing | Local celery worker |
| `clean` | Existing | Pycache + generated cleanup |

### package.json scripts
- `dev`, `build`, `preview` — Vite (existing)
- `start` — backend (existing)
- `test`, `test:e2e`, `test:all` — testing (existing)
- All verified working

---

## 6. Documentation Consistency

### Issues found and fixed

1. **DEPLOY.md: "No built-in rate limiting"** — Changed to "In-memory rate limiting only". The old statement contradicted the rate-limiting section below it (and the actual implementation).

2. **Makefile `db-up` example password** — The echo said `piano:piano` but docker-compose.yml default is `POSTGRES_PASSWORD:-piano_dev`. Fixed to `piano:piano_dev`.

3. **DEPLOY.md: Added smoke-test section** — Documented `tools/smoke-prod.sh` usage near the top of the file.

### Verified consistent (no changes needed)

| Aspect | Status |
|---|---|
| Ports (4173/5173) | Consistent across README, .env.example, docker-compose.yml, docker-compose.prod.yml |
| APP_ENV | `.env.example`: `development`, `.env.prod.example` + `docker-compose.prod.yml`: `production` |
| SECRET_KEY | `.env.example`: optional in dev, `.env.prod.example` + prod compose: mandatory (`${SECRET_KEY:?}`) |
| RATE_LIMIT_ENABLED | Default `1` everywhere |
| CORS_ORIGINS | Dev: `localhost:4173,5173`, Prod: example domain, Never `*` in prod |
| Celery worker | Documented in DEPLOY.md, configured in prod compose |
| Docker commands | DEPLOY.md covers all operations |
| Storage volumes | All 7 volumes documented; consistent between compose and DEPLOY.md |
| Migration behavior | DEPLOY.md explains auto-migration at startup |

---

## 7. Production Smoke Script

### Path
`tools/smoke-prod.sh`

### What it does
1. Accepts env-file parameter (default: `.env.prod`)
2. Validates compose config with `docker compose config`
3. If env file is `.env.prod.example` (detected by filename): skips `up`, prints instructions
4. If real env file: runs `docker compose up -d --build`
5. Polls `/api/health` (up to 30 attempts, 2s apart)
6. Checks celery-worker responsiveness via `celery inspect ping`
7. Shows running containers
8. Prints stop instructions — volumes preserved by default

### How to run
```sh
# Config-only validation (safe, works with placeholder secrets):
./tools/smoke-prod.sh .env.prod.example

# Full smoke test (requires real secrets in .env.prod):
./tools/smoke-prod.sh .env.prod
```

### Limitations
- Uses example env detection by filename (checks for "example" substring)
- Does not run the full test suite inside containers
- Requires Docker daemon running locally
- `.env.prod.example` only validates config, not runtime (placeholder secrets would fail `${SECRET_KEY:?}` check)
- Celery worker check uses `celery inspect ping` which may fail if worker is still starting

---

## 8. Checks Run

| Command | Result | Important Output |
|---|---|---|
| `ruff check workers/ tests/` | ✅ PASS | `All checks passed!` |
| `npm test` | ✅ PASS | 30 JS tests passed, 0 failed |
| `python -m pytest tests/ -v -p no:warnings` | ✅ PASS | 149 Python tests passed, 47 subtests passed |
| `npm run build` | ✅ PASS | Vite build in 236ms; 4 output files |
| `mypy workers/api/ --show-error-codes` | ✅ PASS | `Success: no issues found in 13 source files` |
| `docker build . -t piano-trainer:test` | ✅ PASS | Multi-stage build successful; image tagged |
| `docker compose -f docker-compose.prod.yml --env-file .env.prod.example config` | ✅ PASS | Config valid; 4 services (web, celery-worker, postgres, redis) |
| `./tools/smoke-prod.sh .env.prod.example` | ✅ PASS | Config validation passed; correctly skipped service start |

---

## 9. Remaining Issues

### Blockers
- None identified. All checks pass, all required artifacts are in place.

### High
- **`TEMP_FILE_TTL_HOURS` not wired to env var** — The `.env.example` and `.env.prod.example` list this variable, but the code uses a hardcoded constant (`TEMP_FILE_TTL_HOURS = 24` in `audio_import.py:28`). DEPLOY.md documents this as a known limitation. No user impact since default (24h) is reasonable.

### Medium
- **`requirements.lock.txt` not used by Dockerfile** — Dockerfile uses `requirements.txt` with minimum version pins. Lock file is for developer reproducibility only. Would need CI verification to safely switch Dockerfile to lock file.
- **No CI smoke test** — `tools/smoke-prod.sh` is designed as a local tool. It could be added to CI with a real `.env.prod` file containing test secrets, but that's out of scope for P5.

### Low
- **Docker `celery-worker` service has both `build: .` and `image:`** — This is redundant (both `web` and `celery-worker` build from same Dockerfile). Works correctly but could be simplified by extracting the image tag to a variable.
- **README is in Russian** — Mixed language documentation (README in Russian, DEPLOY.md in English). No functional impact but may confuse contributors.
- **Makefile `typecheck` only scans `workers/api/`** — `workers/audio_analysis/` is not type-checked. Scope was narrowed intentionally for P5 to match the task instructions.

---

## 10. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `contextlib.suppress` behavioral change | Very low | None | `contextlib.suppress(Exception)` is semantically identical to `try-except-pass` |
| Ternary refactor in `audio_pipeline.py` | Very low | None | Logic unchanged — just syntactic sugar |
| Exception chaining changes (`from exc`/`from None`) | Very low | Low (improved tracebacks) | Only affects error reporting, not behavior |
| Makefile `lint`/`typecheck` no longer hiding errors | Low | Low | Errors that were hidden before are now visible. None found — all checks clean |
| `requirements.lock.txt` includes dev-only packages | Low | Low | Lock file is for dev reproducibility; Dockerfile uses `requirements.txt` |

---

## 11. Suggested Next Step

**Configure CI to run the full `tools/smoke-prod.sh` against a real test environment** — Spin up compose stack in CI with generated secrets, run health checks, then clean up. This would catch Docker/configuration regressions before deploy time. The script is ready; just needs CI credentials and a `.env.prod.ci` template.

Alternatively: **First production deploy** — The project passes all checks and is documented. Create a `.env.prod` with real secrets on the target host, run `./tools/smoke-prod.sh .env.prod`, then open the firewall for port 4173 behind a reverse proxy.
