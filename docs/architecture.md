# Архитектура проекта: AI Piano Trainer для новичка

## Цель

Сделать приложение, где человек без музыкального образования выбирает любимую песню и получает понятную тренировку на пианино:

- падающие ноты как в Synthesia;
- упрощенная партия под уровень новичка;
- тренировка маленькими фрагментами;
- оценка игры через MIDI-клавиатуру;
- возможность начать с `MIDI`, `MusicXML`, `MP3` или `WAV`.

Важно: аудио-транскрипция из MP3 не идеальна. Даже хорошие модели часто ошибаются в аккордах, быстрых пассажах, полифонии, ударных и плотном миксе. Поэтому архитектура должна считать автоматический результат черновиком, а не финальной партитурой.

## Пользовательский сценарий

1. Пользователь загружает песню.
2. Приложение показывает найденные секции: intro, verse, chorus, bridge.
3. Пользователь выбирает уровень: `absolute beginner`, `beginner`, `easy`.
4. Система генерирует несколько вариантов аранжировки:
   - только правая рука: мелодия;
   - правая рука + простая левая рука;
   - аккорды блоками;
   - бас + мелодия.
5. Пользователь выбирает фрагмент, замедляет темп и играет.
6. Приложение слушает MIDI-клавиатуру и оценивает:
   - правильные ноты;
   - пропущенные ноты;
   - лишние ноты;
   - ранний/поздний вход;
   - стабильность ритма.
7. После нескольких успешных повторов фрагмент считается освоенным.

## Верхнеуровневый пайплайн

```text
Song source: MIDI / MusicXML / MP3 / WAV
        |
        v
Ingestion & normalization
        |
        +--> MIDI/MusicXML parser
        |
        +--> Audio pipeline
              |
              v
          Source separation
          vocals / bass / drums / other / piano
              |
              v
          Melody, bass, chords, tempo, key extraction
        |
        v
Music representation
        |
        v
Music mapping
        |
        v
Beginner piano MIDI
        |
        v
Piano-roll renderer
        |
        v
Practice engine
        |
        v
MIDI performance evaluator
```

## Входные форматы

### MIDI

Лучший вариант для MVP. MIDI уже содержит ноты, длительности, темп и иногда дорожки инструментов.

Что делать:

- распарсить дорожки;
- определить мелодию, бас, аккорды;
- удалить лишние инструменты;
- квантизировать ритм;
- упростить фактуру;
- экспортировать новую piano-партию.

### MusicXML

Хороший вариант, если пользователь нашел ноты. Дает более музыкальную структуру, чем MIDI: такты, размеры, голоса, иногда аппликатуру и названия аккордов.

### MP3 / WAV

Самый желанный для пользователя, но самый сложный технически.

Пайплайн:

```text
MP3/WAV
  |
  v
Demucs / source separation
  |
  +--> vocals -> melody extraction
  +--> bass   -> bass note extraction
  +--> other  -> chord recognition / harmony
  +--> piano  -> transcription when present
  |
  v
symbolic draft: notes, chords, bass, sections
```

## Музыкальное представление

Нужен единый внутренний формат, чтобы MIDI, MusicXML и MP3 после анализа превращались в одну модель.

```ts
type Song = {
  id: string;
  title: string;
  artist?: string;
  durationSec: number;
  tempoMap: TempoEvent[];
  keyMap: KeyEvent[];
  sections: Section[];
  tracks: Track[];
  chords: ChordEvent[];
};

type NoteEvent = {
  id: string;
  pitch: number;        // MIDI note number, e.g. 60 = C4
  startBeat: number;
  durationBeats: number;
  velocity: number;
  confidence?: number;  // important for audio transcription
  source: "midi" | "musicxml" | "audio" | "manual" | "arranger";
};

type ChordEvent = {
  root: string;
  quality: "maj" | "min" | "dim" | "aug" | "sus2" | "sus4" | "7" | "maj7" | "min7" | "unknown";
  startBeat: number;
  durationBeats: number;
  confidence?: number;
};

type Arrangement = {
  songId: string;
  level: "absolute_beginner" | "beginner" | "easy";
  rightHand: NoteEvent[];
  leftHand: NoteEvent[];
  practiceChunks: PracticeChunk[];
};
```

## Сервисы

### 1. Ingestion Service

Отвечает за загрузку, хранение и нормализацию файлов.

Задачи:

- принять файл;
- вычислить hash, чтобы не анализировать одну песню дважды;
- сконвертировать аудио в рабочий формат `wav 44.1kHz`;
- сохранить оригинал и производные файлы;
- создать `SongJob`.

### 2. Audio Analysis Service

Отвечает за MP3/WAV.

Компоненты:

