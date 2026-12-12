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

По умолчанию открывается экран практики с падающими нотами. Бирюзовый цвет обозначает левую руку, сиреневый — правую. При первом открытии виден фрагмент учебной обработки «Clair de Lune». Звук включается после действия. При следующем входе Motion открывает последний доступный черновик в этом браузере.

- Нажмите на текущий режим в верхней панели. Выберите **Послушать**, **Разобрать** или **Сыграть с оценкой**. Для знакомства можно разобрать первые два такта.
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

## Где запускать и как переносить занятия

На Mac mini рабочая установка находится в `~/piano-trainer`, DEV в `~/piano-trainer-dev`. Откройте один из адресов Tailscale в начале страницы. Подробная [карта служб и инструкция по выпуску](docs/MAC_MINI.md) описывает запуск, раздельные базы и откат.

Библиотека черновиков, темп, позиция и дневник принадлежат браузеру на конкретном устройстве и адресе. Чтобы перенести свою работу на другой компьютер, сохраните и импортируйте файл проекта. Для передачи ученику используйте «Поделиться пьесой без оценок». Личная копия содержит дневник всех пьес. При её открытии можно отказаться от объединения историй. Через Tailscale можно скачать MIDI и открыть его в Neothesia на своём устройстве.

## Распознавание и хранение

Импорт поддерживает MIDI, файлы проектов, локальные MP3, WAV, FLAC, M4A и ссылки YouTube. Для аудио выберите модель в диалоге. На Mac mini обе модели работают локально. При явном выборе недоступной модели приложение сообщает об ошибке. Для файлов требуется FFmpeg, для ссылок также нужен yt-dlp. Модель распознаёт ноты с возможными ошибками. Аккорды в дорожке Chord Guide служат текстовыми метками.

API сначала резервирует задание, затем клиент явно запускает обработку и получает результат. [Контракт Audio Import](docs/AUDIO_IMPORT_API.md) описывает статусы, отмену и доступ к файлам. Исходники и промежуточные материалы сохраняются за пределами публичной статики. Действующая установка не гарантирует автоматического удаления по истечении суток. [Проверка SQLite и инвентаризация временных файлов](docs/BACKUP_RESTORE.md) подготовлены для DEV.

## Проверки

В DEV после сборки добавьте изменения кода, тестов и `storage/static` в индекс. Команда `.venv/bin/python tools/check-macos.py` проверяет индекс во временном каталоге с отдельной SQLite. См. [список проверок выпуска](docs/RELEASE_CHECKLIST.md).

Для отдельных проверок в изолированной копии используйте следующие команды.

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

## Дополнительные инструменты Python

Для действующей установки на Mac mini используйте [инструкцию macOS](docs/MAC_MINI.md) и `requirements-macos.txt`. Следующие команды предназначены для отдельной среды с общими зависимостями.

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
