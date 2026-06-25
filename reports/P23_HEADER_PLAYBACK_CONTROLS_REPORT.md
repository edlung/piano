# P23 Header Playback Controls Report

## 1. Summary

Возвращены элементы управления **Loop / Отсчёт / Метроном** в компактный header рядом с Play / Stop. Элемент `#modeHelp` сделан screen-reader-only для освобождения места. Дубликаты удалены из sidebar, секция переименована в «Руки и транспозиция». Header сохранил компактность ~44–52px. Все тесты зелёные.

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Добавлены `#loopSelect`, `#countInToggle`, `#metronomeToggle` в `headerTransport` после Play/Stop | Возврат playback controls в header |
| `apps/web/index.html` | `#modeHelp` — добавлен класс `srOnly` и `aria-live="polite"` | Скрыть визуально, сохранить для accessibility |
| `apps/web/index.html` | Удалены `#loopSelect`, `#countInToggle`, `#metronomeToggle` из sidebar секции «Параметры» | Убрать дубликаты |
| `apps/web/index.html` | Секция sidebar переименована: «Параметры» → «Руки и транспозиция» | Отражает оставшиеся controls (handMode, transpose) |
| `apps/web/styles.css` | Добавлены стили `.transportLabel`, `.headerTransport .toggle`, `.headerTransport #loopSelect` | Компактные toggle/button стили в header |
| `apps/web/styles.css` | Удалено `display: none` для `.modeHelp` на <=640px | srOnly теперь обрабатывает скрытие |
| `apps/web/styles.css` | Добавлены responsive-правила для transport controls на <=640px и <=480px | Сохранить tappability на узких экранах |

## 3. Header Changes

### Controls returned to header

```html
<div class="headerGroup headerTransport">
  Play ▶
  Stop ■
  Loop ↺ Зациклить
  ☑ Отсчёт
  ☑ Метроном
</div>
```

### Final header structure

```
[Piano Trainer | songMeta] [Демо MIDI Аудио] [▶ ■ ↺Зациклить ☑Отсчёт ☑Метроном] [Mode Tempo Chunk] [Войти ☰]
```

### Desktop height estimate

- `min-height: 42px` (`.appHeaderMain`)
- Padding: `4px` top + `4px` bottom = `8px`
- Border-bottom: `2px`
- **Total: ~50px** (в пределах цели 44–56px)

## 4. Mode Help Treatment

**Решение**: `#modeHelp` сделан screen-reader-only (класс `srOnly` + `aria-live="polite"`).

- Элемент остаётся в DOM flow headerPractice
- `.srOnly` позиционирует его вне видимого потока (position:absolute, 1px×1px)
- `updateModeHelp()` продолжает писать текст в `#modeHelp`
- `aria-live="polite"` обеспечивает зачитывание screen reader'ом при смене режима
- `announce()` в `updateModeHelp()` продолжает работать через отдельный live-region `#practiceAnnouncement`
- JS-ссылки не затронуты
- На <=640px больше не скрывается через `display:none` — srOnly достаточно

## 5. Sidebar Changes

### Controls removed from sidebar

- `#loopSelect` — удалён
- `#countInToggle` — удалён
- `#metronomeToggle` — удалён

### Remaining setup controls

- `#handModeSelect` — выбор руки (Обе / Правая / Левая)
- `#transposeSelect` — транспонирование (Авто / Исход. / ±5 полутонов)

### Section naming

- Было: «Параметры»
- Стало: «Руки и транспозиция»

Секция file/export/project sections — без изменений (как в P22).

## 6. UI/UX Rationale

**Почему Loop / Count-in / Metronome должны быть рядом с Play / Stop:**

1. **Частота использования**: loop/metronome/count-in включаются пользователем непосредственно перед запуском воспроизведения — естественно иметь их в одной визуальной группе с Play/Stop.
2. **Playback flow**: пользователь выбирает chunk → включает loop/metronome → нажимает Play. Размещение controls рядом сокращает Fitts' distance.
3. **Гармоничность**: визуально эти controls являются частью transport-группы, а не setup-параметров в sidebar.
4. **Быстрый доступ**: не нужно раскрывать sidebar для включения метронома или зацикливания.
5. **Место в header**: после скрытия `#modeHelp` освободилось достаточно места для трёх компактных controls.

## 7. Responsive Behavior

### Desktop (>960px)

- Header: одна строка, ~50px высота
- Transport controls: полные labels «Зациклить», «Отсчёт», «Метроном»
- Все 5 transport controls в одной группе без переноса

### <=960px

- Header переносится на несколько строк при необходимости
- Transport группа остаётся вместе
- `headerTransport` может горизонтально скроллиться при переполнении

### <=640px

- Transport controls: уменьшенные шрифты (10px), компактные отступы
- `min-height` toggle/button: 30px
- Checkbox: 13×13px

### <=480px

- Transport controls: минимальные шрифты (9px)
- `min-height` toggle/button: 28px
- Checkbox: 12×12px
- Controls остаются tappable
- Header `min-height`: 36px (~40px total с padding/border)

## 8. Tests / Verification

| Command | Result | Important Output |
|---------|--------|------------------|
| `npm run build` | ✅ PASS | 38 modules, built in 265ms |
| `npm test` | ✅ 33/33 JS + 149/149 Python | All unit tests green |
| `npm run test:e2e` | ✅ 109/109 passed | 25.8s, no failures |
| `npm run test:visual` | ✅ 4/4 passed | No snapshot changes |

### No duplicate IDs

Проверено: `#loopSelect`, `#countInToggle`, `#metronomeToggle` встречаются ровно по одному разу в DOM.

### E2E tests — zero changes needed

E2E тесты ссылаются на controls по ID (`#loopSelect`, `#countInToggle`, `#metronomeToggle`), а не по их расположению в DOM. После перемещения controls из sidebar в header тесты продолжают работать без изменений.

## 9. Visual Snapshots

| Snapshot | Changed? | Reason |
|----------|----------|--------|
| `empty-canvas.png` | No | Header change не влияет на canvas |
| `demo-canvas.png` | No | Header change не влияет на canvas |
| `practice-canvas.png` | No | Header change не влияет на canvas |
| `demo-canvas-480x800.png` | No | Header change не влияет на canvas |

Все 4 canvas-снапшота не изменились — header height change минимален и не затрагивает canvas viewport.

## 10. Remaining UI Issues

### High
- Нет

### Medium
- На очень узких экранах (<400px) transport labels могут обрезаться — можно добавить иконки-only режим с tooltip
- Sidebar секция «Руки и транспозиция» имеет всего 2 controls — можно рассмотреть объединение с другой секцией в будущем

### Low
- `#modeHelp` можно полностью удалить из header и положиться только на `announce()` + `#practiceAnnouncement` для accessibility
- `.sidebarButton`, `.toggleIconButton` классы больше не используются для transport controls — можно почистить CSS в будущем

## 11. Suggested Next Step

**P24: Sidebar section consolidation** — после P22 (compact header) и P23 (playback controls возвращены), sidebar имеет несколько разреженных секций. Можно объединить «Руки и транспозиция» с «Оценка» или «Прогресс» для более эффективного использования вертикального пространства.