- source separation: Demucs или совместимая модель;
- beat tracking и tempo map;
- key detection;
- chord recognition;
- vocal melody extraction;
- bass transcription;
- optional polyphonic transcription.

Результат должен иметь `confidence`. Ноты с низкой уверенностью показываются пользователю как сомнительные.

### 3. Symbolic Analysis Service

Отвечает за MIDI/MusicXML и уже распознанные ноты.

Задачи:

- квантизация;
- определение тактов и размера;
- определение мелодии;
- определение баса;
- извлечение аккордов;
- удаление слишком коротких случайных нот;
- поиск повторяющихся секций.

### 4. AI Arranger

Самый важный модуль для новичка. Он не просто “переложит песню на пианино”, а сделает учебную версию.

Правила упрощения:

- максимум 1 нота одновременно в правой руке для `absolute_beginner`;
- левая рука играет root notes или root + fifth;
- убрать быстрые украшения;
- ограничить диапазон рук;
- избегать больших скачков;
- сохранять узнаваемую мелодию;
- сохранять гармонические опоры на сильных долях;
- разрешать транспозицию в более удобную тональность;
- ограничивать сложность ритма: четверти, половины, простые восьмые;
- делить песню на короткие chunks по 2-8 тактов.

Оценка сложности:

```text
difficulty =
  hand_independence_score
  + note_density_score
  + rhythmic_complexity_score
  + hand_jump_score
  + polyphony_score
  + tempo_score
```

Music mapping layer должен быть гибридом:

- deterministic rules для надежных музыкальных ограничений;
- LLM/ML model для выбора музыкально приятного варианта;
- validation pass, который не пропускает невозможные партии.

### 5. Piano Roll Renderer

Отвечает за визуализацию падающих нот.

Функции:

- вертикальный piano roll;
- цвет по рукам;
- подсветка текущей ноты;
- loop по фрагменту;
- tempo scaling;
- count-in;
- режим `listen`, где ноты падают только при правильном сыгрывании;
- показ ошибок после попытки.

### 6. Practice Engine

Отвечает за обучение по кускам.

Состояния:

- preview: послушать;
- wait: ждать правильную клавишу;
- play: играть в темпе;
- loop: повторять фрагмент;
- review: показать ошибки.

Логика прогресса:

- фрагмент открывается на 60-70% темпа;
- если точность выше порога, темп повышается;
- если ошибок много, система предлагает упростить левую руку или играть одной рукой;
- следующий фрагмент открывается после нескольких успешных повторов.

### 7. MIDI Input & Evaluation

Использовать Web MIDI API в браузере.

Оценка:

- pitch accuracy: сыграна ли правильная нота;
- timing accuracy: насколько близко к ожидаемому времени;
- duration accuracy: удержана ли нота достаточно долго;
- extra notes: лишние нажатия;
- missed notes: пропуски;
- hand-specific feedback: правая/левая рука.

Сопоставление нот:

```text
expected note window:
  pitch must match
  onset within +/- tolerance
  duration evaluated softly for beginner mode
```

Для новичка не стоит наказывать слишком строго. Сначала важнее правильные клавиши, потом ритм.

## Рекомендуемая техническая архитектура

### Frontend

- `React` или `Next.js`;
- `TypeScript`;
- `Web MIDI API`;
- `Canvas` или `PixiJS` для падающих нот;
- `Tone.js` для локального звука и метронома;
- `Zustand` или `Redux Toolkit` для состояния тренировки.

### Backend API

- `FastAPI` на Python;
- REST для обычных операций;
- WebSocket/SSE для прогресса анализа;
- PostgreSQL для песен, задач, прогресса;
- object storage для файлов: локально в MVP, S3-compatible позже;
- Redis + Celery/RQ для тяжелых фоновых задач.

### ML / Music Worker

Python worker с отдельным окружением:

- `demucs` или совместимая source-separation модель;
- `librosa` для аудио-анализа;
- `pretty_midi` / `mido` для MIDI;
- `music21` для анализа символической музыки;
- `basic-pitch` для monophonic/melodic audio-to-MIDI;
- MT3-подобные модели для multitrack transcription, если нужен более сложный режим.

## Модули репозитория

```text
apps/
  web/                     # React/Next frontend
  api/                     # FastAPI backend

packages/
  music-model/             # общие типы Song, NoteEvent, Arrangement
  piano-roll/              # renderer падающих нот
  practice-engine/         # логика тренировки и оценки MIDI

workers/
  audio_analysis/          # MP3/WAV job contract and future model pipeline
  music-analysis/          # symbolic analysis
  arrangement/             # piano-roll mapping и генерация piano MIDI

storage/
  originals/               # исходные файлы, gitignored
  stems/                   # разделенные дорожки, gitignored
  generated/               # MIDI/MusicXML/JSON, gitignored

docs/
  architecture.md
  mvp.md
  data-model.md
```

