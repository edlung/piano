# P14 Progress-First UX Report

## 1. Summary

Добавлены четыре UI-улучшения, делающие прогресс по фрагментам видимым в основном интерфейсе без открытия sidebar:

1. **Визуальные индикаторы прогресса на timeline chunks** — цветовая кодировка состояния каждого фрагмента (mastered/good/needs-practice/unseen) с aria-метками.
2. **Session summary banner** — после завершения practice/wait попытки показывается баннер с точностью, попаданиями/промахами/лишними и рекомендацией.
3. **Next recommended chunk hint** — подсказка с рекомендованным следующим фрагментом и кнопкой «Перейти».
4. **Mini stats progress** — в оверлее `#practiceMiniStats` добавлено поле «Прогресс: M/N».

Все изменения additive и не затрагивают scoring/business logic, data model и backend.

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `apps/web/src/progress-store.js` | Добавлены `chunkProgressState()`, `chunkProgressMeta()`, `sessionRecommendation()` | Pure helper functions for state classification and UI labels |
| `apps/web/src/main.js` | Импорт новых helpers; element refs; event listeners; `renderTimelineChunks()` расширен; `finishPractice()` расширен; добавлены `showSessionSummary()`, `dismissSessionSummary()`, `updateNextRecommendedChunk()`, `selectNextRecommendedChunk()`; `updateMiniStats()` расширен; `updateTutorUi()` вызывает `updateNextRecommendedChunk()` | UI integration для всех P14-фич |
| `apps/web/index.html` | Добавлены `#sessionSummaryBanner`, `#nextRecommendedChunk`, `#miniProgress` | Новые DOM-элементы для session summary, next chunk hint и mini progress |
| `apps/web/styles.css` | Добавлены стили для `.tl-chunk--mastered`, `.tl-chunk--good`, `.tl-chunk--needs-practice`, `.sessionSummaryBanner`, `.nextRecommendedChunk`, `.miniStatProgress`, `.sessionSummaryBanner--visible` | Visual design tokens consistent with existing theme |
| `tests/p14-progress-first-ux.test.js` | Новый файл с 20+ unit-тестами | Test coverage для `chunkProgressState`, `chunkProgressMeta`, `sessionRecommendation` |

## 3. Existing Progress Data Audit

### Data Source
- **`apps/web/src/progress-store.js`** — центральный модуль для работы с прогрессом.
- Прогресс хранится в `localStorage` с префиксом `piano-progress:`.
- Ключ формируется через `makeProgressKey(song, arrangement)` → `{songTitle}:{level}:{leftHandStyle}`.

### Mastery Rules
```js
const MASTERED_ACCURACY = 90;
const MASTERED_TEMPO = 70;
// mastered = bestAccuracy >= 90 && bestTempoPercent >= 70
```

### Chunk Progress State Mapping (P14)
| State | Condition | Visual |
|---|---|---|
| `mastered` | `chunk.mastered === true` | Green left border + tint |
| `good` | `bestAccuracy >= 65` && `!mastered` | Light green border |
| `needs-practice` | `bestAccuracy < 65` && `!mastered` | Red/orange border |
| `unseen` | `attempts === 0` or no entry | Default even/odd styling |

### localStorage Keying
- Prefix: `piano-progress:`
- Key format: `{songTitle}:{arrangementLevel}:{leftHandStyle}`
- Example: `my-song:beginner:root_notes`

### Tutor Recommendation Reuse
- **`tutor.js` → `nextTutorChunk(chunks, progress)`** — возвращает первый неосвоенный chunk, отсортированный по priority.
- Алгоритм priority: unplayed=70, mastered=0, low accuracy=100, medium=90, ok=75.
- P14 использует `nextTutorChunk()` без изменений для `updateNextRecommendedChunk()`.

## 4. Timeline Progress Indicators

### Visual States
- `.tl-chunk--mastered` — зелёная левая граница (3px, 72% opacity) + лёгкий зелёный фон
- `.tl-chunk--good` — светло-зелёная левая граница (48% opacity)
- `.tl-chunk--needs-practice` — красно-оранжевая левая граница (64% opacity) + лёгкий красный фон
- `.tl-chunk--unseen` — без дополнительных индикаторов, стандартная even/odd стилизация

### Label/Aria/Title
Каждый chunk band получает:
- `title` атрибут: `Фрагмент «{имя}»: освоен (92%)` и т.д.
- `aria-label` с тем же текстом

### Interaction Compatibility
- Click/drag behavior timeline не затронут — индикаторы только визуальные.
- Selection rendering не затронут.
- `renderTimelineChunks()` расширен через включение progress fingerprint в cache key для автоматического перерендера при изменении прогресса.

## 5. Session Summary

### When Shown
- Только после practice/wait попыток (НЕ после Demo).
- Только на финальной итерации цикла (не спамит при loop repeat).
- Auto-hide через 12 секунд.
- Dismissible по клику на ×.
- Баннер скрывается при переходе к следующему рекомендованному фрагменту.

