# P25 Header & Overlay Cleanup Report

## 1. Summary

Убраны три плавающих UI-элемента (NextStepHint, NextRecommendedChunk, miniProgress) и исправлена видимость кнопки переключения sidebar после загрузки песни.

**Убрано:**
- `#nextStepHint` — подсказка «Готово. Нажмите ▶ Demo...»
- `#nextRecommendedChunk` — плавающий блок «Следующий фрагмент / Перейти»
- `#miniProgress` — поле прогресса в mini stats overlay

**Исправлено:**
- `#toggleSidebarButton` теперь остаётся видимым внутри viewport после загрузки Demo/MIDI
- Header right group закреплён через `position: sticky; right: 0`
- Song title и meta корректно обрезаются через `text-overflow: ellipsis`

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Удалены `#nextStepHint`, `#nextRecommendedChunk`, `#miniProgress` | Убраны лишние floating UI элементы |
| `apps/web/styles.css` | `.headerRight` — `position: sticky; right: 0; z-index: 2; background` | Фикс clipping sidebar toggle |
| `apps/web/styles.css` | `.headerSong` — `min-width: 0` (was `140px`) | Позволяет song title/meta сжиматься |
| `apps/web/styles.css` | `.headerTitle` — добавлен `overflow: hidden; text-overflow: ellipsis` | Truncation длинных названий |
| `apps/web/styles.css` | `.headerSong #songMeta` — `max-width: 100%` (was `280px`) | Адаптивная ширина meta |
| `apps/web/styles.css` | Удалены `.nextStepHint`, `.nextStepHintText`, `.nextStepHintClose`, `@keyframes hintFadeIn` | CSS cleanup |
| `apps/web/styles.css` | Удалены `.nextRecommendedChunk`, `.nextRecommendedChunkLabel`, `.nextRecommendedChunkGo` | CSS cleanup |
| `apps/web/styles.css` | Удалён `.miniStatProgress` | CSS cleanup |
| `apps/web/styles.css` | Удалены responsive-правила для `.nextStepHint`, `.nextRecommendedChunk`, `#miniProgress` | CSS cleanup |
| `apps/web/styles.css` | Удалён `.nextStepHintClose:focus-visible` из focus-ring правила | CSS cleanup |
| `apps/web/src/main.js` | Удалены element refs: `nextStepHint`, `nextStepHintClose`, `nextRecommendedChunk*`, `miniProgress` | Dead references |
| `apps/web/src/main.js` | Удалён `state.nextStepHintShown` | Dead state |
| `apps/web/src/main.js` | Удалены функции: `showNextStepHint()`, `dismissNextStepHint()`, `updateNextRecommendedChunk()`, `selectNextRecommendedChunk()` | Dead code |
| `apps/web/src/main.js` | Удалены event listeners для `nextStepHintClose`, `nextRecommendedChunkGo` | Dead listeners |
| `apps/web/src/main.js` | Убраны вызовы: `showNextStepHint()` из `handleFirstLoad()`, `dismissNextStepHint()` из `startPlayback()`, `updateNextRecommendedChunk()` из `updateTutorUi()` и `finishPractice()` | Dead calls |
| `apps/web/src/main.js` | Убран `summarizeProgress()` вызов и `elements.miniProgress` update из `updateMiniStats()` | Убран progress из mini stats |
| `tests/e2e/ui-smoke.spec.js` | Удалена секция "Next-step hint" (3 теста), добавлена секция "Sidebar toggle" (6 тестов) | Test coverage update |
| `tests/p9-practice-first-ux.test.js` | Убраны `nextStepHintShown` assertions, orphaned comments cleaned | Test cleanup |
| `tests/e2e/canvas-visual.spec.js-snapshots/` | Обновлён `demo-canvas-480x800-chromium-darwin.png` | Canvas height изменился (больше места без overlays) |

## 3. Sidebar Toggle After Load Fix

### Root cause
`.appHeaderMain` имеет `overflow-x: auto` и `flex-wrap: nowrap`. После загрузки песни `#songMeta` получает длинный текст, группа `.headerSong` (flex: 1 1 auto) расширяется и выталкивает `.headerRight` за пределы видимой области — кнопка `#toggleSidebarButton` скрывается за горизонтальным скроллом.

