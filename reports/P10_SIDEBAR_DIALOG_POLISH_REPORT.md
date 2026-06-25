# P10 Sidebar & Dialog Polish Report

## 1. Summary

Отполирован sidebar: добавлены явные group headers, разделение на смысловые группы (Инфо, Аудио, Практика, Инструменты, Review, Пайплайн), визуальное различие primary/secondary секций, collapsible секции для редактора/review/пайплайна.

Отполированы dialogs: добавлены Escape-закрытие, backdrop-click-закрытие, aria-атрибуты (labelledby, describedby, role=alert, aria-live), focus management для auth dialog. `window.confirm()` заменён на кастомный `<dialog>` для удаления проектов.

Сообщения приведены к русскому языку в рамках sidebar/dialogs/audio-import.

## 2. Files Changed

| file | change | reason |
|------|--------|--------|
| `apps/web/index.html` | Sidebar restructure: group labels, collapsible sections, data-group attributes | Visual hierarchy without breaking JS selectors |
| `apps/web/index.html` | Dialogs: aria-labelledby, role=tab/alert, confirmDialog added | Accessibility polish |
| `apps/web/index.html` | Russian labels for auth tabs, audio import fields | Consistent Russian UX |
| `apps/web/styles.css` | Sidebar: `.sidebarGroupLabel`, `.sidebarSection`, `.sidebarSectionPrimary`, `.sidebarCollapsible` | Group separation, collapsible styling |
| `apps/web/styles.css` | Dialog: `#confirmDialog`, `.dangerButton`, `.projectLoading`, `.projectEmpty`, `.projectAuthRequired`, `.projectError`, backdrop for all dialogs | Confirmation dialog, state visuals, consistent backdrop |
| `apps/web/styles.css` | Auth dialog: tab role styling, `aria-selected` support | Accessible tab states |
| `apps/web/src/main.js` | `showConfirmDialog()` helper, dialog Escape/backdrop handlers | Replace window.confirm, consistent dialog UX |
| `apps/web/src/main.js` | Auth: focus management, aria-selected, Russian error/label messages | Accessible auth flow |
| `apps/web/src/main.js` | Project dialog: loading spinner, Russian messages, error state | Consistent Russian, better loading UX |
| `apps/web/src/main.js` | Latency button/messages → Russian | Consistent Russian |
| `apps/web/src/audio-import-ui.js` | Russian strings for progress, errors, dropzone | Consistent Russian in audio import flow |

## 3. Sidebar Changes

### Structure before/after

**Before**: 10 plain `<section>` elements with `<h2>` headers, no visual grouping.

**After**: 10 semantically-grouped sections with:
- Group labels (Инфо, Аудио, Практика, Инструменты) via `<div class="sidebarGroupLabel">`
- `data-group` attributes for CSS targeting
- Primary practice sections: `.sidebarSectionPrimary` with subtle left green border
- Secondary sections: `.sidebarCollapsible` with muted left border

### Visual hierarchy changes

1. **Group dividers**: `border-top` + label between major groups
2. **Extra spacing**: 28px between groups (`--space-7`), 20px within groups (`--space-5`)
3. **Primary accent**: Practice/Progress/Tutor have subtle green left border accent
4. **Secondary visual**: Collapsible sections have muted left border — visually "less important"
5. **Group label colors**: Default muted, "Практика" label tinted green

### Sections open/collapsed

| Section | State | Type |
|---------|-------|------|
| Аранжировка | Open | `<section>` primary |
| Гармония | Open | `<section>` primary |
| Audio Job | Open | `<section>` primary |
| Оценка | Open | `<section>` primary (accent) |
| Прогресс | Open | `<section>` primary (accent) |
| Tutor | Open | `<section>` primary (accent) |
| Input | Open | `<section>` primary |
| Редактор | **Collapsed** | `<details>` secondary |
| Review | **Collapsed** | `<details>` secondary |
| Пайплайн | **Collapsed** | `<details>` secondary |

### Responsive behavior

- Collapsible sections work at all breakpoints via native `<details>`
- No JavaScript needed for collapse/expand
- Summary triangle rotates 90° when open
- All existing element IDs preserved — no JS selectors broken

## 4. Dialog Changes

### Common accessibility behavior

