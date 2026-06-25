# P22 Compact Header Report

## 1. Summary

Объединены `header.topbar` и `section.toolbar` в единый компактный `header.appHeader`.  
Вторичные/редкие контролы перенесены в боковую панель (`aside#sidePanel`).  

**Результат:** верхняя зона сокращена с ~110px (topbar + toolbar) до ~44px (appHeader) — экономия ~60% вертикального пространства, которое отдано piano roll canvas.

Все element IDs сохранены. `main.js` — без изменений. Backend, playback/scoring/practice/audio/transcription logic не затронуты.

---

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Заменён `header.topbar` + `section.toolbar` на `header.appHeader`; добавлены sidebar sections для перемещённых контролов | Компактный header + secondary controls в sidebar |
| `apps/web/styles.css` | Удалены стили `.topbar`/`.toolbar`; добавлены стили `.appHeader`, `.headerGroup`, `.sidebarControlList`; обновлены responsive breakpoints | Новый layout |
| `tests/e2e/ui-smoke.spec.js` | `beforeEach` для Project dialog тестов расширяет sidebar перед кликом | `#loadProjectButton` теперь в sidebar |
| `tests/e2e/__snapshots__/canvas-visual.spec.js-snapshots/` | Обновлены 4 canvas snapshot'а | Canvas получил больше вертикального пространства |

**`apps/web/src/main.js` — НЕ изменялся.** Все element references используют `document.querySelector("#id")`, поэтому работают независимо от позиции в DOM.

---

## 3. Header Before / After

### Before (P21)
```
┌─────────────────────────────────────────────────────────┐
│ header.topbar                                            │
│  h1 "Piano Trainer" + songMeta  │ Demo/MIDI/Audio/...  │
│                                 │ + sidebar toggle     │
├─────────────────────────────────────────────────────────┤
│ section.toolbar                                          │
│  ▶ Play/Stop/Loop │ Практика: CountIn/Metronome/Mode/  │
│                   │ Tempo │ Параметры: Hands/Transp/   │
│                   │ Chunk │ Файлы: export buttons │    │
│                   │ Аккаунт: Auth                     │
└─────────────────────────────────────────────────────────┘
Total height: ~108-116px
```

### After (P22)
```
┌──────────────────────────────────────────────────────────┐
│ header.appHeader (one compact row)                       │
│ Piano Trainer│songMeta │ Демо MIDI Аудио │ ▶ ■ │       │
│ Mode▼│Tempo═│Chunk▼ │ Auth ☰                             │
└──────────────────────────────────────────────────────────┘
Total height: ~42-44px
```

### Controls kept in header (primary, high-frequency)
| Control | ID |
|---------|-----|
| Song title + meta | `#songMeta` |
| Demo song button | `#demoSongButton` |
| MIDI file import | `#midiFile` |
| Audio import button | `#audioImportButton` |
| Play button | `#playButton` |
| Stop button | `#stopButton` |
| Mode select | `#modeSelect` |
| Mode help text | `#modeHelp` |
| Tempo slider | `#tempoSlider` + `#tempoValue` |
| Chunk select | `#chunkSelect` |
| Auth button + status | `#authButton`, `#authStatus` |
| Sidebar toggle | `#toggleSidebarButton` |

### Controls moved to sidebar (secondary, lower-frequency)
| Control | ID | Sidebar Section |
|---------|-----|-----------------|
| Count-in toggle | `#countInToggle` | Практика → Параметры |
| Metronome toggle | `#metronomeToggle` | Практика → Параметры |
| Loop button | `#loopSelect` | Практика → Параметры |
| Hand mode select | `#handModeSelect` | Практика → Параметры |
| Transpose select | `#transposeSelect` | Практика → Параметры |
| MIDI keyboard connect | `#midiButton` | Файлы → Экспорт и проект |
| Export MIDI | `#exportMidiButton` | Файлы → Экспорт и проект |
| Open Neothesia | `#openNeothesiaButton` | Файлы → Экспорт и проект |
| Export JSON | `#exportJsonButton` | Файлы → Экспорт и проект |
| Export Report | `#exportReportButton` | Файлы → Экспорт и проект |
| Save Project | `#saveProjectButton` | Файлы → Экспорт и проект |
| Open Project | `#loadProjectButton` | Файлы → Экспорт и проект |
| Audio Job JSON import | `#audioJobFile` | Импорт → Импорт данных |
| Mock Audio Job | `#mockAudioJobButton` | Импорт → Импорт данных |
| Arrangement JSON import | `#arrangementFile` | Импорт → Импорт данных |

---

## 4. Sidebar Additions

### New sections added

1. **Практика → Параметры** (`data-group="practice"`, `sidebarSectionPrimary`)
   - Count-in toggle, Metronome toggle, Loop button, Hands select, Transpose select
   - Видима всегда (не в details) — параметры критичны для практики
   - Акцентный левый border как у других practice sections

2. **Файлы → Экспорт и проект** (`data-group="files"`)
   - Все export/project кнопки: MIDI keyboard, Export MIDI, Open Neothesia, Export JSON, Report, Save Project, Open Project
   - Всегда видима — пользователи должны легко находить export

