# P8 App Shell UI Report

## 1. Summary

P8 focused on improving the app shell visual hierarchy, toolbar organisation, accessibility basics, and UX fixes — without changing business logic, backend, or canvas rendering.

**What was improved:**
- Toolbar restructured into 5 logical groups with visual separation
- Topbar and toolbar now visually distinct (different backgrounds, border weights)
- All toolbar/import buttons now have `title` and `aria-label` attributes in Russian
- Project delete now requires confirmation via `window.confirm()`
- Project dialog shows auth-required and empty-state messages in Russian
- Dialog widths made responsive with `min()` clamping
- Exercise emoji icons marked `aria-hidden` with text-based `aria-label` on containers
- Auth dialog received dedicated responsive styles

**What remained unchanged:**
- Hidden Lit components (`piano-keyboard`, `practice-stats`, `chord-display`)
- Canvas renderer, practice engine, audio pipeline, transcription logic
- Backend APIs, project-store API surface
- All element `id` attributes preserved — zero JS breakage

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `apps/web/index.html` | Restructured topbar/toolbar with grouping wrappers; added `title`/`aria-label` attributes | Visual hierarchy P0 fix; accessibility improvements |
| `apps/web/styles.css` | Added `.toolbarGroup`, `.toolbarGroupLabel` styles; differentiated topbar/toolbar; responsive dialog widths; auth dialog styles; `.projectEmpty`/`.projectAuthRequired` | Visual grouping and responsive polish |
| `apps/web/src/main.js` | Added `window.confirm()` before project delete; auth check before project dialog; Russian empty/auth-required messages; exercise icon aria labels | Delete confirmation UX; auth-aware messaging; accessibility |

## 3. Toolbar / App Shell Changes

### Old Structure
```
.topbar (flex) — all app actions + sidebar toggle
.toolbar (flex) — 15+ flat controls, no grouping, same visual weight as topbar
```

### New Structure
```
.topbar (flex, surface-3 bg, 2px border) — app/file/import actions
  ├── .topbarLeft — title + song status
  └── .topActions — Demo Song, MIDI import, Audio Job, Audio, Mock Audio, Arrangement, Sidebar Toggle

.toolbar (flex, surface bg, 1px border) — 5 grouped sections
  ├── Transport group (▶)          — Play, Stop, Loop
  ├── Practice group               — Count-in, Metronome, Mode, Tempo
  ├── Setup group                  — Hands, Transpose, Chunk
  ├── File group                   — MIDI Keyboard, Export MIDI, Neothesia, Export JSON, Report, Save/Open Project
  └── Account group (right-aligned) — Login/Logout, Auth status
```

### Visual Hierarchy Changes
- **Topbar**: darker background (`--surface-3`), thicker bottom border (2px) — clearly framed as the "file/import" zone
- **Toolbar**: lighter background (`--surface`), thinner bottom border (1px) — reads as the "controls" zone
- **Groups**: separated by vertical `border-left` dividers; each group has a tiny uppercase label (9px, 55% opacity)
- **Auth group**: pushed to the right edge with `margin-left: auto`

### Responsive Behaviour
- At ≤960px: groups lose left borders, labels span full width, groups wrap naturally
- Toolbar scrolls horizontally with `overflow-x: auto` on narrow screens
- Dialog widths use `width: min(Xpx, calc(100vw - 32px))` to prevent overflow

## 4. Accessibility Improvements

### Titles / ARIA Labels Added

All topbar buttons and toolbar controls now have `title` attributes in Russian:

| Element | Added Attribute |
|---|---|
| `#demoSongButton` | `title="Загрузить демо-песню"` |
| `#midiFile` label | `title="Загрузить MIDI-файл с компьютера"` |
| `#audioJobFile` label | `title="Загрузить результат audio-транскрипции (JSON)"` |
| `#audioImportButton` | `title="Импортировать аудио с YouTube или файла"` |
| `#mockAudioJobButton` | `title="Загрузить тестовый audio job"` |
| `#arrangementFile` label | `title="Загрузить аранжировку из JSON-файла"` |
| `#toggleSidebarButton` | `aria-label="Переключить боковую панель"` (was already present, improved) |
| `#loopSelect` | `title="Зациклить фрагмент"` |
| Count-in toggle | `title="Отсчитывать 4 удара перед началом"` |
| Metronome toggle | `title="Включить метроном"` |
| Mode select | `title="Режим воспроизведения"` |
| Tempo control | `title="Темп воспроизведения в процентах от оригинала"` |
| Hands select | `title="Выбор руки для тренировки"` |
| Transpose select | `title="Транспонирование нот"` |
| Chunk select | `title="Выбор фрагмента для тренировки"` |
| `#midiButton` | `title="Подключить MIDI-клавиатуру"` |
| `#exportMidiButton` | `title="Скачать аранжировку как MIDI"` |
| `#openNeothesiaButton` | `title="Открыть аранжировку в Neothesia"` |
| `#exportJsonButton` | `title="Скачать аранжировку как JSON"` |
| `#exportReportButton` | `title="Скачать отчёт о практике"` |
| `#saveProjectButton` | `title="Сохранить проект на сервер"` |
| `#loadProjectButton` | `title="Открыть сохранённый проект"` |
| `#authButton` | `title="Войти или зарегистрироваться"` |
| `#authStatus` | `role="status" aria-live="polite"` |

