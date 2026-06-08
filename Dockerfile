# Piano Trainer — production image
# Build:  docker build -t piano-trainer .
# Run:    docker run -p 4173:4173 --env-file .env piano-trainer

FROM python:3.12-slim

WORKDIR /app

# System dependencies for audio processing
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Application code
COPY workers/ ./workers/
COPY apps/ ./apps/

# Storage directory for uploads / generated files
RUN mkdir -p storage/generated storage/uploads storage/projects

EXPOSE 4173

ENV PYTHONUNBUFFERED=1

CMD ["uvicorn", "workers.api.main:app", "--host", "0.0.0.0", "--port", "4173"]
