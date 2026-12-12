# Piano Trainer

[Тренажёр на Mac mini](https://vardaheis-mac-mini.tail12766b.ts.net:9443/) · [Среда разработки](https://vardaheis-mac-mini.tail12766b.ts.net:9444/) · [Инструкция по работе через Tailscale](docs/MAC_MINI.md)

Проект для превращения любимой песни в тренировку на пианино в стиле Flowkey / Synthesia:

1. пользователь открывает `MIDI`, сохранённый проект или пример, либо даёт ссылку YouTube / аудиофайл (`MP3/WAV/…`);
2. система анализирует темп, тональность, аккорды, мелодию, бас и структуру;
3. ноты раскладываются в piano roll без устаревшего beginner-arranger;
4. генерируется piano-roll с падающими нотами;
5. ученик тренируется по кускам;
6. MIDI-клавиатура дает оценку точности, ритма и прогресса.

Главный принцип: если есть MIDI, использовать его как основной источник правды. Если есть только запись, сначала делать автоматическую транскрипцию, затем давать пользователю простой редактор для исправления ошибок.

MusicXML пока не поддерживается.

Подробная архитектура: [docs/architecture.md](docs/architecture.md).
Текущая стадия проекта: [docs/status.md](docs/status.md).

## Как начать занятие

По умолчанию открывается экран практики с падающими нотами. Бирюзовый цвет обозначает левую руку, сиреневый — правую. На старте показан фрагмент учебной обработки «Clair de Lune». Он открывается без звука и не меняет список недавних занятий.

- Откройте **Библиотеку** или нажмите на название пьесы, чтобы выбрать пример или продолжить занятие.
- В меню **Импорт** можно открыть MIDI, сохранённый проект, аудиофайл или форму для ссылки YouTube.
- Кнопки рук включают и выключают партии. В **Разборе** ноты ждут, пока вы сыграете весь аккорд. Можно нажимать клавиши на экране.
- Выберите скорость и повтор двух, четырёх или восьми тактов. Чтобы исправить ноту, нажмите на неё над клавиатурой.
- В **Настройках** можно уменьшить движение, скрыть фон и искры, открыть редактор, экспорт и классический интерфейс. Для обратного перехода откройте боковую панель классического вида и нажмите **Вернуться в новый интерфейс**. Позиция, темп и выбранные партии сохраняются при переключении.

## Текущая реализация

Веб-приложение находится в `apps/web`. Оба вида используют общий документ, звуковой движок и историю прогресса. Новый интерфейс собран в [apps/web/src/motion](apps/web/src/motion). Инструкции по обновлению сервера находятся в [docs/MAC_MINI.md](docs/MAC_MINI.md).

- загрузка `.mid` / `.midi`;
- MIDI parser;
- faithful MIDI/audio mapping для правой и левой руки;
- piano roll с падающими нотами;
- chunks для тренировки;
- фортепианные сэмплы с запасным синтезатором Web Audio;
- заготовка оценки через Web MIDI API.
- режимы «Просмотр», «Практика» и «Ожидание»;
- count-in и метроном;
- adaptive tempo suggestion после попытки;
- локальный прогресс по chunks в `localStorage`;
- определение примерной тональности и аккордов;
- chord-guided левая рука из гармонии;
- выбор уровня `С нуля` / `Beginner` / `Easy`;
- стили левой руки: root, root + fifth, octaves, off;
- ручной piano-roll редактор: выбрать, сдвинуть, транспонировать, изменить длительность, удалить;
- экспорт beginner-аранжировки в `.mid`;
- интеграция с Neothesia: `Open Neothesia` сохраняет MIDI и открывает его в установленном visualizer;
- экспорт внутренней модели в `.json`.
- импорт ранее экспортированного arrangement JSON.
- экспорт practice report JSON для анализа прогресса.
- rule-based tutor focus: следующий chunk для тренировки.
- виртуальная клавиатура: экранные клавиши и компьютерные A/W/S/E...
- loop practice для повторения chunk несколько раз подряд.
- режимы рук: обе руки, только правая, только левая.
- wait mode: переход к следующей ноте только после правильного нажатия.
- простая подсказка аппликатуры на нотах.
- встроенная demo song для проверки без внешнего MIDI.
- Python worker scaffold для будущего MP3/WAV анализа.
- импорт audio-analysis job JSON в web UI.
- mock audio flow для проверки MP3-пайплайна без ML-моделей.
- Real Audio Transcription MVP для reviewable draft из WAV/MP3.
- Audio Import flow: YouTube URL или MP3/WAV/FLAC/M4A upload → generated MIDI track.
- confidence review для сомнительных нот и аккордов из audio pipeline.
- ручная проверка audio-результата: accept note, accept chord, mute chord, edit chord.
- сохранение review-сводки в practice report и arrangement JSON.
- auto/manual transpose в beginner-friendly тональности.

Открыть приложение:

```text
http://localhost:4173/apps/web/
```

Если сервер еще не запущен:

```sh
python3 -m http.server 4173
```

Если приложение запущено через FastAPI (`npm start` или
`.venv/bin/python3 -m workers.api.main`), frontend доступен в корне:

```text
http://localhost:4173/
```

Для полного web UI с backend API запусти FastAPI сервер:

```sh
npm start
```

или напрямую:

```sh
.venv/bin/python3 -m workers.api.main
```

Кнопка `Open Neothesia` работает только через FastAPI backend. Она отправляет
сгенерированный MIDI в `POST /api/visualizers/neothesia/open`, backend сохраняет
файл в `storage/visualizer/` и открывает `/Applications/Neothesia.app`.
Если Neothesia лежит в другом месте, задай путь:

```sh
NEOTHESIA_APP_PATH="/Applications/Neothesia.app" npm start
```

Тогда кнопка `Audio` открывает import modal: можно вставить YouTube URL или
загрузить MP3/WAV/FLAC/M4A. Frontend подготавливает job через
`POST /api/audio-import/jobs` (истекающий резерв без исполнения), сохраняет
handle и явно запускает его `POST /api/audio-import/jobs/{jobId}/start`
(подробно: `docs/AUDIO_IMPORT_API.md`), опрашивает статус
`GET /api/audio-import/jobs/{jobId}`, затем забирает результат
`GET /api/audio-import/jobs/{jobId}/result` и добавляет generated MIDI track на
timeline. Backend хранит исходное audio только во временной job-директории
`storage/audio-import/<jobId>/` вне public web root; API не отдает исходный
YouTube/audio файл, только generated MIDI и timeline JSON. Временные исходники
рассчитаны на cleanup по политике `TEMP_FILE_TTL_HOURS = 24`.

Для YouTube flow нужны `yt-dlp` и `ffmpeg` в PATH. Для file upload `ffmpeg`
нужен для MP3/FLAC/M4A и WAV resampling. Audio Import по умолчанию оптимизирован
под piano-only источники: сначала используется специализированный
`piano_transcription_inference` backend по полному диапазону A0-C8, затем руки
делятся после transcription. Checkpoint модели хранится в
`storage/models/piano_transcription/`; путь можно переопределить через
`PIANO_TRANSCRIPTION_CHECKPOINT_PATH`. Если piano backend недоступен, pipeline
откатывается к Basic Pitch, затем к `librosa` / autocorrelation backend из
`song_transcriber.py` / `transcription_backends.py`. Demucs оставлен как
опциональный слой для будущего режима full-song/vocal separation, но не включен
по умолчанию для чистого пианино.

Legacy local audio job API также доступен:

```sh
python3 -m workers.audio_analysis.audio_server --port 4173
```

Тогда старый worker-flow сможет отправить файл в `/api/audio-jobs`, получить
`audio-job.json` и сразу загрузить его в тренажер. По умолчанию UI запускает
Real Audio Transcription MVP; `Mock transcription` можно включить отдельно для
детерминированного демо. Если запущен простой `http.server`, UI покажет команду
для ручного запуска worker-а.

Проверить парсер и аранжировщик:

```sh
npm test
```

## Проверки

Все проверки блокирующие: `|| true` в CI больше нет (D8).

```sh
npm test            # JS-тесты (node tests/run-all.mjs) + pytest
npm run typecheck   # tsc с checkJs по apps/web/src — реальная проверка типов
npm run lint        # ruff check + ruff format --check по workers/ и tests/
npm run test:e2e    # Playwright против production-сборки под FastAPI
```

Что именно проверяет E2E: `npx vite build` собирает фронтенд, Playwright
поднимает FastAPI на свободном порту с временной БД (`DATABASE_URL=sqlite:///…`),
без Celery и с подставным backend транскрипции
(`AUDIO_TRANSCRIPTION_BACKEND=fake_heavy`), после чего гоняет сценарии по тому
же коду, что уходит в production. `tests/e2e/offline.spec.js` отдельно
проверяет offline: service worker прекеширует ровно то, что перечислил билд,
приложение открывается без сети, а `/api/*` из кеша не отдается.

Обновление service worker контролируемое: новый worker ставится и ждет, в
интерфейсе появляется «Доступна новая версия» — переключение происходит только
по нажатию.

## Python setup

Создать venv и установить зависимости:

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Показать доступные transcription backends:

```sh
python3 -m workers.audio_analysis.audio_pipeline --list-backends
```

Создать audio-analysis job с выбранным backend:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 --out storage/generated/song.audio-job.json --real-transcription --backend librosa
```

Полученный `*.audio-job.json` можно загрузить кнопкой `Audio Job` в web UI.
Job содержит `environment`, `artifacts` и план Demucs-команды. Пока реальные
модели не подключены, melody/bass/chords стадии будут показывать
`needs_models`.

Создать real transcription draft:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 \
  --out storage/generated/song.real.audio-job.json \
  --work-dir storage/generated/song.audio-work \
  --real-transcription
```

Этот MVP нормализует аудио через `ffmpeg`, оценивает tempo, извлекает простые
melody/bass note events и грубые chords. Результат нужно проверять через Review:
это draft для новичкового аранжировщика, а не финальная расшифровка песни.

Если Demucs установлен:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 \
  --out storage/generated/song.audio-job.json \
  --work-dir storage/generated/song.audio-work \
  --run-demucs
```

Для сквозной проверки интерфейса без Demucs и ML-моделей можно создать mock transcription job:

```sh
python3 -m workers.audio_analysis.audio_pipeline song.mp3 --out storage/generated/song.mock.audio-job.json --mock-transcription
```

Такой job уже содержит тестовую melody, bass и chords, поэтому после загрузки через `Audio Job` тренажер должен построить beginner falling notes.
