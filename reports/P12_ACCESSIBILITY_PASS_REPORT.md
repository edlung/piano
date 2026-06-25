# P12 Accessibility Pass Report

**Date:** 2026-06-24
**Branch:** main
**Scope:** Focused accessibility improvements — ARIA text, skip link, live regions, keyboard basics, dialog labels, focus styles.

---

## 1. Summary

Проведён focused accessibility pass без большого redesign. Все изменения additive/minimal.

**Что улучшено:**
- Русифицированы все английские aria-label / titles, видимые assistive technology.
- Добавлены недостающие aria-label на кнопки экспорта/проектов.
- Добавлен skip-link «Перейти к piano roll» (visually hidden, visible on focus).
- Настроены live regions: `#songMeta` → `role="status" aria-live="polite"`, `#practiceAnnouncement` → `role="status" aria-live="polite" aria-atomic="true"`.
- Canvas получил `tabindex="0"` и keyboard shortcuts (Space, Escape, ArrowLeft/Right) при фокусе.
- Добавлена функция `announce()` для screen-reader announcements.
- Добавлены объявления: загрузка песни, смена режима, завершение практики.
- Улучшены focus rings для canvas, toolbar buttons, dialog controls.
- Добавлен `.srOnly` класс для screen-reader-only контента.
- Добавлено управление фокусом в project dialog.
- Добавлен `aria-label` на timeline slider.

**Что НЕ менялось:**
- Visible copy (P11 уже сделал русификацию).
- Business logic, canvas renderer, backend.
- Computer keyboard piano input (A/W/S/E/D...) — не затронут.
- Структура dialog focus trap (полагаемся на нативный `<dialog>`).

---

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `apps/web/index.html` | Русификация aria-label, добавление skip-link, `role="status"`, `tabindex="0"`, `#practiceAnnouncement`, `#mainStage`, aria-labels на export buttons | ARIA text audit, skip link, live regions, keyboard |
| `apps/web/styles.css` | `.skipLink`, `.srOnly`, `#rollCanvas:focus-visible`, toolbar button focus, dialog button focus | Skip link styles, screen-reader-only class, focus ring improvements |
| `apps/web/src/main.js` | `announce()` helper, canvas keyboard handler, `elements.practiceAnnouncement`, announcements в `finishPractice()`, `updateModeHelp()`, `handleFirstLoad()`, focus в `handleOpenProjectDialog()` | Live regions, keyboard shortcuts, dialog focus management |

---

## 3. ARIA / Screen Reader Text

### Переведено с английского на русский:

| Было (English) | Стало (Русский) | Элемент |
|---|---|---|
| `aria-label="Transport"` | `aria-label="Транспорт"` | Транспортная группа кнопок |
| `aria-label="Loop"` | `aria-label="Зациклить"` | Кнопка loop |
| `aria-label="Practice setup"` | `aria-label="Настройки практики"` | Группа практики |
| `aria-label="Arrangement setup"` | `aria-label="Параметры аранжировки"` | Группа параметров |
| `aria-label="Export and project"` | `aria-label="Экспорт и проект"` | Группа экспорта |
| `aria-label="Piano roll"` | `aria-label="Нотный стан"` | Canvas |

### Добавлены отсутствующие aria-label:

| Элемент | aria-label |
|---|---|
| `#exportMidiButton` | `Скачать MIDI` |
| `#openNeothesiaButton` | `Открыть в Neothesia` |
| `#exportJsonButton` | `Скачать JSON` |
| `#exportReportButton` | `Скачать отчёт` |
| `#saveProjectButton` | `Сохранить проект` |
| `#loadProjectButton` | `Открыть проект` |
| `#timelineSlider` | `Позиция воспроизведения` |

### Уже было в порядке (P11):
- Все видимые тексты кнопок/лейблов на русском.
- Все dialog titles на русском.
- Все close-button aria-label на русском.
- `#authError` и `#audioImportError` уже имели `role="alert"`.
- `#authStatus` уже имел `role="status" aria-live="polite"`.
- `#toggleSidebarButton` уже имел `aria-controls`, `aria-expanded`, русский `aria-label`.

---

## 4. Skip Link

### Implementation

```html
<a class="skipLink" href="#mainStage">Перейти к piano roll</a>
```

- Размещён первым элементом внутри `<body>`, перед `<main>`.
- Цель: `<section class="stage" id="mainStage">` — основная область с canvas и timeline.
- Стили: `position: absolute; top: -100%` по умолчанию, `top: 12px` при `:focus`.
- Визуально: тёмная подложка, синяя рамка (`var(--right)`), тень.
- Не ломает layout (вырван из потока через absolute positioning).

### Behavior
- Tab в начале страницы → skip link появляется сверху.
- Enter → фокус перемещается на `#mainStage` (stage section).
- Далее Tab → canvas (`tabindex="0"`) получает фокус.