### Content
```
П:{hits} М:{misses} Л:{extras} · {accuracy}% · Темп {tempo}% — {recommendation}
```
Пример: `П:8 М:2 Л:1 · 80% · Темп 65% — Хорошо! Попробуйте «Куплет» быстрее или чище.`

### Recommendation Logic (`sessionRecommendation()`)
| Accuracy | Extras | Level | Text |
|---|---|---|---|
| < 65% | any | `repeat` | «Повторите «{name}» медленнее и чище.» |
| < 85% или > 5 extras | any | `faster` | «Хорошо! Попробуйте «{name}» быстрее или чище.» |
| ≥ 85% и ≤ 5 extras | ≤ 5 | `next` | «Отлично — переходите к следующему фрагменту.» |

### Accessibility
- `role="status"` + `aria-live="polite"` на баннере
- Кнопка закрытия с `aria-label="Закрыть итог практики"`
- Фокус-стили на кнопке закрытия

## 6. Next Recommended Chunk

### Algorithm
Использует существующий `nextTutorChunk()` из `tutor.js`:
- Возвращает первый неосвоенный chunk с наивысшим priority.
- Если все освоены — хинт скрывается.

### UI
- Позиция: правый нижний угол stage, над клавиатурой.
- Формат: `Следующий фрагмент: {имя}` + кнопка `Перейти`.
- Стиль: полупрозрачный фон с синей (--right) границей.

### Click Behavior
Клик на «Перейти»:
1. Выбирает рекомендованный chunk в `chunkSelect`
2. Обновляет `beatAtStart`
3. Скрывает session summary (если видим)
4. Обновляет harmony/progress/mini-stats
5. Анонсирует переход через `announce()`

### Edge Cases
- Все chunks освоены → хинт скрыт.
- Нет arrangement → хинт скрыт.
- `nextTutorChunk` возвращает null → хинт скрыт.
- После перехода хинт обновляется (показывает следующий неосвоенный).

## 7. Mini Stats Integration

В `#practiceMiniStats` добавлено поле:

```
<span class="miniStat miniStatProgress" id="miniProgress">Прогресс: 3/8</span>
```

- Использует `summarizeProgress()` для получения `mastered/total`.
- Стиль: зелёный цвет (`--good`), `font-weight: 600`.
- Отображается всегда, когда есть arrangement (и в demo, и в practice режимах).
- На узких экранах остаётся компактным (inline, tabular-nums).

## 8. Tests / Verification

| Command | Result | Notes |
|---|---|---|
| `node tests/p14-progress-first-ux.test.js` | ✅ PASS | 20+ assertions across 3 test groups |
| `npm test` (JS + Python) | ✅ 32 JS + 149 Python passed | Все существующие тесты проходят |
| `npm run build` | ✅ Built in 227ms | CSS 32kB, JS 140kB (gzip 43kB) |

### Test Coverage
- `chunkProgressState()` — 10 assertions: all 4 states, edge cases (null, undefined, boundary values)
- `chunkProgressMeta()` — 12 assertions: labels, titles, state mapping for all 4 states + missing chunk
- `sessionRecommendation()` — 12 assertions: repeat/faster/next levels, edge cases (sparse input, boundaries at 65, 85, extras at 5/6)

## 9. Remaining UI Issues

### High
- Нет индикатора прогресса на мобильных/очень узких экранах (`miniStatProgress` может быть скрыт)
- Session summary может перекрывать клавиатуру на очень маленьких экранах

### Medium
- Next recommended chunk не обновляется автоматически при изменении выбранного chunk'а вручную (только после finishPractice или updateUi)
- Нет анимации появления/скрытия для next recommended chunk hint

### Low
- Timeline chunk bands не показывают прогресс в тултипе при наведении на конкретный chunk (только через title атрибут)
- Нет возможности отключить session summary через настройки
- Progress fingerprint в `renderTimelineChunks()` пересчитывает все chunk'и на каждом кадре (мелкая оптимизация)

## 10. Risks

- **Нулевой риск для data model**: Все изменения — pure UI helpers, не меняют структуру progress или scoring.
- **Нулевой риск для backend**: Ни один backend-файл не тронут.
- **Минимальный риск для canvas renderer**: `renderTimelineChunks()` расширен аддитивно, логика кэширования усилена (добавлен progress fingerprint).
- **Минимальный риск для a11y**: Все новые элементы имеют aria-метки, `role="status"`, `aria-live`.
- **CSS specificity**: Использованы классы с префиксом `tl-chunk--` и `sessionSummary` чтобы избежать конфликтов с существующими стилями.

## 11. Suggested Next Step

**P15: Practice Streak & Motivation**
Добавить streak-счётчик (дней подряд с практикой), daily goal и визуальную мотивацию (progress bar песни), используя существующий `localStorage` прогресс и даты попыток в `chunk.history[].at`. Без изменения backend.
