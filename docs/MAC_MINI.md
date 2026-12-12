# Piano Trainer на Mac mini

Оба сайта обслуживает один Mac mini с Apple M4. Подключите устройство к своей сети Tailscale с включённым DNS Tailscale. Адреса доступны только участникам этой сети с разрешённым доступом к указанным портам.

| Среда | Адрес | Каталог на Mac mini | Сервер |
| --- | --- | --- | --- |
| Рабочая | [Открыть тренажёр](https://vardaheis-mac-mini.tail12766b.ts.net:9443/) | `~/piano-trainer` | `127.0.0.1:4173` |
| Разработка | [Открыть DEV](https://vardaheis-mac-mini.tail12766b.ts.net:9444/) | `~/piano-trainer-dev` | `127.0.0.1:4174` |

Оба сервера выполняют распознавание локально на Mac mini. У каждого своя база SQLite, очередь, папка загрузок, модели и окружение Python. DEV отмечен фиолетовой меткой. Настройки и недавние занятия браузера привязаны к устройству и адресу. Для переноса своей работы между адресами сохраните проект в файл и откройте его через «Импорт».

Git-репозиторий проекта находится на Mac mini в `~/piano-trainer.git`. На MacBook рабочая копия использует его как `origin` по SSH. Внешний репозиторий GitHub не участвует в сборке и обновлении. Старый адрес на Linux остался для совместимости и пересылает запросы на Mac mini. Оба прямых адреса, Git, сборка, тесты и распознавание работают при выключенном Linux. Автономный прототип сохранён отдельно в `~/piano-motion-prototype`.

## Разработка

Войдите по SSH под пользователем `vardahei`. На настроенном MacBook используйте `ssh vardahei-mac-mini`. Для другой авторизованной машины подойдёт `ssh vardahei@vardaheis-mac-mini.tail12766b.ts.net`.

```bash
cd ~/piano-trainer-dev
export PATH="/opt/homebrew/bin:$PATH"
git status -sb
```

Разрабатывайте в этом каталоге. Изменения в `apps/web/src` автоматически пересобираются в `storage/dev-static`. Обновите вкладку DEV, чтобы увидеть результат. Изменения в `workers` перезапускают только API разработки. DEV не регистрирует офлайн-кэш приложения. Для интерактивной разработки с Vite можно дополнительно запустить `npm run dev` на самом Mac mini. Его локальный порт 5173 обращается к API разработки на 4174.

Чтобы восстановить службы разработки, используйте команды ниже, когда в DEV нет активного импорта. Они рассчитаны на подготовленную отдельную копию с установленными Node, Python 3.12, FFmpeg, зависимостями из `requirements-macos.txt` и весами модели в `storage/models/piano_transcription`. Не копируйте рабочие `.env`, базы или ключи.

```bash
cd ~/piano-trainer-dev
npm ci --no-audit --no-fund
.venv/bin/python -m pip install pytest pytest-asyncio httpx mypy ruff
node_modules/.bin/playwright install --only-shell chromium
.venv/bin/python tools/install-macos-dev.py
tailscale serve --bg --https=9444 http://127.0.0.1:4174
```

Службы `net.piano-trainer.dev-build` и `net.piano-trainer.dev-api` запускаются при входе пользователя в macOS. Журналы лежат в `storage/logs`. База разработки находится в `storage/piano-dev.db`.

## Проверка и выпуск

Соберите релиз в каталоге разработки. Добавьте в индекс только нужные изменения и результаты сборки. Проверка копирует индекс Git во временный каталог, запускает сборку, сверяет файлы и выполняет тесты с отдельной базой и тестовым обработчиком распознавания.

```bash
cd ~/piano-trainer-dev
npm run build
git add -- storage/static
git diff --cached --check
.venv/bin/python tools/check-macos.py
```

После проверки зафиксируйте изменения в Git. Из ветки `main` в каталоге разработки команда `git push origin main` обновляет локальный репозиторий на этом же Mac mini. Она не меняет запущенную рабочую версию. Согласуйте выпуск отдельно. Перед ним проверьте, что нет активных импортов и несохранённых изменений в затронутых файлах. Сохраните текущую ревизию и архив рабочей сборки вне каталога приложения.

```bash
cd ~/piano-trainer
git fetch mini main
git diff --stat HEAD..mini/main
git merge --ff-only mini/main
```

При изменении Python перезапустите рабочую службу, когда нет активных импортов. После выпуска проверьте `/api/health` и воспроизведение по рабочему адресу. При откате интерфейса используйте предыдущую ревизию исходников и сборки вместе. Базы и модели хранятся отдельно от Git.

## Runtime

Python 3.12, FFmpeg and Node from Homebrew; an isolated `.venv`; SQLite in
`storage/piano.db`; one local job worker (`JOB_EXECUTOR=local`). Redis and
Docker are not needed for this deployment. Both models currently use CPU
with four PyTorch threads. Apple GPU / MPS acceleration has not been tested.

The import dialog selects `piano_transcription` or `transkun`. The model is
stored on the prepared job for both file and YouTube imports and passed to
the worker. Explicit selections fail on model errors rather than silently
switching to another model. Neural inference runs in a managed child
process, so cancellation and timeouts can terminate it on Linux and macOS.

To install the runtime and register the app for launch at user login:

```bash
/opt/homebrew/bin/python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-macos.txt
# Preserve the deployment's .env and piano checkpoint in storage/models.
.venv/bin/python tools/install-macos-service.py
tailscale serve --bg --https=9443 http://127.0.0.1:4173
```

Launch agent: `~/Library/LaunchAgents/net.piano-trainer.server.plist`.
Logs: `storage/logs/server.log` and `storage/logs/server-error.log`.
The launch agent contains environment secrets and has mode 0600. Re-run
the installer after changing `.env`. Restart after updating Python code:

```bash
launchctl kickstart -k gui/$(id -u)/net.piano-trainer.server
```

Only restart while no import is running. Static frontend updates are built
with `npm ci && npm run build`; deploy `storage/static` together with the
source. The service listens only on `127.0.0.1:4173`; Tailscale terminates HTTPS.

## Migration and validation (2026-11-16)

The source database was backed up before transfer. Accounts/projects,
uploads, generated assets, model weights and files referenced by durable
jobs were copied; absolute job paths were rewritten for the Mac. Old,
unreferenced intermediate audio caches remain on Linux. The original
Linux API and Vite services are stopped and disabled; the source checkout
and data remain available for recovery.

The original 373-second recording completed on the Mac using Piano
Transcription Inference in 113 seconds including download and produced
1,908 notes. A 12-second fragment passed both complete transcription
pipelines: 7.6 seconds / 43 notes with Piano Transcription Inference and
5.1 seconds / 44 notes with Transkun V2. These are single-run observations,
not quality scores or general performance guarantees. Transkun also passed
the prepare/start/status/result HTTP flow with a real file upload.