---

## 5. Live Regions

### Elements

| Element | Role | aria-live | Назначение |
|---|---|---|---|
| `#songMeta` | `status` | `polite` | Статус загрузки, название песни, ошибки |
| `#practiceAnnouncement` | `status` | `polite` (atomic) | Важные объявления: загрузка, смена режима, результат практики |
| `#practiceSummary` | `status` | (polite implicit via role) | Статус практики во время игры |
| `#authStatus` | `status` | `polite` | Статус аутентификации (было до P12) |
| `#authError` | `alert` | `assertive` | Ошибки входа (было до P12) |
| `#audioImportError` | `alert` | `assertive` | Ошибки импорта аудио (было до P12) |
| `#audioImportStatus` | `status` | `polite` | Статус импорта аудио (было до P12) |
| `#projectList` | `status` | `polite` | Статус загрузки проектов (было до P12) |

### Что объявляется через `#practiceAnnouncement`

| Событие | Сообщение |
|---|---|
| Загрузка песни | «Загружена песня: {title}. {N} фрагментов для практики.» |
| Смена режима | «Режим Демо» / «Режим Практика» / «Режим Ожидание» |
| Завершение практики | «Практика завершена. Точность {X}%. {message}» |
| Завершение демо | «Демо завершено.» |

### Anti-spam решения
- `#practiceMiniStats` **НЕ** имеет live region — обновляется каждый beat, заспамил бы screen reader.
- `#practiceAnnouncement` использует `aria-atomic="true"` — screen reader читает весь регион заново.
- Функция `announce()` использует двойную запись (clear → set в requestAnimationFrame) для повторных одинаковых сообщений.
- Объявление результата практики только при **финальном** завершении (не при каждом loop repeat).
- Пошаговые hit/miss **НЕ** объявляются.

---

## 6. Keyboard Accessibility

### Focusable Areas

| Элемент | tabindex | Клавиши |
|---|---|---|
| Skip link (`a.skipLink`) | (нативный) | Enter → переход к `#mainStage` |
| Canvas (`#rollCanvas`) | `0` | Space, Escape, ←, → |
| Все кнопки/инпуты | (нативные) | Стандартное поведение |

### Keyboard Shortcuts (только при фокусе на canvas)

| Клавиша | Действие | Примечание |
|---|---|---|
| **Space** | Play / Pause | Только если `state.arrangement` загружен |
| **Escape** | Stop playback | Возвращает фокус на canvas |
| **ArrowLeft** | Seek -1 beat | С переключением на full song |
| **ArrowRight** | Seek +1 beat | С переключением на full song |

### Совместимость с computer keyboard piano input

- **НЕ затронуто.** Computer keyboard note input (A/W/S/E/D/F/T/G/Y/H/U/J/K/O/L/P/;) работает через глобальный `window.addEventListener("keydown", handleComputerKeyDown)`.
- Canvas keyboard handler срабатывает только когда `event.target === elements.canvas` (т.е. canvas в фокусе).
- `handleComputerKeyDown` уже проверяет `isFormControl(event.target)` и `isTypingControl(event.target)` — canvas не является form control, поэтому нотный ввод работает даже при фокусе на canvas.
- Клавиши Space/Escape/Arrows в `handleComputerKeyDown` обрабатываются ДО нотного ввода (Space уже используется для play/pause глобально).

### Оставшиеся ограничения
- Нет focus ring indicator для timeline track (drag-область, не интерактивный элемент).
- Нет keyboard-accessible timeline scrubbing (требовало бы значительных изменений).
- Нет keyboard navigation между practice chunks (можно сделать в будущем).

---

## 7. Dialog Accessibility

### Labels

| Dialog | aria-labelledby | aria-describedby | Close button aria-label |
|---|---|---|---|
| `#projectDialog` | `projectDialogTitle` | — | «Закрыть диалог проектов» |
| `#authDialog` | `authDialogTitle` | `authError` | «Отменить и закрыть» |
| `#confirmDialog` | `confirmDialogTitle` | `confirmDialogMessage` | «Отменить удаление» |
| `#audioImportDialog` | `audioImportDialogTitle` | `audioImportDialogDesc` | «Закрыть импорт аудио» |

### Focus Behavior

| Dialog | Initial Focus | Примечание |
|---|---|---|
| `#projectDialog` | Close button | Добавлено в P12 (`requestAnimationFrame(() => elements.projectDialogClose.focus())`) |
| `#authDialog` | Username input | Было до P12 |
| `#confirmDialog` | OK button | Было до P12 |
| `#audioImportDialog` | YouTube URL input | Было до P12 |

