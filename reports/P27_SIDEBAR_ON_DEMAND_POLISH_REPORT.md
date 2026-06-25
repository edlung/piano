# P27 Sidebar On-Demand Polish Report

## 1. Summary

После P26 (удаление auto-open, удаление practiceMiniStats overlay) sidebar стал truly on-demand panel.  
P27 полирует sidebar как самостоятельную панель:

- **Control sizing**: все интерактивные контролы sidebar приведены к единому min-height 34px.
- **Section organization**: «Экспорт и проект» и «Импорт данных» сделаны collapsible (`<details>`), менее частые операции скрыты по умолчанию.
- **Discoverability**: toggle button получил описательный title/aria-label («Открыть панель настроек и прогресса» / «Закрыть панель»). Добавлен subtitle внутри sidebar.
- **No regressions**: 33 JS-теста, 149 Python-тестов, 116 E2E-тестов, 4 visual-теста — все green.

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Обновлён title/aria-label `#toggleSidebarButton` | Более понятное описание для пользователя |
| `apps/web/index.html` | Добавлен `<p class="sidebarSubtitle">` | Лёгкая подсказка о содержимом sidebar |
| `apps/web/index.html` | «Экспорт и проект» обёрнут в `<details class="sidebarSection sidebarCollapsible" open>` | Collapsible для менее частых операций; открыт по умолчанию |
| `apps/web/index.html` | «Импорт данных» обёрнут в `<details class="sidebarSection sidebarCollapsible">` | Collapsible для редких операций; закрыт по умолчанию |
| `apps/web/styles.css` | `.sidebarSubtitle` стили | Аккуратный muted subtitle |
| `apps/web/styles.css` | `.panel button, .panel select, .panel .fileButton span { min-height: 34px }` | Единый размер контролов в sidebar |
| `apps/web/styles.css` | `#latencyButton` добавлен в группу full-width кнопок | Консистентность с другими sidebar кнопками |
| `apps/web/styles.css` | `@media (max-width: 480px)` правило для sidebar controls | Контролы остаются tappable на узких экранах |
| `apps/web/src/main.js` | `toggleSidebar()` — обновлены title/aria-label строки | «Открыть панель настроек и прогресса» / «Закрыть панель» |
| `apps/web/src/main.js` | Skip-link handler — обновлён title/aria-label | Согласованность с toggleSidebar |
| `tests/e2e/ui-smoke.spec.js` | Обновлён aria-label в тесте «sidebar toggle has Russian aria-label» | Соответствует новому значению |
| `tests/e2e/app.spec.js` | Добавлены 6 P27 тестов | Проверка toggle title, subtitle, collapsible sections, доступности controls |

## 3. Sidebar Audit

| Section | Controls | Current Issue | Action |
|---------|----------|---------------|--------|
| **Инфо > Аранжировка** | `#rightCount`, `#leftCount`, `#chunkCount`, `#difficultyScore`, `#transposeValue` | Read-only stats, styling OK | No change |
| **Инфо > Гармония** | `#keyValue`, `#chunkChordValue`, `#chordStrip` | Read-only, styling OK | No change |
| **Аудио > Аудио** | `#audioJobStatus`, `#audioCommandPanel`, `#audioPreviewPanel`, `#audioJobStages` | Complex, mixed content types | No change (kept visible — integral to audio workflow) |
| **Практика > Оценка** | `#hitCount`, `#missCount`, `#extraCount`, `#accuracyValue`, `#practiceSummary` | Read-only stats, primary section | No change |
| **Практика > Прогресс** | `#masteredCount`, `#attemptCount`, `#bestChunkValue`, `#lastTempoValue`, `#resetProgressButton` | Primary section, `#resetProgressButton` had no min-height override | Button gets consistent 34px via `.panel button` rule |
| **Практика > Наставник** | `#tutorMessage`, `#focusChunkButton`, `#exerciseList` | Primary section | Button gets consistent 34px |
| **Практика > Руки и транспозиция** | `#handModeSelect`, `#transposeSelect` | Selects had 34px, labels had 38px — slight mismatch | Selects stay 34px; labels now 34px via `.panel button/select` rule |
| **Инструменты > Ввод** | `#latencyValue`, `#inputStatus`, `#latencyButton` | Button was NOT full-width unlike other sidebar buttons | Added `width: 100%` and `min-height: 34px` |
| **Инструменты > Редактор** (collapsible) | `#pitchDownButton`, `#pitchUpButton`, etc. | Already collapsible, grid buttons 38px | Now consistent 34px via `.panel button` |
| **Инструменты > Проверка** (collapsible) | Review buttons, chord editor selects | Already collapsible, buttons 38px | Now consistent 34px via `.panel button` |
| **Инструменты > Пайплайн** (collapsible) | Pipeline list | Already collapsible, read-only | No change |
| **Файлы > Экспорт и проект** | `#midiButton`, `#exportMidiButton`, `#openNeothesiaButton`, `#exportJsonButton`, `#exportReportButton`, `#saveProjectButton`, `#loadProjectButton` | 7 кнопок, всегда видны — но это редкие операции | **Сделано collapsible** (`<details open>`) |
| **Импорт > Импорт данных** | `#audioJobFile`, `#mockAudioJobButton`, `#arrangementFile` | File inputs + кнопка, редкие операции | **Сделано collapsible** (`<details>`, closed by default) |

