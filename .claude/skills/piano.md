# Piano Launch Skill

Запуск Piano Trainer — оба сервера (фронтенд + бэкенд).

## Что делать

### 1. Проверить, что уже запущено

```sh
lsof -i :4173 -i :5173 2>/dev/null | grep LISTEN || echo "Nothing listening"
```

### 2. Запустить бэкенд на порту 4173 (если не запущен)

```sh
cd /Users/oleksandr/Documents/Piano && npm start
```

Запускать в фоне (`run_in_background: true`). Ждать появления `Uvicorn running` в выводе.

### 3. Запустить Vite dev server на порту 5173 (если не запущен)

```sh
cd /Users/oleksandr/Documents/Piano && npm run dev
```

Запускать в фоне. Ждать появления `Local:` и URL в выводе.

### 4. Сообщить пользователю ссылки

```
Фронтенд: http://localhost:5173/apps/web/
Бэкенд API: http://localhost:4173
```

## Важно

- **Vite на 5173 сам проксирует `/api/*` на бэкенд (4173)** — пользователь открывает только 5173.
- Если бэкенд (4173) не нужен (только MIDI-загрузка, Demo, Practice, экспорт), можно запустить только Vite.
- **Не запускай простой HTTP-сервер** (`python3 -m http.server`) — он раздаёт статику без HMR и без API. Для разработки всегда используй `npm run dev`.
- Если порт 5173 занят, Vite автоматически возьмёт следующий свободный (5174, 5175...).