### CSS/DOM fix
1. `.headerRight` — добавлен `position: sticky; right: 0; background: var(--surface-3); z-index: 2; padding-right: var(--space-3)` — группа прилипает к правому краю при скролле.
2. `.headerSong` — `min-width: 0` (was `140px`) — позволяет flex-элементу сжиматься меньше контента.
3. `.headerTitle` — добавлен `overflow: hidden; text-overflow: ellipsis` — длинные названия обрезаются.
4. `.headerSong #songMeta` — `max-width: 100%` (was `280px`) — адаптивная ширина.

### Before/after behavior
- **Before:** После загрузки Demo sidebar auto-expand, `#songMeta` показывает длинный текст, `.headerRight` уходит в overflow, кнопка toggle не видна.
- **After:** Кнопка toggle всегда видна в правом краю header, даже при скролле. Заголовок и meta обрезаются эллипсисом при нехватке места.

### Viewport verification
- E2E тест `sidebar toggle remains visible after demo load` проверяет:
  - `#toggleSidebarButton` visible после загрузки Demo
  - Bounding box правый край в пределах viewport
  - Размеры ≥ 28×28px

## 4. Removed NextStepHint

### DOM removed
```html
<div id="nextStepHint" class="nextStepHint" hidden>
  <span class="nextStepHintText">...</span>
  <button id="nextStepHintClose">×</button>
</div>
```

### JS removed
- `elements.nextStepHint`, `elements.nextStepHintClose`
- `state.nextStepHintShown`
- `showNextStepHint()` — проверяла `state.nextStepHintShown`, показывала hint
- `dismissNextStepHint()` — скрывала hint
- Event listener: `elements.nextStepHintClose.addEventListener("click", dismissNextStepHint)`
- Call from `handleFirstLoad()`: `showNextStepHint()`
- Call from `startPlayback()`: `dismissNextStepHint()`

### Tests updated
- `tests/e2e/ui-smoke.spec.js`: удалены 3 теста next-step hint, добавлен тест `no NextStepHint element exists after demo load`
- `tests/p9-practice-first-ux.test.js`: удалены `nextStepHintShown` assertions

### Replacement announcements
- `announce()` вызов в `handleFirstLoad()` остаётся — объявляет «Загружена песня: ... N фрагментов для практики»
- `announce()` вызов в `finishPractice()` остаётся — объявляет «Практика завершена. Точность X%...»

## 5. Removed Next Recommended Chunk

### DOM removed
```html
<div id="nextRecommendedChunk" class="nextRecommendedChunk" hidden>
  <span id="nextRecommendedChunkLabel">Следующий фрагмент: -</span>
  <button id="nextRecommendedChunkGo">Перейти</button>
</div>
```

### JS removed
- `elements.nextRecommendedChunk`, `elements.nextRecommendedChunkLabel`, `elements.nextRecommendedChunkGo`
- `updateNextRecommendedChunk()` — обновляла floating hint из `nextTutorChunk()`
- `selectNextRecommendedChunk()` — переходила к рекомендованному фрагменту
- Event listener: `elements.nextRecommendedChunkGo.addEventListener("click", ...)`
- Calls from `updateTutorUi()` and `finishPractice()`

### Tutor/progress logic preserved
- `nextTutorChunk()` — **не тронут**, используется в `updateTutorUi()` для sidebar tutor message и `focusChunk`
- `tutorMessage()` — **не тронут**
- `tutorExercises()` — **не тронут**
- `sessionRecommendation()` — **не тронут**, используется в `showSessionSummary()`
- `summarizeProgress()` — **не тронут**, используется в `updateProgressUi()`

### Tests updated
- `tests/e2e/ui-smoke.spec.js`: добавлен тест `no next recommended chunk floating block`
- `tests/p14-progress-first-ux.test.js`: **не изменён** — тестирует чистые helper-функции без DOM

## 6. Mini Stats Progress Removal

### Field removed
```html
<span class="miniStat miniStatProgress" id="miniProgress">0/0</span>
```

### updateMiniStats changes
Убран блок:
```js
const chunks = state.arrangement?.practiceChunks ?? [];
const progressSummary = summarizeProgress(state.progress, chunks);
elements.miniProgress.textContent = `Прогресс: ${progressSummary.mastered}/${progressSummary.total}`;
```