## 4. Control Sizing / Styling

### New sizing rules

```css
/* P27: Consistent sidebar control sizing — 34px for all interactive controls */
.panel button,
.panel select,
.panel .fileButton span {
  min-height: 34px;
}
```

Переопределяет глобальный `min-height: 38px` для всех кнопок/select/file-label внутри sidebar.

### Buttons / Selects / File labels

- **Sidebar buttons**: 34px min-height, full-width где применимо, `border-radius: var(--radius-md)`, `border: 1px solid var(--line)`, `background: var(--surface-2)`.
- **Sidebar selects**: 34px min-height (уже было, теперь reinforced через общее правило).
- **File labels** (`.sidebarFileButton span`): Те же 34px, выглядят как кнопки благодаря общему стилю `button, .fileButton span, select`.
- **`#latencyButton`**: Добавлен `width: 100%` для консистентности с остальными sidebar кнопками.

### Focus / Hover / Disabled

- **Hover**: `border-color: color-mix(in srgb, var(--text) 36%, var(--line))` — унаследовано от глобального стиля.
- **Focus-visible**: `box-shadow: var(--focus-ring)` — глобальный.
- **Disabled**: `opacity: 0.6; color: #68717a; cursor: not-allowed` — глобальный.
- **@media <=480px**: Явное правило `.panel button, .panel select, .panel .fileButton span { min-height: 34px }` гарантирует tappable размер.

## 5. Section Organization

### Sections kept visible

| Section | Rationale |
|---------|-----------|
| Аранжировка | Быстрый просмотр статистики нот |
| Гармония | Тональность и аккорды — полезный контекст |
| Аудио | Интегральная часть audio-import workflow |
| Оценка | Основная причина открыть sidebar — результаты практики |
| Прогресс | Основная причина открыть sidebar —追踪 прогресса |
| Наставник | Подсказки и фокус на проблемные chunk-и |
| Руки и транспозиция | Primary controls, теперь доступны только в sidebar |
| Ввод | Статус latency и калибровка |

### Sections made collapsible

| Section | Default state | Rationale |
|---------|--------------|-----------|
| Редактор | Collapsed (уже было) | Редко используется |
| Проверка | Collapsed (уже было) | Только для audio-транскрипций |
| Пайплайн | Collapsed (уже было) | Read-only статус разработки |
| **Экспорт и проект** | **Expanded** (`open`) | Операции с файлами — реже, чем практика; открыт по умолчанию для discoverability |
| **Импорт данных** | **Collapsed** | Самые редкие операции; закрыт по умолчанию |

### Rationale for not collapsing more

- `handModeSelect` и `transposeSelect` — primary controls после перемещения в sidebar.
- Progress/stats — основная причина открыть sidebar.
- Существующие collapsible секции (Редактор, Проверка, Пайплайн) остались без изменений.

## 6. Discoverability

### Toggle title / aria-label

