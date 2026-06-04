.PHONY: test test-js test-py start clean lint backends

VENV := .venv/bin
PYTHON := $(VENV)/python3
PIP := $(VENV)/pip

# ---------------------------------------------------------------------------
# Development
# ---------------------------------------------------------------------------

start:
	$(PYTHON) -m workers.api.main

# ---------------------------------------------------------------------------
# Testing
# ---------------------------------------------------------------------------

test-js:
	node tests/midi.test.js
	node tests/editor.test.js
	node tests/practice-engine.test.js
	node tests/progress-store.test.js
	node tests/harmonic-analysis.test.js
	node tests/arranger.test.js
	node tests/audio-job.test.js
	node tests/audio-command.test.js
	node tests/review.test.js
	node tests/transpose.test.js
	node tests/arrangement-import.test.js
	node tests/report.test.js
	node tests/tutor.test.js
	node tests/keyboard-input.test.js
	node tests/loop-practice.test.js
	node tests/hand-mode.test.js
	node tests/wait-mode.test.js
	node tests/fingering.test.js
	node tests/demo-song.test.js
	node tests/live-evaluator.test.js
	node tests/latency-calibration.test.js
	node tests/exercise-generator.test.js

test-py:
	$(PYTHON) -m unittest tests.audio_pipeline_test tests.transcription_backends_test

test: test-js test-py
	@echo ""
	@echo "=== All tests passed ==="

# ---------------------------------------------------------------------------
# Audio pipeline
# ---------------------------------------------------------------------------

backends:
	$(PYTHON) -m workers.audio_analysis.audio_pipeline --list-backends

transcribe:
	$(PYTHON) -m workers.audio_analysis.audio_pipeline $(SRC) --out $(OUT) --real-transcription --backend librosa

# ---------------------------------------------------------------------------
# Housekeeping
# ---------------------------------------------------------------------------

clean:
	find . -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true
	rm -rf storage/generated/* storage/uploads/* 2>/dev/null || true

lint:
	$(PYTHON) -m ruff check workers/ tests/ 2>/dev/null || echo "ruff not installed, skipping"

# ---------------------------------------------------------------------------
# Database & Redis
# ---------------------------------------------------------------------------

db-up:
	docker compose up -d
	@echo "PostgreSQL :5432  |  Redis :6379"
	@echo "Use: DATABASE_URL=postgresql://piano:piano@localhost:5432/piano make start"

db-down:
	docker compose down

db-reset:
	docker compose down -v
	docker compose up -d

db-psql:
	docker compose exec postgres psql -U piano -d piano

redis-cli:
	docker compose exec redis redis-cli

# ---------------------------------------------------------------------------
# Celery workers
# ---------------------------------------------------------------------------

celery-worker:
	cd $(CURDIR) && $(PYTHON) -m celery -A workers.celery_app worker --loglevel=info --concurrency=1

celery-flower:
	cd $(CURDIR) && $(PYTHON) -m celery -A workers.celery_app flower --port=5555

celery-all: db-up
	@echo "Starting FastAPI + Celery worker..."
	@echo "Terminal 1: make start"
	@echo "Terminal 2: make celery-worker"
	@echo "Monitor:   make celery-flower  → http://localhost:5555"
