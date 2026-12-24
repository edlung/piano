# Piano Trainer на Mac mini

Оба сайта обслуживает один Mac mini с Apple M4. Подключите устройство к своей сети Tailscale с включённым DNS Tailscale. Адреса доступны только участникам этой сети с разрешённым доступом к указанным портам.

| Среда | Адрес | Каталог на Mac mini | Сервер |
| --- | --- | --- | --- |
| Рабочая | [Открыть тренажёр](https://vardaheis-mac-mini.tail12766b.ts.net:9443/) | `~/piano-trainer` | `127.0.0.1:4173` |
| Разработка | [Открыть DEV](https://vardaheis-mac-mini.tail12766b.ts.net:9444/) | `~/piano-trainer-dev` | `127.0.0.1:4174` |

Оба сервера выполняют распознавание локально на Mac mini. У каждого своя база SQLite, очередь, папка загрузок, модели и окружение Python. DEV отмечен фиолетовой меткой. Настройки и недавние занятия браузера привязаны к устройству и адресу. Для переноса своей работы между адресами сохраните проект в файл и откройте его через «Импорт».

Основной репозиторий проекта — [edlung/piano](https://github.com/edlung/piano). В DEV и на MacBook адрес GitHub называется `origin`, локальное хранилище `~/piano-trainer.git` на Mac mini доступно как `mini`. Разработка и проверки выполняются в `~/piano-trainer-dev`. Обе среды работают при выключенном Linux. [Автономный прототип](../prototypes/motion/README.md) хранится вместе с проектом.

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

Соберите релиз в каталоге разработки. Добавьте в индекс только нужные изменения и результаты сборки. Проверка копирует индекс Git во временный каталог, запускает сборку, сверяет файлы и выполняет тесты с отдельной базой и тестовым обработчиком распознавания. Отдельный шаг `tools.check_piano_quality` использует локальные веса Piano Transcription и Transkun на CPU. Он создаёт короткую контрольную запись из комплектных сэмплов, измеряет точность и сверяет экспорт MIDI. При отсутствии весов или ухудшении результата проверка завершается с ошибкой.

```bash
cd ~/piano-trainer-dev
npm run build
git add -- storage/static
git diff --cached --check
npm run lint
.venv/bin/python -m mypy workers/api/ --show-error-codes
.venv/bin/python tools/check-macos.py
```

После проверки зафиксируйте изменения в DEV и отправьте их в GitHub командой `git push origin main`. Сверьте результат с `git rev-parse HEAD`. Рабочая версия при этом не изменится.

Согласуйте выпуск отдельно. Перед ним проверьте, что нет активных импортов и несохранённых изменений в затронутых файлах. Сохраните текущую ревизию и архив рабочей сборки вне каталога приложения. Передайте проверенную ревизию в локальный репозиторий для обновления рабочей копии.

```bash
cd ~/piano-trainer-dev
git fetch origin main
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" || exit 1
git push mini main
cd ~/piano-trainer
git fetch mini main
git diff --stat HEAD..mini/main
git merge --ff-only mini/main
```

Рабочая служба не запускается с ключом, который напечатан в репозитории. Перед перезапуском проверьте её ключ. Команда его не показывает.

```bash
cd ~/piano-trainer
SECRET_KEY="$(plutil -extract EnvironmentVariables.SECRET_KEY raw ~/Library/LaunchAgents/net.piano-trainer.server.plist)" APP_ENV=production .venv/bin/python -c 'import workers.api.auth; print("Ключ подходит")'
```

Если вместо «Ключ подходит» показана ошибка `SECRET_KEY`, создайте ключ командой `openssl rand -hex 32`, запишите его в `.env` и выполните `.venv/bin/python tools/install-macos-service.py`. После смены ключа всем потребуется войти заново.

При изменении Python перезапустите рабочую службу, когда нет активных импортов. После выпуска проверьте `/api/health` и воспроизведение по рабочему адресу. При откате интерфейса используйте предыдущую ревизию исходников и сборки вместе. Базы и модели хранятся отдельно от Git.

## Работа после обновления

Откройте страницу в Tailscale. Если в уже открытой вкладке появится предложение обновить приложение, завершите занятие, сохраните правки и выберите «Обновить». В новой сборке доступна работа офлайн с оболочкой тренажёра и локальными документами. Для распознавания и загрузки дополнительных сэмплов требуется сеть. Сбой загрузки новой оболочки оставляет активной предыдущую.

Motion сохраняет черновик с правками в IndexedDB, а закладку с позицией, темпом и руками в localStorage. Браузеры на разных устройствах и портах хранят занятия независимо. Для передачи пьесы без оценок откройте «Мои файлы и экспорт». В личную копию дополнительно включается дневник всех пьес. Для Neothesia и других программ скачайте там же MIDI.

### Личная библиотека и офлайн

В «Библиотеке» выберите «Мои пьесы · Mac mini и офлайн». Для локальной работы вход не нужен. Рабочий адрес и DEV используют разные профили и данные.

1. Создайте профиль или войдите. С версии 2.8 каждая новая пьеса добавляется в библиотеку сама. Открытую до входа добавьте кнопкой «Добавить текущую пьесу», остальные прежние — «Перенести в библиотеку».
2. На другом устройстве откройте тот же адрес через Tailscale и войдите с тем же именем. Нажмите название пьесы в списке Mac mini. Загрузятся ноты, правки, позиция, руки, режим, темп и последние 24 записи дневника этой пьесы.
3. При открытой вкладке изменения сохраняются после паузы, попытки или правки. Перед переходом на другое устройство используйте «Синхронизировать сейчас». После перезагрузки связь с пьесой восстанавливается вместе с черновиком. Если пропала сеть, правки остаются в IndexedDB. Возврат сети или повторное открытие тренажёра с тем же профилем запускает отправку. Рабочая версия также передаёт очередь фоновому обработчику, когда вкладка скрывается. При закрытом браузере доставка зависит от поддержки фоновых задач и срока жизни сеанса. При несовместимых версиях выберите «Сохранить отдельную копию» или вернитесь к серверной версии. Для работы без отправки изменений нажмите «Отключить автозапись».
4. На рабочем сайте заранее откройте тренажёр онлайн и выберите «Закрепить текущую офлайн». Копия хранится в этом браузере и обновляется повторным закреплением. При нехватке сэмплов доступен синтезированный звук. Выход из профиля сохраняет локальные черновики, дневник и закреплённые копии. На общем устройстве используйте отдельный профиль браузера.

С версии 1.1 «Мой день», недельный график и отчёт за 30 дней используют также дневник аккаунта. Он хранит события за 32 дня с запасом на границу суток. Время и результаты передаются и для несохранённых упражнений. Названия файлов, ноты и записи в дневник аккаунта не входят. Для открытия самой пьесы на другом устройстве добавьте её в библиотеку. Перенос гостевой истории при подключении к библиотеке требует явного выбора.

Перед сменой устройства проверьте очередь и время подтверждения в «Моём дне». Без сети можно играть дальше. Откройте приложение с тем же профилем при появлении сети. Позиция занятия обновляется при старте блока, паузе и подведении итогов. При параллельной работе продолжится последняя изменённая позиция. Подтверждённые попытки обоих устройств сохраняются.

С версии 1.4 подготовленная очередь «Репертуара» хранится отдельно от идущего занятия. В гостевом режиме она остаётся в браузере. В профиле дождитесь надписи «Выбор сохранён в профиле». Если два устройства изменили порядок без связи, в «Репертуаре» выберите один из двух вариантов. Для доступа к нотам на другом устройстве добавьте пьесы в «Мои пьесы».

При запуске сервер создаёт таблицу `piano_queues` в SQLite или PostgreSQL. Версия 1.3 игнорирует эту таблицу. При возврате на 1.3 оставьте её в базе для повторного обновления.

### Распознавание и наблюдение за сервером

Перед отправкой аудио приложение запрашивает оценку места с учётом длины отрывка, размера исходника, разделения дорожек и параллельных задач. Предварительная оценка не резервирует место. При нехватке выберите предложенный отрывок, меньший исходник или готовый MIDI. Запас для проверенной копии сохраняется.

«Сравнить обе» запускает Piano Transcription, затем Transkun в рамках одного задания. Сверяйте подсвеченные ноты на слух. Фильтр применяется к отмеченным нотам текущей страницы, его можно отменить. Режим «Объединить модели» сразу формирует общий MIDI. На вкладке «Сервер» выберите «Обновить показатели» для проверки очереди, времени обработки, памяти и нагрева. В поле датчика указывается источник показаний. PMU измеряет температуру контроллера питания. Подробности в [отчёте о тренировках и распознавании](../reports/MENTOR_2026-12-12.md). Измерения CPU и MPS приведены в [отчёте](../reports/STUDIO_2026-12-12.md).

## Проверка сервера

```sh
for port in 4173 4174
do
  for endpoint in live health ready performance
  do
    curl -fsS "http://127.0.0.1:$port/api/$endpoint"
    echo
  done
done
```

- `/api/performance` возвращает нагрузку за минуту, число логических ядер, последнее и среднее время обработки до 20 завершённых импортов без названий или идентификаторов.
- `/api/live` отвечает без запросов к очередям и базе.
- `/api/health` читает таблицу из базы и сообщает выбранный исполнитель. Если база не отвечает, возвращается HTTP 503, причина записана в журнал сервера. При локальном запуске поле Celery имеет значение `disabled`.
- `/api/ready` проверяет хранилище, очередь и состояние исполнителя. При неготовности возвращается HTTP 503. Возраст старейшего ожидающего задания указан в секундах.
- Оба процесса одного владельца используют блокировку в `~/.piano-capacity`. На Mac mini одновременно выполняется одна тяжёлая обработка. Рабочие задания получают следующий свободный слот раньше ожидающих заданий DEV. Текущая обработка не прерывается. При нехватке места новые загрузки отклоняются. Значение `PIANO_DISK_RESERVE_MB` по умолчанию равно 2048. Обе службы на Mac mini дополнительно учитывают минимум следующей рабочей копии, размер загрузки, временный звук и будущие результаты. Параллельные загрузки учитывают резерв друг друга. В разделе «Сервер» видны расчётный минимум, свободный остаток и результат последней проверки. Перед очисткой прочитайте [инструкцию по восстановлению](BACKUP_RESTORE.md).
- В рабочей службе `RATE_LIMIT_ENABLED=1`. Подготовка заданий ограничена тремя запросами за минуту на IP и маршрут. Настройки доступа Tailscale управляются отдельно. Перед плановым перезапуском проверьте, что нет заданий в состояниях receiving, prepared, queued и processing. После входа в macOS проверьте обе службы.
- С версии 1.0 на рабочем Mac mini действует отдельная служба [проверяемых локальных снимков](BACKUP_RESTORE.md). В DEV проверка ручная. Порог для нового снимка учитывает объём временного восстановления и оставляет 5 ГиБ. В разделе «Устройство» видны запас диска и время последней копии.
- [Профиль, курс и отчёт за 30 дней](../reports/V1_2026-12-13.md) доступны через «Мой день». Владелец входит в один и тот же профиль на своих устройствах.

Для отката верните файлы кода и сборки из сохранённой ревизии только по списку файлов выпуска. При изменении параметров launchd верните защищённую копию plist и переподключите службу через `launchctl bootout` и `launchctl bootstrap`. При неизменённых параметрах достаточно перезапуска. Проверьте все три адреса API, версию в `precache-manifest.json` и воспроизведение через Tailscale. Выпускайте исправление истории ветки отдельным обратным коммитом, сохраняя локальные изменения.

## Runtime

Python 3.12, FFmpeg and Node from Homebrew; an isolated `.venv`; SQLite in
`storage/piano.db`; one local job worker (`JOB_EXECUTOR=local`). Redis and
Docker are not needed for this deployment. Both models currently use CPU
with four PyTorch threads. Both models were tested with `AUDIO_MODEL_DEVICE=mps` on the Mac mini. The default remains CPU based on the short primary-model trials.

The import dialog selects `piano_transcription`, `transkun` or `compare`. The model is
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