3. **Импорт → Импорт данных** (`data-group="import"`)
   - Audio Job JSON, Mock Audio, Arrangement JSON import
   - Всегда видима — advanced, но нужна для discoverability

### Accessibility
- Все секции используют существующие sidebar паттерны: `sidebarGroupLabel`, `h2`, `sidebarSection`
- Controls сохраняют родные `aria-label`, `title`, `role` атрибуты
- `.sidebarControlList` использует flex column layout для вертикального стека
- Focus order: header → stage → sidebar (естественный порядок DOM)

---

## 5. UI/UX Rationale

### Primary controls (header) — почему:
- **Song meta**: постоянный контекст — какая песня загружена
- **Demo / MIDI / Audio import**: первый шаг пользователя, всегда под рукой
- **Play / Stop**: максимально частое действие, требует мгновенного доступа
- **Mode / Tempo / Chunk**: основные параметры практики, меняются часто между попытками
- **Auth**: компактный (кнопка + username), важен для save/load
- **Sidebar toggle**: навигация, всегда должен быть доступен

### Secondary controls (sidebar) — почему:
- **Count-in / Metronome**: set-and-forget, меняются редко
- **Loop**: полезен, но secondary к play/stop
- **Hands / Transpose**: setup-параметры, не меняются каждую попытку
- **Export buttons**: используются эпизодически
- **Import advanced**: редко используются после начальной загрузки

---

## 6. Responsive Behavior

| Breakpoint | Behavior |
|------------|----------|
| Desktop (>960px) | Одна компактная строка, все группы видны |
| ≤960px | Header wrapping: song занимает полную ширину, группы переносятся. Sidebar снизу |
| ≤640px | Уменьшенные шрифты/отступы, modeHelp скрыт, tempo slider меньше |
| ≤480px | Минимальные размеры: шрифт 9-10px, min-height 28px, header ~36px |

Header использует `flex-wrap` и `overflow-x: auto` — на узких экранах контент скроллится горизонтально, не ломая layout.

---

## 7. Accessibility

- **Skip links**: сохранены (`#mainStage`, `#sidePanel`)
- **Focus rings**: обновлены с `.toolbarGroup` на `.appHeader` селекторы
- **Keyboard behavior**: все обработчики в main.js не изменились
- **ARIA labels**: все сохранены на оригинальных элементах
- **Header aria-label**: `aria-label="Основные элементы управления"`
- **Screen reader**: `#practiceAnnouncement`, `#songMeta[aria-live]` — без изменений
- **Reduced motion**: не затронуто

---

## 8. Tests / Verification

| Command | Result | Notes |
|---------|--------|-------|
| `npm test` | 149 passed, 47 subtests | Все unit-тесты зелёные |
| `npm run build` | Успешно | Vite build без ошибок |
| `npm run test:e2e` | 109 passed | Все E2E тесты зелёные |
| `npm run test:visual` | 4 passed | Canvas snapshots обновлены |

### E2E test changes
- `tests/e2e/ui-smoke.spec.js`: Project dialog `beforeEach` теперь расширяет sidebar перед тестом (т.к. `#loadProjectButton` в sidebar)
- Остальные тесты не затронуты — используют только ID-селекторы

---

## 9. Visual Snapshots

| Snapshot | Status | Reason |
|----------|--------|--------|
| `empty-canvas.png` | Обновлён | Canvas height увеличился из-за компактного header |
| `demo-canvas.png` | Обновлён | То же |
| `practice-canvas.png` | Обновлён | То же |
| `demo-canvas-480x800.png` | Обновлён | То же |

**Причина изменения:** после удаления toolbar (~56px) и сжатия topbar (~32px), canvas получил ~60px дополнительной вертикальной высоты. Содержимое canvas (ноты, grid, playhead) рендерится корректно — изменились только размеры canvas.

---

## 10. Remaining UI Issues

### High
- (none)

### Medium
- **Loop button в sidebar**: иконка loop (повёрнутая) выглядит нестандартно в контексте sidebar-кнопок. Можно заменить на текстовый toggle.
- **Transpose select width**: на узких sidebar может быть тесновато для длинных option текстов.

### Low
- **Sidebar scroll**: при большом количестве открытых секций sidebar требует скролла. Можно добавить collapsible sections для редко используемых.
- **File input labels**: `.fileButton` в sidebar теряют hover-стиль границы, т.к. родительский `.sidebarControlList` имеет свои gap.

---

## 11. Risks

| Risk | Mitigation |
|------|------------|
| Пользователи не найдут перемещённые контролы | Sidebar авто-раскрывается при загрузке песни; все секции видны по умолчанию |
| Кто-то использует class-селекторы `.topbar`/`.toolbar` | Старые классы оставлены с `display: none` для обратной совместимости |
| E2E тесты могли сломаться | Обновлён только `beforeEach` для project dialog; все ID-based селекторы работают |
| Visual regression canvas | Snapshots обновлены; diff только в размерах canvas, не в содержимом |

---

## 12. Suggested Next Step

**P23: Sidebar UX refinement** — добавить collapsible `<details>` для редко используемых sidebar-секций (Импорт, Экспорт), улучшить визуальное оформление перемещённых контролов (loop button, transpose select), добавить иконки к sidebar-кнопкам экспорта.
