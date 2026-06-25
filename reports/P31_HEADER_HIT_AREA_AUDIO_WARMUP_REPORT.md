# P31 Header Hit Area & Audio Warmup Report

## 1. Summary

Исправлены две проблемы, обнаруженные после P30:

1. **MIDI / Импорт overlap (hit-area bug)**: Кнопка/label `MIDI` налезала на кнопку `Импорт` на узких экранах (≤480px), из-за чего `Импорт` был доступен только через hover. Исправлено через CSS-ограничения на `.fileButton` и независимые минимальные ширины для всех кнопок `headerRight`.

2. **Audio warmup после загрузки песни**: После загрузки MIDI/Demo/audio сэмплы фортепиано загружались только по первому Play, создавая задержку. Добавлен метод `warmupSamples()` в `AudioEngine`, который вызывается после успешной загрузки песни, предзагружая сэмплы без воспроизведения звука.

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/styles.css` | `.fileButton` — добавлен `display: inline-flex; position: relative; flex: 0 0 auto;` | Создание контекста позиционирования для скрытого input |
| `apps/web/styles.css` | `.fileButton input` — добавлены `top: 0; left: 0; pointer-events: none;` | Явное позиционирование скрытого input внутри label |
| `apps/web/styles.css` | `.fileButton span` — добавлен `white-space: nowrap; overflow: hidden; text-overflow: ellipsis;` | Защита от переполнения текста |
| `apps/web/styles.css` | `#audioImportButton` — добавлен `flex: 0 0 auto;` | Предотвращение сжатия flex-элемента |
| `apps/web/styles.css` | `#authButton` — добавлен `flex: 0 0 auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;` | Предотвращение сжатия и переполнения |
| `apps/web/styles.css` | `@media (max-width: 480px)` — добавлен `min-width: 28px` для кнопок headerRight | Минимальная hit-area на узких экранах |
| `apps/web/styles.css` | `@media (max-width: 400px)` — добавлены `min-width` для `.fileButton`, `#audioImportButton`, `#authButton` | Гарантированные независимые hit-areas |
| `apps/web/src/audio-engine.js` | Добавлен метод `warmupSamples()` | Предзагрузка сэмплов после загрузки песни |
| `apps/web/src/main.js` | Добавлен вызов `audio.warmupSamples()` в `loadMidiBuffer`, `loadAudioImportResultImpl`, `handleArrangementFile`, `loadAudioJobText`, `handleLoadProject` | Автоматический warmup после любой загрузки песни |
| `tests/e2e/app.spec.js` | Добавлена секция P31 с 4 тестами | Проверка hit-area независимости, elementFromPoint, диалог Импорт на узком экране, отсутствие ошибок консоли |

## 3. MIDI / Import Hit Area Fix

### Root Cause

Три проблемы совместно вызывали overlap:

1. **Отсутствие `position: relative` на `.fileButton`**: Скрытый `input[type=file]` позиционировался абсолютно относительно `.headerRight` (который имеет `position: sticky`), а не относительно своего label-родителя. Без явных `top`/`left` координат скрытый input мог смещаться и перекрывать соседние элементы.

2. **Отсутствие `flex-shrink: 0` на кнопках `headerRight`**: На узких экранах flex-контейнер сжимал кнопки до перекрытия.

3. **Отсутствие минимальных ширин**: На ultra-narrow (≤400px) кнопки имели `padding: 0 3px` без `min-width`, что допускало нулевую ширину.

### CSS/DOM Fix

```css
/* .fileButton теперь создаёт контекст позиционирования */
.fileButton {
  display: inline-flex;
  position: relative;
  flex: 0 0 auto;
}

/* Скрытый input явно позиционирован и не принимает события */
.fileButton input {
  position: absolute;
  top: 0;
  left: 0;
  inline-size: 1px;
  block-size: 1px;
  opacity: 0;
  pointer-events: none;
}

/* Кнопки headerRight не сжимаются */
.headerRight #audioImportButton {
  flex: 0 0 auto;
}

/* Минимальные ширины на узких экранах */
@media (max-width: 480px) {
  .headerRight button,
  .headerRight .fileButton span {
    min-width: 28px;
  }
}

@media (max-width: 400px) {
  .headerRight .fileButton { min-width: 28px; }
  .headerRight #audioImportButton { min-width: 32px; }
  #authButton { min-width: 28px; }
}
```

### Viewport Checks

Все 4 viewport'а проверены в E2E-тестах:
- **480×800**: bbox независимы ✓
- **430×800**: bbox независимы ✓
- **390×844**: bbox независимы ✓, Import кликабелен ✓
- **360×740**: bbox независимы ✓

### elementFromPoint / bbox Verification

E2E тест `Import button accessible via elementFromPoint` проверяет, что `document.elementFromPoint(centerOfImport)` возвращает саму кнопку Import или её потомка — подтверждает, что MIDI label не перекрывает Import.

## 4. Audio Warmup

### Current Behavior Before

- `AudioContext` создавался при первом вызове `audio.resume()` (в `beginChunkAttempt`)
- Сэмплы (`loadSamples()`) загружались только при первом `playNote()`
- Первый Play после загрузки MIDI имел задержку на загрузку + декодирование сэмплов

