# P29 Header Import Alignment Report

## 1. Summary

Переместили кнопки загрузки `MIDI` и `Импорт` из отдельной группы `headerImport` в правую группу `headerRight`, разместив их слева от кнопки `Войти`. Группа `headerImport` удалена. Обновлены CSS-правила и responsive-брейкпоинты. Добавлены E2E-тесты на новый порядок элементов. Все тесты (unit, build, E2E, visual) зелёные.

**Ключевые изменения:**
- `MIDI` и `Импорт` теперь в `.headerRight`, перед `#authButton`
- `#toggleSidebarButton` остаётся крайним правым элементом
- `.headerImport` группа удалена из DOM и CSS
- `#authStatus` truncation улучшен (max-width: 80px, дизайн-токены)
- Визуальный снапшот `demo-canvas-480x800.png` обновлён

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Удалён `<div class="headerGroup headerImport">`, элементы `midiFile` и `audioImportButton` перенесены в `headerRight` перед `authButton` | P29: import controls в правой части header |
| `apps/web/styles.css` | Удалён `.headerImport` rule; добавлены стили `.headerRight .fileButton span` и `.headerRight #audioImportButton`; обновлены responsive-селекторы `.headerImport` → `.headerRight`; дублирующий `.authStatus` удалён, новый с truncation | Spacing polish и консистентность |
| `tests/e2e/app.spec.js` | Добавлен describe `Header layout (P29)` с 5 тестами: DOM order, headerRight clipping, sidebar toggle позиция, narrow viewport toggle visibility. Расширен тест `Initial page load` проверкой порядка MIDI/Импорт/Войти | Верификация нового layout |
| `tests/e2e/canvas-visual.spec.js-snapshots/demo-canvas-480x800-chromium-darwin.png` | Обновлён снапшот (654px → 632px высота canvas) | Header height изменился на 22px при 480px |

## 3. Header Structure Before / After

### Before (old order)
```
appHeaderMain
├── headerGroup headerSong       [Piano Trainer | songMeta]
├── headerGroup headerImport     [MIDI] [Импорт]          ← отдельная группа
├── headerGroup headerTransport  [▶][■][↻][Отсчёт][Метроном]
├── headerGroup headerPractice   [Mode][Tempo][Chunk]
└── headerGroup headerRight      [Войти][authStatus][☰]   ← только auth + toggle
```

### After (new order)
```
appHeaderMain
├── headerGroup headerSong       [Piano Trainer | songMeta]
├── headerGroup headerTransport  [▶][■][↻][Отсчёт][Метроном]
├── headerGroup headerPractice   [Mode][Tempo][Chunk]
└── headerGroup headerRight      [MIDI][Импорт][Войти][authStatus][☰]
                                  └─ import before auth ─┘└─ toggle last ─┘
```

### Controls moved
| Control | Old location | New location |
|---------|-------------|--------------|
| `label[for="midiFile"]` (MIDI) | `.headerImport` | `.headerRight` (before `#authButton`) |
| `#audioImportButton` (Импорт) | `.headerImport` | `.headerRight` (before `#authButton`) |
| `#authButton` (Войти) | `.headerRight` (first) | `.headerRight` (after import) |
| `#toggleSidebarButton` (☰) | `.headerRight` (last) | `.headerRight` (last, unchanged) |

## 4. Spacing / Alignment Polish

### Group gaps
- `.appHeaderMain` gap: `var(--space-2)` (8px) — без изменений
- `.headerGroup` gap: `var(--space-2)` — без изменений
- `.headerTransport` gap: `2px` (иконки) — без изменений
- `.headerRight` gap: `var(--space-2)` — без изменений

### Button spacing
- Import controls inside `.headerRight`:
  - `min-height: 32px` (соответствует P24 sizing)
  - `padding: 0 var(--space-3)` (как у authButton)
  - `font-size: var(--text-xs)` (консистентно с другими текстовыми кнопками)
  - `font-weight: 500`
- Все кнопки одной высоты (32px)

### Separators
- `.headerGroup` border-left: `1px solid var(--line)` — автоматически между всеми группами
- `.headerGroup:first-child` — `border-left: none` (song group)
- `.headerRight` border-left: `1px solid var(--line)` — отделяет правую группу

### Right edge alignment
- `.headerRight` padding-right: `var(--space-3)` — отступ от края для toggle
- `#toggleSidebarButton`: `inline-size: 32px; block-size: 32px; flex: 0 0 auto`
- `position: sticky; right: 0` — фиксация при горизонтальном скролле

### authStatus truncation
- `max-width: 80px` (было 100px)
- `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`
- `font-size: var(--text-xs)` (использует дизайн-токены)
- Дублирующий `.authStatus` rule в секции Auth удалён