- **Escape key**: All dialogs close on Escape (native `<dialog>` behavior reinforced with custom handler)
- **Backdrop click**: All dialogs close when clicking outside (light dismiss via click-on-dialog check)
- **Backdrop blur**: All four dialogs (`#projectDialog`, `#authDialog`, `#confirmDialog`, `#audioImportDialog`) have consistent `::backdrop` with blur
- Close/cancel buttons have clear `aria-label` attributes in Russian

### Project dialog

| Change | Details |
|--------|---------|
| Title | Added `aria-labelledby="projectDialogTitle"` → `<h2 id="projectDialogTitle">Сохранённые проекты</h2>` |
| List area | Added `role="status" aria-live="polite"` for dynamic content announcements |
| Loading state | Replaced "Loading..." text with `.projectLoading` div with CSS spinner animation |
| Auth-required state | Visual icon 🔒 + message "Войдите в аккаунт, чтобы сохранять и открывать проекты." |
| Empty state | Visual icon 📁 + message "Нет сохранённых проектов." |
| Error state | New `.projectError` style with red text |
| Load/Delete buttons | Russian labels: "Загрузить" / "Удалить" with title attributes |

### Auth dialog

| Change | Details |
|--------|---------|
| Title | Added hidden `<h2 id="authDialogTitle">` for `aria-labelledby` |
| Describedby | `aria-describedby="authError"` — error message describes the dialog when visible |
| Tabs | `role="tablist"` / `role="tab"` with `aria-selected` (true/false) and `aria-controls` |
| Labels | Russian: "Имя пользователя", "Пароль", "Email (необязательно)" |
| Error | `role="alert" aria-live="assertive"` on error paragraph |
| Focus | Username field focused on dialog open via `requestAnimationFrame` |
| Error focus | On failed login/register, error element focused for screen reader announcement |
| Buttons | Russian: "Войти" / "Зарегистрироваться" / "Отмена" |

### Audio import dialog

| Change | Details |
|--------|---------|
| Title | `aria-labelledby="audioImportDialogTitle"` + `aria-describedby="audioImportDialogDesc"` |
| Tabs | `role="tab"` with `aria-selected` and `aria-controls` |
| Dropzone input | Added `aria-label="Выберите аудиофайл для загрузки"` |
| Progress status | `role="status" aria-live="polite"` |
| Error | `role="alert" aria-live="assertive"` |
| Success | `role="status" aria-live="polite"` |
| All labels | Russian: "Импорт аудио", "Вставить ссылку YouTube", "Загрузить аудиофайл", etc. |
| Buttons | Russian: "Отмена" / "Сгенерировать MIDI" |

## 5. Loading / Empty / Error States

| State | Before | After |
|-------|--------|-------|
| Projects loading | "Loading..." | Animated spinner + "Загрузка проектов..." |
| No projects | Plain text | 📁 icon + "Нет сохранённых проектов." |
| Auth required (projects) | Plain text | 🔒 icon + "Войдите в аккаунт, чтобы сохранять и открывать проекты." |
| Project load error | "Failed: ..." | Red `.projectError` + "Не удалось загрузить проекты: ..." |
| Project delete error | "Delete failed: ..." | Red `.projectError` + "Ошибка удаления: ..." |
| Save error | "Save failed: ..." | "Ошибка сохранения: ..." |
| Auth error | English | Russian: "Имя пользователя и пароль обязательны." / "Ошибка входа. Проверьте данные." |
| Audio import progress | English | Russian: "Ожидание ввода", "Генерация...", "Генерация (Demucs)..." |
| Audio import error | English | Russian: "Ошибка транскрипции.", "Таймаут сервера." |
| Latency calibration | English | Russian messages throughout |

## 6. Delete Confirmation

**Replaced `window.confirm()` with custom `<dialog>`.**

| Before | After |
|--------|-------|
| `window.confirm('Удалить проект "name"?\n\nЭто действие нельзя отменить.')` | `await showConfirmDialog('Удалить проект?', 'Проект «name» будет удалён безвозвратно...')` |
| Browser-native blocking dialog | Styled `<dialog>` with backdrop blur, matching app theme |
| OK/Cancel via native buttons | "Удалить" (red danger button) / "Отмена" with proper aria labels |
| No fallback | Falls back to `window.confirm()` if dialog element is missing (graceful degradation) |

