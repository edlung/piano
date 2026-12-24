# Проверка занятия в Motion

Основной адрес для проверки — [DEV](https://vardaheis-mac-mini.tail12766b.ts.net:9444/). Начните в отдельном профиле браузера. Используйте учебную MIDI-пьесу без личных данных.

1. На первом экране видна учебная обработка. Откройте режим занятия и выберите разбор с первых двух тактов. Затем проверьте прослушивание и игру с оценкой.
2. Увеличьте клавиши. Проверьте доступность каждой ноты аккорда касанием и с внешней клавиатуры в портретной и альбомной ориентациях. Повторите на ширине 320, 390 и 844 пикселя.
3. Начните с третьей ноты пьесы из четырёх нот. После двух верных нажатий должны появиться 100 % и две верные ноты. Вся пьеса остаётся непройденной. Проверьте перемотку назад, паузу, смену рук и независимые результаты соседних пар тактов.
4. В карточке результата точность, повтор и закрытие доступны сразу. Проверьте возврат фокуса, клавиши Space, Enter и Escape, системное уменьшение движения и ручной выбор.
5. Измените высоту ноты. Попробуйте сменить пьесу, отмените, затем сохраните черновик и вернитесь. Перезагрузка восстанавливает позицию, руки и темп без автозапуска звука.
6. Сравните проект, копию для передачи и личную копию. При открытии файла с историей проверьте отказ от объединения и повторное объединение без дублей. Импортируйте экспортированный MIDI со сменой темпа и размера.
7. Повторите основной путь занятия в классическом виде. Проверьте отдельные сбои записи прогресса и дневника, повтор записи, сохранение в файл и следующую попытку.
8. В изолированной рабочей сборке проверьте запуск без сети при обрыве обновления, успешном переходе и откате. В DEV служебный рабочий процесс браузера отключён.
9. На реальном iPhone и Mac проверьте Safari, первую ноту, память, звук при повороте, VoiceOver и навигацию с клавиатуры. Для Web MIDI используйте совместимый браузер. Отдельно замерьте время старта первой попытки у трёх новых учеников с целью уложиться в 30 секунд.

Автоматические сценарии находятся в `tests/e2e/lesson.spec.js`, `motion.spec.js`, `offline.spec.js` и `release-cache.spec.js`. Эмуляция размеров в Chromium не подтверждает поведение конкретного телефона.

## Что проверить в 2.9

1. Откройте больше двенадцати пьес. В «Библиотеке» нажмите «Показать все», уберите одну и верните её.
2. Нажмите N и добавьте ноту на дорожке. C отдаёт её другой руке, Delete удаляет, «Вернуть» возвращает.
3. Включите повтор и потяните края фрагмента на дорожке.
4. В «Настройках» выберите «До Ре Ми», перезагрузите страницу: подписи остались.
5. Сыграйте фрагмент «С оценкой», не нажимая клавиш: появится «Не слышно ни одной ноты», темп и история не изменятся.
6. На ширине 1200 и 1440 откройте «Прогресс»: все кнопки сцены видны и нажимаются. На телефоне окна открываются снизу.

## Legacy reference for the classic UI

The original checklist below is retained for older classic views. Several controls have since moved or been retired.

> **Last updated**: 2026-06-24 (P35 validation)
> **Purpose**: Quick manual smoke before shipping UI changes.  
> **Use**: Start from section 1, check each item, note any failures.  
> **Expected time**: ~5–8 minutes for a full pass.

---

## 1. App Shell

- [ ] Topbar visible with all toolbar groups (File, Transport, Practice Controls, Export, Auth)
- [ ] All toolbar buttons have Russian labels (MIDI, Импорт, Воспроизвести, Стоп, etc.)
- [ ] Auth button shows "Войти" when logged out / username when logged in
- [ ] Auth status text is readable and updates correctly
- [ ] Toolbar groups wrap correctly at narrow widths (≤960px)
- [ ] No overlapping or hidden buttons at any breakpoint

## 2. First Load (Empty State)

- [ ] Piano roll canvas is visible with correct dimensions
- [ ] Virtual keyboard rendered with 88 keys (white + black)
- [ ] Song metadata shows "Загрузи MIDI, чтобы создать beginner piano roll."
- [ ] Transport controls (Play, Stop) are disabled
- [ ] Export/Save buttons are disabled
- [ ] Chunk selector is disabled
- [ ] MIDI file button is enabled and clickable
- [ ] Audio import button is enabled and clickable

## 3. Song Load (MIDI Import or Test Demo Fixture)

- [ ] Loading a MIDI file or test demo fixture loads the song
- [ ] Song metadata updates with beat/track count in Russian
- [ ] Play, Stop, Export, Save become enabled
- [ ] Chunk selector populates (≥2 options including "Вся песня")
- [ ] Harmony section shows key and chords
- [ ] Stats update (note counts, chunks, difficulty)
- [ ] Timeline slider becomes enabled

## 4. Practice Flow

- [ ] Mode help text updates when switching between Просмотр/Практика/Разбор
  - Просмотр: "Просмотр без оценки."
  - Практика: "Играйте вместе, ошибки считаются."
  - Ожидание: "Песня ждёт правильные ноты."
- [ ] Play starts playback; Stop halts it
- [ ] Play icon changes to pause during playback; reverts on stop
- [ ] After practice session + stop, session summary banner appears with score
- [ ] Accuracy percentage shown after practice
- [ ] ~~Practice mini-stats bar~~ (removed in P26)
- [ ] ~~"Следующий фрагмент" recommendation~~ (removed in P26, tutor message stays in sidebar)

## 5. Timeline / Progress

- [ ] Chunk progress bands visible in timeline track after song load
- [ ] Progress states visually distinguishable (not-started, in-progress, done)
- [ ] Timeline slider updates position during playback
- [ ] Timeline slider has `aria-valuetext` attribute with Russian beat position
- [ ] Timeline value display shows beat numbers

## 6. Sidebar

- [ ] Sidebar starts collapsed on fresh load (P26)
- [ ] Sidebar stays collapsed after song load (no auto-open)
- [ ] Manual sidebar choice respected across song loads
- [ ] Toggle button always visible, even at narrow widths
- [ ] Toggle title: "Открыть панель настроек и прогресса" (collapsed) / "Закрыть панель" (expanded)
- [ ] Subtitle visible when open: "Настройки, прогресс и экспорт"
- [ ] Primary sections visible when open: Stats, Harmony, Practice (Оценка/Прогресс/Наставник), Hands & Transpose
- [ ] Editor/Review/Audio Pipeline sections are collapsed (accordion style)
- [ ] Sidebar toggle button expands/collapses panel correctly
- [ ] Skip-link "Перейти к панели инструментов" focuses sidebar
- [ ] Project list shows auth state (logged out: message about auth required)
- [ ] Export/Project section is a collapsible details element (data-group="files")
- [ ] NO floating overlays: NextStepHint, NextRecommendedChunk, PracticeMiniStats removed (P26)
- [ ] No mini progress bar (#miniProgress removed in P26)

## 7. Dialogs

### Auth Dialog
- [ ] Opens on "Войти" button click
- [ ] Title is "Вход / Регистрация" (Russian)
- [ ] All labels/buttons in Russian (Логин, Пароль, etc.)
- [ ] Escape key closes dialog
- [ ] Backdrop click closes dialog (if implemented)
- [ ] Focus starts in a reasonable place (first input or close button)

### Project Dialog
- [ ] Opens on "Open Project" button click
- [ ] Shows auth-required message when logged out
- [ ] Shows project list when logged in
- [ ] Close button works
- [ ] Escape key closes dialog

### Confirm Delete Dialog
- [ ] Opens with correct title and message
- [ ] Cancel button closes without action
- [ ] OK/Delete button triggers action
- [ ] Escape / backdrop close works

### Audio Import Dialog
- [ ] Opens on "Аудио" button click
- [ ] Title is "Импорт аудио" (Russian)
- [ ] All labels/buttons in Russian
- [ ] YouTube tab active by default
- [ ] File tab switchable
- [ ] Generate button disabled until valid URL/file
- [ ] Close button works
- [ ] Escape key closes dialog

## 8. Main User Flow (P35)

> **Automated**: `tests/e2e/app.spec.js` → "P35 Main user flow"
> **Run**: `npx playwright test --grep "P35"`

- [ ] Open page → no Demo button, no console errors
- [ ] Mode select contains: Просмотр (value="demo"), Практика (value="practice"), Ожидание (value="wait")
- [ ] Sidebar starts collapsed (`.shell.sidebarCollapsed`, `aria-expanded="false"`)
- [ ] MIDI / Импорт buttons usable (visible, in headerRight)
- [ ] Load demo fixture (via `window.__PIANO_TRAINER_TEST__.loadDemoSong()`)
- [ ] Play enabled after load, sidebar stays collapsed
- [ ] Loop / Отсчёт / Метроном toggles work (aria-pressed / checked)
- [ ] Switch to Практика → mode help: "Играйте вместе, ошибки считаются."
- [ ] Play → pause icon, Stop → play icon
- [ ] Accuracy shows after stop (contains "%")
- [ ] Sidebar opens manually (toggle click → `aria-expanded="true"`)
- [ ] Hand mode / transpose / stats visible in sidebar
- [ ] No NextStepHint, no mini stats, no next recommended block in DOM
- [ ] No unexpected console errors throughout
- [ ] Switch back to Просмотр → option text is "Просмотр", not "Демо"

## 9. Responsive Smoke

- [ ] **Desktop (>960px)**: sidebar + main stage visible, full toolbar
- [ ] **≤960px**: toolbar groups wrap, no clipping
- [ ] **≤640px**: piano roll still usable, keyboard visible
- [ ] **≤480px**: compact layout, canvas readable
- [ ] Dialogs do not overflow viewport at any breakpoint
- [ ] Sidebar overlay at narrow widths does not collide with toolbar

## 10. Accessibility Smoke

- [ ] Skip links visible on focus (Tab on page load)
- [ ] Skip link "Перейти к piano roll" focuses canvas
- [ ] Skip link "Перейти к панели инструментов" focuses sidebar
- [ ] Focus rings visible on interactive elements (buttons, selects, sliders)
- [ ] ARIA labels present on transport buttons
- [ ] Live regions: `songMeta`, `practiceAnnouncement`, `sessionSummaryBanner`, `authStatus`
- [ ] `prefers-reduced-motion` respected (animations disabled when set)
- [ ] Canvas has `aria-label="Нотный стан"` and is focusable

## 11. Known Acceptable Limitations

- Canvas notes (piano roll) are not fully screen-reader accessible — rendered via `<canvas>`, no per-note DOM
- Visual timeline track is not fully keyboard-operable — range slider used for positioning
- Virtual keyboard is `aria-hidden="true"` — intended for visual reference only
- No full mobile app optimization yet — responsive layout is adapted, not redesigned

## 12. Automated Canvas Visual Snapshots (P18 / P20)

- **Test file**: `tests/e2e/canvas-visual.spec.js`
- **Run all E2E (including visual)**: `npm run test:e2e`
- **Run non-visual only (fast local smoke)**: `npm run test:e2e:nonvisual`
- **Run visual only**: `npm run test:visual`
- **Update baselines**: `npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js --update-snapshots`
- **Snapshots stored**: `tests/e2e/canvas-visual.spec.js-snapshots/`

### What they cover:

| Test | Viewport | Target | Catches |
|------|----------|--------|---------|
| Empty piano roll | 1280×720 | `#rollCanvas` | Empty-state rendering, background, placeholder text |
| Demo loaded | 1280×720 | `#rollCanvas` | Note rectangles, grid lines, beat/bar markers, octave labels, playhead |
| Practice mode | 1280×720 | `#rollCanvas` | Mode-related rendering changes (if any) |
| Responsive (480×800) | 480×800 | `#rollCanvas` | Adaptive visible-beat count, label readability at narrow widths |

### What they do NOT cover:

- Playhead in motion during playback (deterministically stopped state only)
- Note selection highlights
- Bar selection overlay
- Count-in visual indicator
- Theme/color-scheme variants
- Per-note label rendering in edge cases
- Cross-browser (Chromium only)

### Студия

- На экранах 320, 390, 844, 1024 и 1280 точек проверьте вкладки студии, высоту на телефоне в альбомной ориентации и возврат фокуса после Escape. Проверьте разбор с подсказками и без анимации.
- Завершите разминку и проход с ошибкой. Проверьте целевой темп, подсветку тактов, зацикливание и переход к записи на графике.
- Загрузите собственный WAV с двумя моделями. Сверьте положение оригинала при выборе на волне. Отмените удаление предполагаемого обертона. Экспортируйте MIDI и проверьте CC64.
- В изолированном тесте откройте одну пьесу из двух браузеров. Проверьте перенос позиции, ответ 409 на сохранение старой версии, создание копии и открытие закреплённой пьесы после отключения сети.
- Войдите в профиль и откройте новый MIDI. Без нажатий пьеса должна появиться в «Моих пьесах» с отметкой «Сохранено на Mac mini». Проверьте поиск, скачивание MIDI, удаление с подтверждением и отключённое автодобавление.
- В «Обычном пианино» сыграйте ноту и аккорд: название ноты появляется на экране, кнопка с микрофоном не закрывает переключатели рук. Проверьте отказ в доступе к микрофону. Тесты `microphone.spec.js` слушают в реальном времени, запускайте их отдельно от других нагрузок.
- Firefox включается переменной `E2E_FIREFOX=1`, WebKit переменной `E2E_WEBKIT=1`. WebKit из Playwright близок к Safari, но не заменяет проверку на iPhone. Полный набор для WebKit запускайте на Mac mini с `--grep-invert "@visual"`: на серверах GitHub нет видеокарты, и игра в темпе там сбивается. На macOS WebKit играет через колонки, поэтому заранее убавьте громкость.
- При доступном инструменте проверьте USB-MIDI, снятие ноты с нулевой скоростью, педаль и переподключение. Отдельно проверьте прикосновения и звук на реальном iPhone. Для повторения браузерной части на Mac mini примените `E2E_WEBKIT=1 npm run test:e2e -- studio.spec.js lesson.spec.js motion.spec.js production-import.spec.js` с установленным WebKit. Для нестандартного расположения движка укажите `E2E_WEBKIT_PATH`.

### CI integration:

- Visual snapshot tests **now run in Linux CI** (`test-e2e` job) alongside all other E2E tests
- Both macOS (`-darwin`) and Linux (`-linux`) baselines are checked into the repository
- To update baselines after an intentional visual change:
  - **macOS**: `npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js --update-snapshots`
  - **Linux**: Run the same command in a Linux environment (Docker container or CI runner)
  - Commit both `-darwin` and `-linux` variants
- If visual flakiness occurs, the visual tests can still be run separately:
  - `npm run test:visual` — visual snapshots only
  - `npm run test:e2e:nonvisual` — skip visual tests for fast local smoke
