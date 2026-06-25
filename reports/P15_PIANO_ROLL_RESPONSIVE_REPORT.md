# P15 Piano Roll & Responsive Report

## 1. Summary

Улучшена читаемость piano roll и адаптивность интерфейса без изменения бизнес-логики:

- Добавлены два новых responsive breakpoint'а: `<=640px` (mobile/tablet) и `<=480px` (very narrow)
- Устранены коллизии overlay-элементов (mini stats, session summary, next recommended chunk) на узких экранах
- Улучшена читаемость лейблов нот на piano roll — увеличен минимальный шрифт, добавлены пороги видимости
- Добавлены октавные метки (C1, C2...) и номера тактов на левом краю canvas
- Оверлеи автоматически сдвигаются при появлении session summary banner через CSS-класс на stage
- Все 32 JS + 149 Python тестов проходят, сборка успешна

## 2. Files Changed

| file | change | reason |
|------|--------|--------|
| `apps/web/styles.css` | Добавлены `@media (max-width: 640px)` и `@media (max-width: 480px)`; расширен breakpoint `960px` правилами для overlay stacking | Responsive layout без коллизий на всех размерах экрана |
| `apps/web/src/main.js` | `drawNoteLabel`: min font 9→10px, пороги скрытия 8×20→14×24; `drawGrid`: октавные метки C и номера тактов; `showSessionSummary`/`dismissSessionSummary`: toggle `stage--summary-visible` | Читаемость piano roll и управление позиционированием overlay |

## 3. Responsive Audit

### Breakpoints Found
- `@media (max-width: 960px)` — tablet/narrow desktop (существовал до P15)
- Нет breakpoints на 640px и 480px — добавлены в P15

### Stage/Sidebar Behaviour (960px)
- Shell становится `grid-template-columns: 1fr` (одноколоночный)
- Workspace теряет border-right
- Panel становится снизу: `height: min(44vh, 440px)`
- Topbar переносится по вертикали, toolbar-группы переносятся
- Sidebar collapsed → panel height: 0

### Stage/Sidebar Behaviour (640px)
- Panel: `height: min(38vh, 360px)`
- Toolbar становится компактнее, label font-size уменьшается
- Mini stats теряет поля "Лишние" и "Пропущено" (остаются "Режим", "Точность", "Правильно", "Прогресс")

### Stage/Sidebar Behaviour (480px)
- Panel: `height: min(32vh, 300px)`
- Toolbar-группы накладываются вертикально
- Mini stats: только режим, точность, hits
- Keyboard: 50px высота, чёрные клавиши 30px

### Canvas Sizing
- Определяется через `getBoundingClientRect() × devicePixelRatio`
- CSS: `flex: 1 1 auto; inline-size: 100%; block-size: auto; min-height: 0;`
- `VISIBLE_BEATS = 16`, `LOW_NOTE = 21`, `HIGH_NOTE = 108` — константы, не адаптируются
- `PLAYHEAD_BOTTOM_OFFSET = 80` — константа

### Overlay Collision Risks (до P15)
- `.practiceMiniStats` (top-right, z:5) + `.nextRecommendedChunk` (bottom-right, z:6) — на узких экранах оба в правой колонке, но на разных вертикальных позициях → риск пересечения минимален
- `.sessionSummaryBanner` (bottom-center, z:20) — при ширине <500px текст мог вылезать за границы экрана
- `.nextRecommendedChunk` и `.sessionSummaryBanner` — оба около bottom, при одновременном показе пересекаются

## 4. Responsive Changes

### Tablet / Narrow Desktop (960px, existing — enhanced)
- `sessionSummaryBanner`: full-width bottom strip (`left: 4px; right: 4px; transform: none`)
- `nextRecommendedChunk`: сдвигается выше session summary при его видимости (через `.stage--summary-visible`)
- `practiceMiniStats`: разрешён перенос строк (`flex-wrap: wrap`)

### <=640px (new)
- Topbar: уменьшены padding и font-size
- Toolbar: компактные gap/padding, shrunk range inputs
- Dialogs: max-width с учётом 24px отступов
- Panel: `38vh / 360px` высота
- Practice mini stats: скрыты `#miniExtras`, `#miniMisses`
- Keyboard: 60px высота, чёрные 36px, лейблы 8px
- Timeline bar: компактные отступы

### <=480px (new)
- Toolbar-группы: вертикальный stacking через `width: 100%` + разделители
- Topbar: минимальные отступы, усечение длинных названий
- Practice mini stats: только `#miniMode`, `#miniAccuracy`, `#miniHits`
- Keyboard: 50px высота, чёрные 30px
- Panel: `32vh / 300px` высота
- Audio import options: одноколоночная сетка
- Dialogs: минимальные padding

## 5. Piano Roll Readability

### Label Font Changes
- Минимальный размер шрифта лейблов нот: **9 → 10px** (`drawNoteLabel`)
- Максимальный: **12 → 13px**
- Увеличен контраст фона лейбла: `0.52 → 0.58` alpha для тёмного фона, `0.92 → 0.94` для текста

