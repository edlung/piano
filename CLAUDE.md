# Piano Trainer

## Запуск

Основная разработка ведётся на Mac mini в `~/piano-trainer-dev`. Службы launchd собирают DEV в `storage/dev-static` и обслуживают 127.0.0.1 на порту 4174 с базой `storage/piano-dev.db`. Vite на 5173 проксирует запросы в DEV. Рабочая установка в `~/piano-trainer` использует 4173, `storage/static` и собственную SQLite.

См. [адреса Tailscale и процесс выпуска](docs/MAC_MINI.md), [тестирование интерфейса](docs/UI_REGRESSION_CHECKLIST.md) и [проверку восстановления DEV](docs/BACKUP_RESTORE.md). В DEV проверяйте индекс через `.venv/bin/python tools/check-macos.py`. Рабочую версию обновляйте только после согласования и проверки отсутствия активных импортов.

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