The `showConfirmDialog()` function:
- Returns a Promise<boolean> — used with `await`
- Handles cleanup of event listeners
- Resolves `true` on OK click, `false` on Cancel/close
- Sets `confirmDialogOk.focus()` for immediate keyboard action
- Danger button styled with `var(--bad)` colors

## 7. Accessibility

### ARIA labels / live regions

| Element | Attribute | Value |
|---------|-----------|-------|
| `#projectList` | `role="status" aria-live="polite"` | Dynamic content announcements |
| `#authError` | `role="alert" aria-live="assertive"` | Immediate error announcement |
| `#audioImportError` | `role="alert" aria-live="assertive"` | Immediate error announcement |
| `#audioImportSuccess` | `role="status" aria-live="polite"` | Success announcement |
| `#audioImportStatus` | `role="status" aria-live="polite"` | Progress updates |
| `#projectDialog` | `aria-labelledby="projectDialogTitle"` | Links to heading |
| `#authDialog` | `aria-labelledby="authDialogTitle"` + `aria-describedby="authError"` | Heading + error description |
| `#confirmDialog` | `aria-labelledby="confirmDialogTitle"` + `aria-describedby="confirmDialogMessage"` | Heading + message |
| `#audioImportDialog` | `aria-labelledby="audioImportDialogTitle"` + `aria-describedby="audioImportDialogDesc"` | Heading + description |
| Auth tabs | `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls` | Tab navigation |
| Audio import tabs | `role="tab"`, `aria-selected`, `aria-controls` | Tab navigation |
| Close/cancel buttons | `aria-label` in Russian | Clear purpose |

### Focus behavior

- Auth dialog open → focuses username field
- Auth error → focuses error element (for screen reader)
- Confirm dialog open → focuses OK/Delete button
- Escape key → closes any open dialog
- Backdrop click → closes any open dialog

### Remaining gaps

- Dialog focus trapping (Tab cycling within dialog) — not implemented (native `<dialog>` partially handles this)
- `aria-expanded` on collapsible sidebar sections — native `<details>` handles state implicitly
- Auth tab panels need `role="tabpanel"` (form structure makes this redundant)
- No `aria-keyshortcuts` on Escape (native behavior, no need to document)

## 8. Tests / Verification

| command | result | important output |
|---------|--------|------------------|
| `npm test` | 31 JS tests passed, 149 Python tests passed | All green |
| `npm run build` | Built in 220ms | All changes included in output |
| `grep -c sidebarSection storage/static/index.html` | 19 matches | Sidebar classes present in built output |

No new tests added — changes are primarily markup/CSS with minimal new logic (`showConfirmDialog` uses native `<dialog>` API, no complex state).

## 9. Remaining UI Issues

### High
- Dialog focus trapping (Tab key cycling) could be improved for full WCAG compliance
- Mobile sidebar: on narrow screens sidebar overlaps — could benefit from a slide-over drawer pattern
- No transition animation on collapsible sections (instant open/close)

### Medium
- Audio import progress bar has no `aria-valuenow` / `role="progressbar"` attributes
- Practice mini-stats overlay sometimes overlaps with sidebar on mid-size screens
- Toolbar buttons don't have consistent Russian/English — some remain English ("Demo Song", "Count-in", "Metro", "Setup", "Hands", "Transpose", "Chunk", "File")

### Low
- Pipeline checklist is a static `<ol>` — could dynamically show completed items
- Sidebar group labels have `aria-hidden="true"` — purely decorative, correct behavior
- The shell toggle icon changes ☰↔✕ but sidebar expand/collapse doesn't animate the panel width smoothly (instant grid change)

## 10. Risks

- **Low risk**: Collapsible sections are `<details>` elements instead of `<section>` — all JS selectors are ID-based so this is safe. CSS sibling selectors updated from `.panel section + section` to `.sidebarSection + .sidebarSection`.
- **Low risk**: Backdrop-click-to-close may accidentally close dialogs if user is trying to select text near the edge. The click handler checks `event.target === dialog` so only clicks directly on the backdrop (not on dialog children) trigger close.
- **Low risk**: `showConfirmDialog` replaces `window.confirm` which was synchronous — the new version is async (`await`). The delete handler already used `async` so this is compatible.
- **No risk**: All element IDs preserved. No backend changes. No canvas/practice/audio logic touched.

## 11. Suggested Next Step

P11: Toolbar label consistency — audit and Russify remaining English toolbar labels, mode names, and transport tooltips for a fully Russian-first practice experience.