## 5. Responsive Behavior

### Desktop (>960px)
- Все группы в одной строке
- `.headerRight` с `margin-left: auto` прижат к правому краю
- `position: sticky; right: 0` — остаётся видимым при скролле
- Все import/auth/toggle видны без обрезания

### <=960px
- `flex-wrap: wrap` на `.appHeaderMain`
- `.headerGroup { border-left: none }` — без вертикальных разделителей
- `.headerRight { margin-left: 0 }` — не прижимается к краю
- Song занимает полную ширину (`flex: 1 1 100%`)

### <=640px
- Компактные отступы: `gap: var(--space-1)`, `padding: 0`
- Кнопки: `font-size: var(--text-xs)`, `min-height: 32px`
- Transport toggles: `min-height: 30px`, компактный шрифт

### <=480px
- Минимальные отступы: `gap: 2px`, `min-height: 36px`
- Import/auth кнопки: `font-size: 9px`, `min-height: 28px`
- Sidebar toggle остаётся 32×32px
- Canvas теряет ~22px высоты (из-за доп. контролов в headerRight)
- Возможен горизонтальный скролл, но порядок сохраняется

## 6. Tests Updated

### New assertions (app.spec.js)
| Test | What it verifies |
|------|-----------------|
| `MIDI and Импорт appear before authButton in DOM order` | `midiFile` и `audioImportButton` идут раньше `authButton` внутри `.headerRight`; `toggleSidebarButton` — последний |
| `old headerImport group is not in DOM` | `.headerImport` не существует в DOM |
| `headerRight is not clipped at default viewport` | Правая группа полностью в пределах viewport при 1280×800 |
| `headerRight not clipped after demo load` | Правая группа не обрезается после загрузки демо |
| `sidebar toggle is the rightmost element` | `toggleSidebarButton` — последний элемент во всём header |
| `sidebar toggle stays visible at narrow viewport after demo` | Toggle видим и ≥28px при 640×700 после загрузки демо |

### Preserved coverage
- Demo button absent: ✅ `#demoSongButton` not attached
- MIDI/Импорт visible: ✅ через `label[for="midiFile"]` и `#audioImportButton`
- Sidebar toggle visible after song load: ✅ расширен narrow viewport проверкой
- Все существующие тесты не затронуты (ID-based selectors)

## 7. Tests / Verification

| Command | Result | Notes |
|---------|--------|-------|
| `npm test` | ✅ 33 JS + 149 Python passed | 0 failures |
| `npm run build` | ✅ built in 207ms | No warnings |
| `npm run test:e2e` | ✅ 123 passed (23.5s) | 0 failures |
| `npx playwright test tests/e2e/canvas-visual.spec.js` | ✅ 4 passed (1.7s) | Snapshot updated for 480px |
| `npx playwright test tests/e2e/canvas-visual.spec.js --update-snapshots` | ✅ | `demo-canvas-480x800.png` re-generated |

## 8. Visual Snapshots

| Snapshot | Changed? | Why |
|----------|----------|-----|
| `empty-canvas.png` | No change | Header layout не влияет на empty canvas |
| `demo-canvas.png` | No change | Desktop viewport, header height не изменился |
| `practice-canvas.png` | No change | Desktop viewport, header height не изменился |
| `demo-canvas-480x800.png` | **Updated** | Canvas высота: 654px → 632px (−22px). Header стал немного выше при 480px из-за дополнительных контролов (MIDI + Импорт) внутри headerRight |

**Причина изменения 480px снапшота:** При 480px header включает 5 элементов в правой группе (MIDI, Импорт, Войти, authStatus, ☰) вместо прежних 3. Это увеличивает header height на ~22px, что уменьшает доступное пространство для canvas. Остальные элементы canvas (ноты, сетка, метки) рендерятся корректно — изменилась только высота.

## 9. Remaining UI Issues

### High
- (none identified)

### Medium
- При 480px header занимает чуть больше места — можно рассмотреть скрытие `#authStatus` на very narrow screens (он и так пустой пока пользователь не залогинен)
- Возможен горизонтальный скролл header при очень узких экранах (<400px)

### Low
- `#authStatus` truncation до 80px может обрезать длинные имена пользователей — при необходимости можно добавить `title` атрибут с полным именем
- Кнопки `MIDI` и `Импорт` — текстовые, но стилизованы через `fileButton span` и `<button>` соответственно. Визуально идентичны, но разная семантика (label vs button). Можно унифицировать в будущем.

## 10. Suggested Next Step

**P30: Responsive header polish** — улучшить поведение header при ширине <480px: возможно, скрывать authStatus на very narrow screens, оптимизировать wrapping правой группы, рассмотреть иконки вместо текста для MIDI/Импорт на мобильных.