### Mini stats now shows
- Mode (Демо/Практика/Ожидание)
- Tempo (100%)
- Chunk name
- Accuracy
- Hits / Misses / Extras

### Progress retained elsewhere
- Sidebar «Прогресс»: `#masteredCount`, `#attemptCount`, `#bestChunkValue`, `#lastTempoValue`
- Timeline chunk bands: `tl-chunk--mastered`, `tl-chunk--good`, `tl-chunk--needs-practice`
- `summarizeProgress()` helper: используется в `updateProgressUi()`

## 7. CSS Cleanup

Удалённые CSS-блоки:
- `.nextStepHint` (flex container, border, background, animation)
- `.nextStepHint[hidden]`
- `@keyframes hintFadeIn` (opacity/transform animation)
- `.nextStepHintText` (flex: 1, min-width: 0)
- `.nextStepHintClose` (кнопка закрытия 28×28)
- `.nextStepHintClose:hover`
- `.nextRecommendedChunk` (absolute positioned, backdrop-filter)
- `.nextRecommendedChunk[hidden]`
- `.nextRecommendedChunkLabel`
- `.nextRecommendedChunkGo` (кнопка «Перейти» с hover/focus/disabled)
- `.miniStatProgress` (color + font-weight)
- `.nextStepHintClose:focus-visible` (из комбинированного focus-ring правила)
- Responsive: `.nextRecommendedChunk`, `.stage--summary-visible .nextRecommendedChunk`, `.nextStepHint` (960px, 640px, 480px)
- Responsive: `.miniStat[id="miniProgress"]` (480px hide rule)
- Reduced motion: `.nextStepHint { animation: none }`

Сохранённые CSS-блоки:
- `.practiceMiniStats` и `.miniStat` — оверлей остаётся
- `.sessionSummaryBanner` — session summary остаётся
- `.tl-chunk--*` — timeline progress indicators остаются
- `.headerRight` — улучшен (sticky)

## 8. Tests / Verification

| Command | Result | Notes |
|---------|--------|-------|
| `npm test` | 33 JS + 149 Python passed, 0 failed | Все unit-тесты зелёные |
| `npm run build` | Success | Vite build без ошибок |
| `npm run test:e2e` | 112 passed, 0 failed | Все E2E тесты зелёные |
| `npm run test:visual` | 4 passed, 0 failed | Визуальные снепшоты совпадают |

### New E2E assertions added (ui-smoke.spec.js):
- `sidebar toggle visible before song load` — проверяет размеры ≥28×28
- `sidebar toggle remains visible after demo load` — проверяет bounding box в пределах viewport
- `sidebar toggle icon changes after demo load` — иконка ☰ → ✕
- `no NextStepHint element exists after demo load` — `#nextStepHint` not attached
- `no next recommended chunk floating block` — `#nextRecommendedChunk` not attached
- `mini stats does not include progress field` — `#miniProgress` not attached

## 9. Visual Snapshots

| Snapshot | Status | Reason |
|----------|--------|--------|
| `demo-loaded-canvas` | Unchanged | Canvas renderer не менялся |
| `practice-mode-canvas` | Unchanged | Canvas renderer не менялся |
| `demo-canvas-480x800` | **Updated** | Canvas height вырос с 380px до 422px — удаление NextStepHint освободило ~42px вертикального пространства в stage |

Изменение снепшота ожидаемое и приемлемое — убранные floating UI элементы больше не занимают место над canvas.

## 10. Remaining UI Issues

### High
- Нет высокоприоритетных проблем.

### Medium
- Session summary banner (`#sessionSummaryBanner`) остаётся в DOM и JS — можно рассмотреть упрощение в будущем, но сейчас не мешает.
- `stage--summary-visible` класс всё ещё устанавливается/снимается в JS, но больше не используется в CSS — можно убрать при следующем рефакторинге.

### Low
- `dismissSessionSummary()` и `showSessionSummary()` используют `#mainStage.classList` для `stage--summary-visible` — класс-призрак, не влияет на вёрстку.

## 11. Suggested Next Step

**P26: Practice Flow Polish** — улучшить UX практики после очистки UI:
- Упростить session summary (меньше текста, авто-скрытие)
- Добавить визуальную обратную связь при переключении chunk'ов
- Оптимизировать tutor message в sidebar для лучшей читаемости