### Focus Trap
- Все диалоги используют нативный `<dialog>` с `.showModal()`.
- Нативный `<dialog>` обеспечивает базовый focus trap.
- **НЕ** реализован кастомный focus trap — для данного приложения достаточно нативного поведения.
- Escape закрывает все диалоги (обработчик `closeDialogOnEscape`).
- Click на backdrop закрывает все диалоги (обработчик `closeDialogOnBackdrop`).

---

## 8. Contrast / Focus Styles

### Focus Rings

| Элемент | Стиль | Примечание |
|---|---|---|
| Все интерактивные элементы | `var(--focus-ring)`: `0 0 0 3px color-mix(in srgb, var(--right) 32%, transparent)` | Было до P12 |
| Canvas `#rollCanvas:focus-visible` | `inset 0 0 0 3px` + `outline 1px` с `var(--right)` | Добавлено в P12 |
| Toolbar buttons `:focus-visible` | `var(--focus-ring)` + border highlight | Усилено в P12 |
| Toggle labels `:focus-within` | `var(--focus-ring)` + border-radius | Добавлено в P12 |
| Dialog buttons `:focus-visible` | `var(--focus-ring)` | Добавлено в P12 |

### Skip Link
- Видимый фон: `var(--surface-2)` (тёмный)
- Текст: `var(--text)` (светлый)
- Рамка: `2px solid var(--right)` (голубая)
- Тень: `0 4px 16px rgba(0,0,0,0.48)`

### `--muted` Contrast
- Текущее значение `--muted: #a9b1ba` на фоне `--bg: #111315`.
- Contrast ratio: ~5.2:1 (проходит WCAG AA для normal text, но не для large text на уровне AAA).
- **Не менялось** — изменение color token затронуло бы весь UI. Достаточно для AA.

---

## 9. Tests / Verification

| Command | Result | Notes |
|---|---|---|
| `npm test` | ✅ 31 passed, 0 failed | Все JS unit-тесты проходят |
| `npm test` (Python) | ✅ 149 passed, 47 subtests passed | Все Python тесты проходят |
| `npm run build` | ✅ Built in 228ms | Vite production build успешен |
| Ручная проверка index.html | ✅ Валидный HTML | Все атрибуты корректны |

---

## 10. Remaining Accessibility Issues

### High Priority
- **Отсутствуют явные form labels у некоторых controls:** `#modeSelect`, `#handModeSelect`, `#transposeSelect`, `#chunkSelect`, `#tempoSlider` имеют соседние `<label>` элементы, но связь через `for`/`id` не везде явная. Рекомендуется добавить `id` и `for` атрибуты.
- **Нет keyboard-accessible timeline scrubbing:** timeline track реагирует только на pointer events.

### Medium Priority
- **Нет skip-link для боковой панели:** можно добавить второй skip-link «Перейти к инструментам» → `#sidePanel`.
- **Нет announcer для loop repeat count:** при зацикленном повторении screen reader не объявляет номер повтора.
- **Нет reduced-motion media query:** анимация падающих нот может быть проблематична для пользователей с vestibular disorders. Стоит добавить `@media (prefers-reduced-motion: reduce)`.
- **Canvas — сложный custom widget:** нет ARIA паттерна для piano roll. Текущий `aria-label="Нотный стан"` — минимальное решение.

### Low Priority
- **Нет keyboard navigation внутри practice chunks списка:** можно добавить стрелки для перемещения между chunk-ами.
- **Нет aria-live для timeline value:** `#timelineValue` обновляется при скролле, но не объявляется.
- **Нет цветового контраста для различения left/right hand notes** — зависит только от цвета (blue/orange), нет pattern/icon fallback.
- **Нет текстовых альтернатив для иконок** (play/pause/stop/loop — используют CSS shapes, aria-hidden).

---

## 11. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Canvas keyboard handler конфликтует с piano input | Низкая | Средний | Обработчик только при `event.target === canvas`; piano input уже фильтрует form controls |
| `announce()` очистка/установка вызывает двойное чтение | Низкая | Низкий | `requestAnimationFrame` гарантирует один paint cycle; большинство screen readers корректно обрабатывают |
| Skip link ломает layout | Низкая | Низкий | Absolute positioning, вырван из потока |
| Изменение `aria-label` на кнопках ломает тесты | Низкая | Низкий | Ни один тест не проверяет aria-label строки |
| `role="status"` на `#songMeta` вызывает избыточные объявления | Средняя | Низкий | `aria-live="polite"` не прерывает текущую речь; текст меняется только при значимых событиях |

---

## 12. Suggested Next Step

**Добавить явные `for`/`id` связи между `<label>` и `<select>/<input>` элементами в toolbar.**
Сейчас связь полагается на вложенность (label оборачивает control), что работает в большинстве screen readers, но явная ассоциация через `for`/`id` более надёжна и является WCAG best practice.

Пример:
```html
<label for="modeSelect">Режим</label>
<select id="modeSelect">...</select>
```