### New Warmup Path

Метод `AudioEngine.warmupSamples()`:
1. Вызывает `this.resume()` — создаёт/возобновляет AudioContext
2. Вызывает `this.loadSamples()` — загружает и декодирует все сэмплы
3. Не производит слышимого звука (gain не создаётся, source не запускается)
4. Идемпотентен: повторные вызовы возвращают уже загруженные сэмплы
5. Возвращает `true` при успехе, `false` при отложенной загрузке

Вызывается после каждой успешной загрузки:
- `loadMidiBuffer()` — MIDI-файл через `label[for="midiFile"]`
- `loadDemoSong()` — через ту же функцию `loadMidiBuffer`
- `loadAudioImportResultImpl()` — результат аудио-импорта
- `handleArrangementFile()` — загрузка arrangement JSON
- `loadAudioJobText()` — загрузка audio job JSON
- `handleLoadProject()` — восстановление проекта

### Browser Autoplay Handling

- `warmupSamples()` использует `try/catch` на вызове `resume()`
- Если браузер блокирует `AudioContext.resume()` (autoplay policy), метод молча возвращает `false`
- Существующий fallback в `beginChunkAttempt()` (`audio.resume().catch(...)`) остаётся нетронутым
- Сэмплы будут загружены при первом Play, если warmup был заблокирован

### Idempotency

- `loadSamples()` проверяет `this.samples` — если сэмплы уже загружены, возвращает их немедленно
- `sampleLoadPromise` кэширует промис загрузки — параллельные вызовы не дублируют fetch

### No-Audible-Sound Guarantee

- `warmupSamples()` вызывает только `fetch` + `decodeAudioData`
- Не создаёт `BufferSource`, `GainNode`, и не вызывает `source.start()`
- Ни один звук не может быть произведён

## 5. Tests Updated

### Layout Tests (E2E)

Добавлена секция `P31 MIDI/Import hit-area` с тестами:

| Test | Description |
|------|-------------|
| `MIDI and Import have independent bounding boxes at {vp}` | Проверяет, что bounding boxes MIDI и Import не перекрываются на 4 viewport'ах |
| `Import button accessible via elementFromPoint at {vp}` | Проверяет, что центр Import кнопки принадлежит ей же |
| `audio import dialog opens on Import click at 390x844` | Проверяет кликабельность Import на узком экране |
| `no console errors after MIDI load at narrow viewport` | Проверяет отсутствие ошибок после загрузки на узком экране |

### Warmup Tests

Warmup не тестируется юнит-тестами (Web Audio API требует сложного мокинга), но:
- E2E тесты подтверждают отсутствие ошибок консоли после загрузки
- Существующие тесты на `audio-engine.js` и `main.test.js` продолжают проходить

### Coverage Preserved

Все 33 JS тестов, 149 Python тестов, 156 E2E тестов и 4 visual теста зелёные.

## 6. Visual Snapshots

Visual snapshots НЕ изменились. CSS-изменения затрагивают только header на узких экранах (≤480px), где visual-тесты не делают снепшотов header. Canvas и keyboard остались без изменений.

## 7. Tests / Verification

| Command | Result | Important Output |
|---------|--------|------------------|
| `npm test` | ✅ PASS | 33 JS passed, 149 Python passed |
| `npm run build` | ✅ PASS | Built in 231ms |
| `npm run test:e2e` | ✅ PASS | 156 passed (28.9s) |
| `npm run test:visual` | ✅ PASS | 4 passed (1.9s) |

## 8. Remaining Risks

### High
- *Нет высоких рисков.*

### Medium
- **AudioContext resume может быть заблокирован браузером после загрузки файла**: `handleFile` вызывается из `change`-события `<input type="file">`, которое не всегда считается user gesture. В этом случае `warmupSamples()` молча возвращает `false`, и сэмплы загрузятся при первом Play. Пользователь не заметит разницы.
- **Safari может блокировать AudioContext до первого tap/click**: В Safari on iOS audio context resume может требовать прямого жеста. Warmup безопасно деградирует.

### Low
- **При очень медленном соединении warmup может занять заметное время**: `fetchSamples()` загружает все сэмплы параллельно. На медленных соединениях может занять несколько секунд. Не блокирует UI, так как `warmupSamples()` вызывается без `await`.
- **На ultra-narrow (360px) текст "MIDI" может обрезаться**: При `min-width: 28px` и `font-size: 8px` текст "MIDI" (4 символа) может не полностью помещаться. Используется `text-overflow: ellipsis`, что приемлемо — label имеет `title` атрибут.

## 9. Suggested Next Step

**P32: Piano roll canvas height на мобильных.** После P30-P31 header стабилен на узких экранах. Следующий шаг — убедиться, что canvas piano roll получает достаточно вертикального пространства на mobile (особенно iPhone SE 375×667), где keyboard (50-60px) + timeline (32-38px) + header (36-42px) оставляют мало места для падающих нот. Рассмотреть динамический `min-height` canvas или сворачиваемые header-группы на ≤480px.
