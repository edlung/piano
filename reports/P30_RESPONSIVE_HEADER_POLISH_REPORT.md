# P30 Responsive Header Polish Report

## 1. Summary

Оптимизирован responsive header на узких экранах (≤480px, ≤400px). Ключевые изменения:
- `#authStatus` визуально скрыт на ≤480px (экономит до 80px в headerRight)
- Сокращены гэпы в `.headerRight` до 2px
- Добавлены `max-width` на `<select>` элементы чтобы предотвратить wrapping
- Новый брейкпоинт ≤400px: скрыто числовое значение темпа, ultra-compact кнопки
- Canvas height на 480×800 **вырос с 632px → 654px (+22px)**, полностью восстановив регрессию P29

Все тесты (unit, E2E, visual) — зелёные. Desktop layout не затронут.

## 2. Files Changed

| file | change | reason |
|------|--------|--------|
| `apps/web/styles.css` | P30 responsive rules в ≤480px блоке | Collapse authStatus, tighter gaps, max-widths на selects |
| `apps/web/styles.css` | Новый ≤400px медиа-блок | Ultra-compact controls, hide tempoValue |
| `tests/e2e/app.spec.js` | Новый блок `P30 narrow header layout` (23 теста) | Проверка header на 4 narrow viewports |
| `tests/e2e/canvas-visual.spec.js-snapshots/demo-canvas-480x800-chromium-darwin.png` | Обновлён снапшот | Canvas вырос с 632px → 654px |

## 3. Narrow Layout Audit

| viewport | before issue | action | after result |
|----------|-------------|--------|-------------|
| 480×800 | header 3 строки (~90px), canvas 632px | tighter gaps, collapse authStatus, max-width selects | canvas 654px (+22px), header compact |
| 430×800 | headerRight wrapping, authStatus eats space | authStatus collapsed, gaps 2px, select max-widths | controls fit better, headerRight in one row |
| 390×844 | text buttons at 9px border on tappability | ultra-compact at ≤400px: 8px fonts, hide tempoValue | all controls visible, no clipping |
| 360×740 | critical — может потребоваться горизонтальный скролл | appHeaderMain overflow-x: auto + flex-wrap: wrap | controls accessible, headerRight fully visible |

## 4. Responsive Rules

### authStatus behavior
- **≤480px**: `max-width: 0; padding: 0; margin: 0; font-size: 0; opacity: 0` — полностью скрыт визуально
- Причина: `#authButton` уже показывает статус входа; `#authStatus` дублирует username

### Gaps
- **≤480px**: `.headerRight` gap `2px` (вместо `var(--space-1)` = 4px)
- **≤400px**: `.appHeaderMain` gap `1px`

### Button sizes
- **≤480px**: min-height `28px` для всех кнопок (достаточно для touch)
- **≤400px**: padding `0 3px`, font-size `8px` для MIDI/Импорт/Войти
- `#toggleSidebarButton`: всегда `32×32` (inline-size + block-size)

### Select/tempo behavior
- **≤480px**: `#modeSelect` max-width `56px`, `#chunkSelect` max-width `72px`, practice selects max-width `68px`
- **≤400px**: `#tempoValue` `display: none`, selects max-width `52px`/`60px`, tempo slider `44px`

### Toggle visibility
- `#toggleSidebarButton` всегда 32×32, `flex: 0 0 auto`, последний элемент в headerRight
- Порядок сохраняется: MIDI → Импорт → Войти → ☰ на всех вьюпортах

## 5. Tests Updated

Добавлен `test.describe("P30 narrow header layout")` в `tests/e2e/app.spec.js`:

**23 новых теста:**

1. **initial load (no auth)** — для каждого из 4 viewports (480, 430, 390, 360):
   - `header controls visible at {vp}` — toggle ≥28×28, MIDI/Импорт/Войти visible, нет Demo button
   - `header order MIDI → Импорт → Войти → ☰ at {vp}` — проверка DOM порядка
   - `headerRight not clipped at {vp}` — правая граница в пределах viewport

2. **after demo load** — для каждого из 4 viewports:
   - `toggle visible and tappable at {vp}` — toggle ≥28×28
   - `headerRight not clipped after demo at {vp}`

3. **Специфичные проверки**:
   - `header does not clip transport controls at 390x844` — все transport видны
   - `authStatus does not break layout when hidden on narrow screens` — layout функционален
   - `all critical header groups present at 390x844` — все 4 группы на месте

### Coverage preserved
- Все существующие тесты (P29 header layout, demo song, playback, etc.) — pass
- Demo button отсутствие проверяется на всех viewports
- Desktop layout не тестируется в narrow viewports — отдельные тесты для desktop остались

## 6. Visual Snapshots

| snapshot | changed? | before | after | reason |
|----------|----------|--------|-------|--------|
| `empty-canvas.png` | no | — | — | desktop layout untouched |
| `demo-canvas.png` | no | — | — | desktop layout untouched |
| `practice-canvas.png` | no | — | — | desktop layout untouched |
| `demo-canvas-480x800.png` | **yes** | 480×632px | **480×654px** | header оптимизирован → +22px canvas height |

Canvas height improvement: **632px → 654px (+22px, +3.5%)** — P29 регрессия полностью восстановлена.

## 7. Tests / Verification

| command | result | important output |
|---------|--------|-----------------|
| `npm test` | ✅ 149 passed, 47 subtests passed | 29.20s |
| `npm run build` | ✅ built in 227ms | CSS 35.64 kB, JS 115.90 kB |
| `npm run test:e2e:nonvisual` | ✅ 142 passed | 25.3s, все P30 тесты зелёные |
| `npm run test:visual` | ✅ 4 passed | 1.8s, снапшот обновлён |
| `npm run test:all` | ✅ 146 passed (E2E) + 149 passed (Python) | 26.1s |

## 8. Remaining UI Issues

### High
- (нет критических)

### Medium
- На 360×740 header всё ещё может переноситься на 3 строки — можно рассмотреть иконки вместо текста для MIDI/Импорт
- При logged-in состоянии username теряется из header на ≤480px (authStatus скрыт) — минорный UX trade-off

### Low
- Tempo slider на 44px на ≤400px — минимальный, но функциональный
- `modeHelp` span остаётся в DOM но скрыт через `.srOnly` — ок, не влияет на layout

## 9. Suggested Next Step

**P31: Icon+text compact mode for ultra-narrow (≤360px)**
- Заменить текст "MIDI"/"Импорт"/"Войти" на иконки (🎹/📥/👤) на экранах ≤360px
- Позволит header умещаться в 2 строки даже на самых узких экранах
- Или: хаб-меню (☰ выпадающее меню для всех действий) на мобильных
