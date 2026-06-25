# Piano Trainer

## Запуск

Два терминала:

```sh
# Терминал 1: FastAPI бэкенд на порту 4173
npm start

# Терминал 2: Vite dev server на порту 5173
npm run dev
```

- **Фронтенд**: http://localhost:5173/apps/web/
- **Бэкенд**: http://localhost:4173 (API, статика)
- Vite проксирует `/api/*` и `/ws` на 4173 — бэкенд должен быть запущен для Save Project, Open Neothesia, Audio Import.

Если бэкенд не нужен (только MIDI-загрузка / Demo / Practice / экспорт), можно запустить только `npm run dev` и открыть http://localhost:5173/apps/web/.

Если Node.js не установлен, можно открыть статику через `python3 -m http.server 4173` → http://localhost:4173/apps/web/.

Для Audio Import нужны `yt-dlp`, `ffmpeg` и Python venv с `pip install -r requirements.txt`.

## Структура

- `apps/web/` — фронтенд (Vanilla JS + canvas piano roll, Lit компоненты, Vite)
- `workers/` — Python бэкенд (FastAPI, audio analysis, transcription)
- `tests/` — Node.js и Python тесты
- `storage/` — сгенерированные файлы, модели, проекты

## Тесты

```sh
npm test           # unit-тесты
npm run test:e2e   # Playwright E2E
npm run test:all   # всё
```