| State | `title` | `aria-label` |
|-------|---------|-------------|
| Collapsed | `Открыть панель настроек и прогресса` | `Открыть панель настроек и прогресса` |
| Expanded | `Закрыть панель` | `Закрыть панель` |

Значения обновляются динамически в `toggleSidebar()` и в skip-link handler.

### Heading / Subtitle

Добавлен `<p class="sidebarSubtitle">Настройки, прогресс и экспорт</p>` в начало `<aside id="sidePanel">`.  
Стиль: мелкий, muted, 65% opacity — не отвлекает, но даёт контекст при открытии.

### No auto-open / No overlays

- Sidebar **не открывается автоматически** ни при каких условиях (P26).
- **Нет floating hints, popups, overlays**.
- Единственный способ открыть sidebar — кнопка `#toggleSidebarButton` или skip-link.

## 7. Tests / Verification

| Command | Result | Important Output |
|---------|--------|-----------------|
| `npm test` | ✅ 33 JS passed, 149 Python passed | Zero failures |
| `npm run build` | ✅ Built in 226ms | No warnings |
| `npm run test:e2e` | ✅ 116 passed (26.0s) | All new P27 tests pass |
| `npm run test:visual` | ✅ 4 passed (1.8s) | No snapshot changes |

### New P27 E2E tests (in `tests/e2e/app.spec.js`)

1. **toggle title describes what opening reveals** — проверяет `title` и `aria-label` в collapsed состоянии.
2. **toggle title updates to close action when expanded** — проверяет `title` и `aria-label` после открытия.
3. **sidebar shows subtitle when expanded** — проверяет видимость `.sidebarSubtitle`.
4. **hand mode and transpose controls accessible after manual open** — `#handModeSelect` и `#transposeSelect` видны после открытия.
5. **export and project section is a collapsible details element** — `details[data-group="files"]` существует и имеет `open`.
6. **import data section is a collapsible details element** — `details[data-group="import"]` существует.

### Updated test

- `ui-smoke.spec.js`: «sidebar toggle has Russian aria-label» — aria-label обновлён с `Переключить боковую панель` на `Открыть панель настроек и прогресса`.

## 8. Visual Snapshots

| Snapshot | Changed? | Why |
|----------|----------|-----|
| empty piano roll canvas | No | Sidebar collapsed — canvas unaffected |
| demo loaded piano roll canvas | No | Sidebar collapsed — canvas unaffected |
| practice mode piano roll canvas | No | Sidebar collapsed — canvas unaffected |
| responsive small canvas at 480x800 | No | Sidebar collapsed — canvas unaffected |

Все 4 визуальных снепшота не изменились, поскольку sidebar collapsed по умолчанию, а изменения CSS касаются только открытого состояния sidebar.

## 9. Remaining UI Issues

### High
- Нет. Основные проблемы sidebar решены в P26–P27.

### Medium
- **Аудио секция** осталась всегда видимой, но занимает много места с `#audioCommandPanel`, `#audioPreviewPanel` и `#audioJobStages`. Можно рассмотреть collapsible в будущем.
- **Групповые лейблы** (Инфо, Аудио, Практика, etc.) используют мелкий шрифт (9px) — OK для десктопа, но могут быть трудночитаемы на мобильных.
- Select внутри `.chordEditGrid` в секции «Проверка» не имеет явного min-height — наследует 34px от `.panel select`, но визуально может отличаться от кнопок в той же grid.

### Low
- Pipeline list (Пайплайн) — последний пункт «Demucs models» не отмечен как `done`. Это косметический момент, не влияет на UX.
- `.sidebarButton` класс определён в CSS но не используется в HTML — можно удалить.
- `#audioJobStages` имеет класс `.compactPipeline` для более мелкого шрифта — консистентность с основным `.pipeline` можно улучшить.

## 10. Suggested Next Step

**P28: Responsive sidebar refinements** — проверить sidebar на реальных мобильных устройствах (<=480px), убедиться что collapsible sections работают с touch, padding достаточен, и что sidebar не перекрывает canvas критично при открытии в narrow layout (где sidebar становится bottom panel).