## API черновик

```http
POST /songs
Content-Type: multipart/form-data

GET /songs/{song_id}
GET /songs/{song_id}/analysis
POST /songs/{song_id}/arrangements
GET /arrangements/{arrangement_id}
GET /arrangements/{arrangement_id}/piano-roll
POST /practice-sessions
POST /practice-sessions/{session_id}/events
GET /practice-sessions/{session_id}/summary
```

Пример создания аранжировки:

```json
{
  "level": "absolute_beginner",
  "hands": "right_then_both",
  "targetTempoPercent": 70,
  "allowTranspose": true,
  "leftHandStyle": "root_notes",
  "maxSimultaneousRightHandNotes": 1
}
```

## MVP

Лучший MVP не должен начинаться с MP3. Иначе проект утонет в качестве распознавания.

### MVP 1: MIDI-first

Цель: пользователь загружает MIDI и получает playable beginner piano roll.

Сделать:

- загрузка MIDI;
- парсинг нот;
- выбор мелодии и баса;
- простое извлечение аккордов;
- rule-based упрощение;
- piano-roll renderer;
- тренировка по фрагментам;
- MIDI-клавиатура через Web MIDI;
- basic scoring.

Почему так: можно быстро получить полезный продукт и не зависеть от качества audio-to-MIDI.

### MVP 2: MP3 assist

Цель: пользователь загружает MP3, получает черновик, затем правит.

Сделать:

- source separation;
- melody extraction из вокала;
- bass notes из баса;
- chord recognition из harmony stem;
- генерация черновой MIDI;
- ручной редактор: удалить/подвинуть/добавить ноты;
- затем тот же arranger, что в MVP 1.

### MVP 3: AI tutor

Цель: приложение адаптируется к ученику.

Сделать:

- персональная сложность;
- рекомендации: “играй только правую руку”, “замедли до 60%”;
- автоматическое повышение темпа;
- история ошибок;
- генерация упражнений из проблемных мест.

## Ручной редактор обязателен

Для MP3 нельзя обещать магию “загрузил песню -> получил идеальные падающие ноты”.

Минимальный редактор:

- piano roll timeline;
- удаление ноты;
- перемещение старта;
- изменение длительности;
- изменение высоты;
- snap to grid;
- play selected range;
- показать confidence цветом;
- переключение дорожек: melody, bass, chords, final piano.

## Работа с авторскими правами

Приложение не должно становиться библиотекой чужих песен.

Нужные ограничения:

- пользователь загружает свои файлы;
- не распространять исходные MP3;
- не публиковать автоматически MIDI известных песен;
- хранить приватно;
- для публичного каталога нужны лицензии.

## Качество для новичка

Для новичка важнее не “абсолютно точная транскрипция”, а playable arrangement.

Критерии хорошей версии:

- песня узнаваема по мелодии;
- руки не прыгают слишком далеко;
- левая рука не мешает правой;
- ритм можно сыграть медленно;
- есть короткие фрагменты;
- можно играть одной рукой;
- есть приятный звук, метроном и count-in;
- ошибки объясняются простыми словами.

## Источники и опорные технологии

- Demucs: source separation для разделения аудио на stems. Репозиторий проекта: <https://github.com/facebookresearch/demucs>
- Basic Pitch: audio-to-MIDI модель от Spotify для мелодических записей и pitch bend. Репозиторий: <https://github.com/spotify/basic-pitch>
- MT3: multi-task multitrack music transcription. Репозиторий: <https://github.com/magenta/mt3>
- music21: Python toolkit для анализа символической музыки. Документация: <https://www.music21.org/music21docs/>
- Web MIDI API: браузерный доступ к MIDI-клавиатуре. Спецификация: <https://www.w3.org/TR/webmidi/>

## Главные риски

- MP3 transcription quality: особенно для плотных миксов.
- Latency в браузере при оценке MIDI.
- Разные MIDI-клавиатуры и драйверы.
- Слишком сложные аранжировки, даже после упрощения.
- Авторские права.
- GPU/CPU стоимость Demucs и transcription моделей.

## Следующий практический шаг

Начать с MIDI-first прототипа:

1. `apps/web`: загрузка MIDI и piano-roll.
2. `workers/music-analysis`: MIDI parser + quantizer.
3. `workers/arrangement`: piano-roll mapper.
4. `packages/practice-engine`: Web MIDI scoring.

После этого добавить MP3 pipeline как отдельный worker, который производит такой же `Song` JSON, как MIDI pipeline.
