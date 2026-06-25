# Piano Trainer — production Docker image
# Build:  docker build -t piano-trainer .
# Run:    docker run -p 4173:4173 --env-file .env piano-trainer

# ---------------------------------------------------------------------------
# Stage 1 — Frontend builder (Node)
# ---------------------------------------------------------------------------
FROM node:22-slim AS frontend-builder

WORKDIR /app

# Install dependencies (layer cache)
COPY package.json package-lock.json vite.config.js ./
RUN npm ci

# Copy frontend source and static assets (piano samples etc.)
COPY apps/web/ ./apps/web/

# Build Vite production bundle → storage/static/
RUN npm run build

# ---------------------------------------------------------------------------
# Stage 2 — Python runtime
# ---------------------------------------------------------------------------
FROM python:3.12-slim

WORKDIR /app

# System dependencies for audio processing
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Python dependencies (layer cache)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Application source
COPY workers/ ./workers/
COPY alembic.ini .
COPY storage/alembic/ ./storage/alembic/

# Frontend production build (from Stage 1)
COPY --from=frontend-builder /app/storage/static/ ./storage/static/

# Create non-root runtime user
RUN groupadd -r appuser && useradd -r -g appuser appuser

# Runtime directories (writable by appuser)
RUN mkdir -p \
    storage/uploads \
    storage/generated \
    storage/projects \
    storage/audio-import \
    storage/models \
    && chown -R appuser:appuser storage \
    && chmod -R a+rX storage/static

EXPOSE 4173

ENV PYTHONUNBUFFERED=1

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:4173/api/health')" || exit 1

USER appuser

CMD ["uvicorn", "workers.api.main:app", "--host", "0.0.0.0", "--port", "4173"]
