# Piano Beginner Arranger

Проект для превращения любимой песни в тренировку на пианино в стиле Flowkey / Synthesia:

1. пользователь загружает `MIDI`, `MusicXML` или `MP3/WAV`;
2. система анализирует темп, тональность, аккорды, мелодию, бас и структуру;
3. AI-arranger упрощает материал под уровень новичка;
4. генерируется piano-roll с падающими нотами;
5. ученик тренируется по кускам;
6. MIDI-клавиатура дает оценку точности, ритма и прогресса.

Главный принцип: если есть MIDI или MusicXML, использовать их как основной источник правды. Если есть только MP3, сначала делать автоматическую транскрипцию, затем давать пользователю простой редактор для исправления ошибок.

Подробная архитектура: [docs/architecture.md](docs/architecture.md).
Текущая стадия проекта: [docs/status.md](docs/status.md).

## Текущая реализация

В `apps/web` лежит первый MIDI-first прототип без внешних зависимостей:

- загрузка `.mid` / `.midi`;
- MIDI parser;
- beginner arranger для правой и левой руки;
- piano roll с падающими нотами;
- chunks для тренировки;
- простой Web Audio синтезатор;
- заготовка оценки через Web MIDI API.
- режимы `Demo` и `Practice`;
- count-in и метроном;
- adaptive tempo suggestion после попытки;
- локальный прогресс по chunks в `localStorage`;
- определение примерной тональности и аккордов;
- chord-guided левая рука из гармонии;
- выбор уровня `С нуля` / `Beginner` / `Easy`;
- стили левой руки: root, root + fifth, octaves, off;
- ручной piano-roll редактор: выбрать, сдвинуть, транспонировать, изменить длительность, удалить;
- экспорт beginner-аранжировки в `.mid`;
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

Для прямой загрузки MP3/WAV из web UI запусти сервер с local audio API:

```sh
python3 -m workers.audio_analysis.audio_server --port 4173
```

Тогда кнопка `Audio` сможет отправить файл в `/api/audio-jobs`, получить
`audio-job.json` и сразу загрузить его в тренажер. По умолчанию UI запускает
Real Audio Transcription MVP; `Mock transcription` можно включить отдельно для
детерминированного демо. Если запущен простой `http.server`, UI покажет команду
для ручного запуска worker-а.

Проверить парсер и аранжировщик:

```sh
npm test
```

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