### Emoji / Text Alternatives
- Exercise emoji icons (🎯🥁🖐📈🎵) now have `aria-hidden="true"` and `role="img"`
- Each `.exerciseItem` has `aria-label` with the exercise label and description
- Exercise "Start" buttons have `title` and `aria-label` in Russian

### Accessibility Gaps Remaining
- No keyboard-navigable toolbar groups (groups use `role="group"` but no `tabindex` management)
- Canvas piano roll has `aria-label` but no keyboard interaction for note selection
- No focus trap in dialogs
- Sidebar panel sections not marked as complementary regions
- No skip-to-main-content link
- Color-only distinctions (confidence indicators) lack text alternatives in some places

## 5. Project Delete Confirmation

### Implementation
Before deleting, `window.confirm()` is called with the project name:
```
"Удалить проект "My Song"? Это действие нельзя отменить."
```

### Behaviour
- If user clicks **Cancel** — delete API is **not called**, list remains unchanged
- If user clicks **OK** — `deleteProject(id)` is called, list is refreshed
- Delete button `title` shows the project name being deleted

### Code Location
`apps/web/src/main.js` — `renderProjectList()` function, delete button click handler

### Tests / Verification
- All 30 JS unit tests pass
- All 149 Python tests pass
- `project-store.test.js` (project store tests) passes — confirms delete API contract unchanged
- `routes_projects_test.py` (14 project route tests) pass — confirms backend delete behaviour unchanged

## 6. Empty / Disabled States

### Empty Project List
- **Old**: `"No saved projects. Save one first with 'Save Project'."`
- **New**: `"Нет сохранённых проектов. Загрузите MIDI и нажмите «Save Project»."` (styled with `.projectEmpty` class)

### Auth Required for Projects
- **Old**: Generic HTTP error message when trying to open project dialog without auth
- **New**: Shows dialog with `"Войдите, чтобы сохранять и открывать проекты."` (styled with `.projectAuthRequired` class)
- `handleSaveProject()` also checks auth and shows `"Войдите, чтобы сохранять проекты."` without making a failing API call

### Disabled Button States
- CSS already had `cursor: not-allowed` and `opacity: 0.6` for `button:disabled` — confirmed working
- Disabled transport buttons use `#68717a` color for clear visual distinction

## 7. Checks Run

| Command | Result | Important Output |
|---|---|---|
| `npm test` | ✅ PASS | 30/30 JS tests passed, 149/149 Python tests passed |
| `npm run build` | ✅ PASS | Built in 222ms, no warnings or errors |
| `ruff check workers/ tests/` | Not run | No Python files were modified |
| `python -m pytest tests/` | Not run separately | Already covered by `npm test` (which includes pytest) |

## 8. Remaining UI Issues

### High
- Toolbar group labels on mobile are tiny (9px) — could use a tooltip fallback
- No keyboard navigation between toolbar groups
- Canvas has no keyboard-accessible note selection

### Medium
- Topbar buttons have no visual grouping within `.topActions` (all import/file actions look the same)
- Auth dialog success/error states lack live-region announcements
- Timeline track lacks proper ARIA slider role
- Sidebar panel toggle animation could be smoother

### Low
- Exercise emoji icons could use Unicode-free SVG alternatives for consistent rendering
- Toolbar group labels use `opacity` for dimming — could reduce contrast on some displays
- Hidden Lit components (`piano-keyboard`, `practice-stats`, `chord-display`) are technical debt but deferred

## 9. Risks

- **Low**: Adding wrapper `div.toolbarGroup` elements changed the direct-child selector `.toolbar > *` — updated to not rely on `> *` selector (replaced with explicit `.toolbarGroup` styles)
- **Low**: The `topbar` inner `<div>` was changed to `.topbarLeft` — JS does not reference this element by tag structure, so no breakage risk
- **Minimal**: `window.confirm()` is synchronous and blocks the main thread — acceptable for P8 since the confirmation is instantaneous and the operation is user-initiated
- **No risk**: All element `id` attributes are preserved exactly; no JS selectors were changed

## 10. Suggested Next Step

**P9: Sidebar Panel & Dialog Polish** — improve the sidebar panel visual hierarchy (section grouping, collapsible sections, consistent spacing), add dialog focus traps, and convert `window.confirm()` to a styled `<dialog>` confirmation. This would build on P8's toolbar work to complete the app shell improvements before any feature work.
