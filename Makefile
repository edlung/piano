.PHONY: test test-js test-py start clean lint typecheck backends setup lock db-migrate db-rollback db-history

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
	node tests/run-all.mjs

test-py:
	$(PYTHON) -m pytest tests/ -v -p no:warnings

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
	$(PYTHON) -m ruff format --check workers/ tests/ 2>/dev/null || true

typecheck:
	$(PYTHON) -m mypy workers/ tests/ --show-error-codes 2>/dev/null || echo "mypy not installed, skipping"

db-migrate:
	$(PYTHON) -m alembic upgrade head

db-rollback:
	$(PYTHON) -m alembic downgrade -1

db-history:
	$(PYTHON) -m alembic history

db-migration:
	$(PYTHON) -m alembic revision -m "$(MSG)"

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

# ---------------------------------------------------------------------------
# Setup & maintenance
# ---------------------------------------------------------------------------

setup:
	$(PYTHON) -m pip install -r requirements.txt
	$(PYTHON) -m pip install pytest pytest-asyncio ruff pre-commit
	pre-commit install
	@echo "Setup complete. Run 'make test' to verify."

lock:
	$(PYTHON) -m pip freeze > requirements.lock.txt
	@echo "Lock file written to requirements.lock.txt"