### Label Visibility Rules
- Лейбл скрывается если: `width < 14` (было 8) или `height < 24` (было 20)
- Это предотвращает рисование нечитаемого микро-текста на очень узких/коротких нотах

### Grid / Octave Labels
- **Октавные метки**: при `pxPerPitch >= 15`, метки C1–C8 рисуются вверху сетки серым текстом (alpha 0.48)
- **Номера тактов**: при `pxPerBeat >= 28`, номера тактов рисуются у левого края (alpha 0.40)
- Обе фичи адаптивны — скрываются на маленьких canvas

### Unchanged Renderer Logic
- Не изменены: `noteVisualHeight()`, `beatToRollY()`, `playheadY()`, `pitchName()`
- Не изменены: позиционирование нот, скейлинг, расчёт pxPerBeat/pxPerPitch
- Не изменены: логика выбора видимых нот (`visibleRollNotes`)
- Не добавлен: zoom UI (оставлен на будущее)

## 6. Overlay Collision Handling

### CSS Solution (primary)
- `.stage--summary-visible .nextRecommendedChunk` — сдвигает recommended chunk выше при показе session summary (на всех breakpoint'ах)
- `.practiceMiniStats` — `flex-wrap: wrap` + `max-width` на narrow screens
- `.sessionSummaryBanner` — full-width на всех breakpoint'ах ниже 960px

### JS Guard (minimal)
- `showSessionSummary()` добавляет класс `stage--summary-visible` на `#mainStage`
- `dismissSessionSummary()` убирает этот класс
- CSS автоматически реагирует на класс

### Stacking Priority (top → bottom)
1. `practiceMiniStats` (z:5) — top-right
2. `nextStepHint` — сразу под toolbar
3. `nextRecommendedChunk` (z:6) — bottom-right → сдвигается вверх при summary
4. `sessionSummaryBanner` (z:20) — bottom-center strip

## 7. Tests / Verification

| command | result | important output |
|---------|--------|------------------|
| `npm test` | 32 passed, 0 failed | All JS unit tests pass |
| Python `pytest` | 149 passed, 47 subtests | All backend tests pass |
| `npm run build` | ✓ built in 222ms | CSS: 36.01 kB gzipped, JS: 42.93 kB gzipped |

No existing tests broke. No new tests needed — changes are CSS-only + minimal JS rendering tweaks.

## 8. Remaining UI Issues

### High
- Canvas не масштабирует `VISIBLE_BEATS` адаптивно — на очень маленьких экранах 16 долей выглядят сжато
- `PLAYHEAD_BOTTOM_OFFSET = 80` — жёстко закодирован; при динамической высоте keyboard (60/50px на mobile) playhead может смещаться
- Canvas labels (октавные метки) могут конфликтовать с note labels при очень плотной сетке

### Medium
- `drawEmpty()` текст "Загрузи MIDI-файл..." не центрируется адаптивно (жёстко на 32, 48)
- Timeline chunks на <=480px могут быть слишком мелкими для чтения
- Sidebar scroll position не сохраняется при переключении chunk'ов
- Count-in число (64px font) слишком большое для mobile canvas

### Low
- Октавные метки не учитывают тёмную тему Neothesia (жёстко заданный цвет)
- Practice mini stats не показывают прогресс на самых узких экранах (поле скрыто)
- Keyboard labels (C ноты) становятся нечитаемыми на <=480px (7px)
- Отсутствует vertical scroll gesture блокировка на canvas (может конфликтовать с колесом страницы на mobile)

## 9. Risks

- **Keyboard height mismatch**: CSS задаёт `height: 60px` / `50px` для keyboard на small screens, но константа `PLAYHEAD_BOTTOM_OFFSET = 80` в JS не меняется. Playhead может оказаться ниже видимого keyboard. **Риск низкий** — keyboard `position: absolute` и не влияет на flow canvas.
- **Octave label flicker**: при ресайзе окна `pxPerPitch` может колебаться около порога 15px, вызывая появление/исчезновение меток. **Риск низкий** — только визуальный, не функциональный.
- **Mini stats readability**: на 480px скрываются поля `miniProgress`, `miniChunk`, `miniTempo` — пользователь теряет контекст текущего фрагмента и прогресса. **Риск низкий** — это крайний breakpoint, компромисс осознанный.
- **CSS specificity**: новые правила используют селекторы по id (например `.miniStat[id="miniExtras"]`), что имеет высокую специфичность. При будущих изменениях может потребоваться `!important`. **Риск низкий** — документировано.

## 10. Suggested Next Step

**P16: Адаптивное масштабирование piano roll** — заменить константу `VISIBLE_BEATS = 16` на динамическое значение, зависящее от `canvas.clientHeight` и минимального `pxPerBeat` (например, не меньше 28px на долю). Это улучшит читаемость piano roll на небольших экранах без добавления zoom UI.
