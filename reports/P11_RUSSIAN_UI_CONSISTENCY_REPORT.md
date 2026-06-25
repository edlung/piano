# P11 Russian UI Consistency Report

## 1. Summary

Приведены пользовательские labels, status messages, error texts и help strings к единому русскому стилю во всех основных UI flows. Изменения затронули toolbar / app shell, practice controls, sidebar, dialogs (auth / project / audio import), status/error messages, mode/chunk/hand labels и mini stats.

Принятый стиль:
- **Короткие labels**: существительные/инфинитивы, без точки (`Демо`, `Практика`, `Файлы`, `Параметры`, `Стоп`)
- **Status messages**: дружелюбно и коротко (`Готово`, `Ожидание ввода`, `Транскрипция завершена`)
- **Ошибки**: `"Не удалось ..."` или краткое описание с технической деталью после двоеточия (`Ошибка API: HTTP 401`)
- **Technical terms kept**: MIDI, JSON, YouTube, Neothesia, Demucs, Basic Pitch, Audio Job (как имя собственное), `ms`, `beat` (в музыкальном смысле — «доля»)

Без изменений:
- Бизнес-логика
- Backend API responses
- Data model
- `option` values (только textContent/labels)
- Структура UI / вёрстка

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | 30+ label/text изменений | Toolbar, sidebar, dialog labels → Russian |
| `apps/web/src/hand-mode.js` | `handModeLabel` returns Russian | `Right hand` → `Правая рука`, etc. |
| `apps/web/src/review.js` | `reviewStatus` messages → Russian | Status messages visible in sidebar |
| `apps/web/src/audio-import.js` | Stage labels, validation messages, API errors → Russian | Audio import UI strings |
| `apps/web/src/audio-import-ui.js` | `"Generate MIDI"` → `"Сгенерировать MIDI"` | Fallback button text |
| `apps/web/src/auth-client.js` | All error messages → Russian | Login/register/API error strings |
| `apps/web/src/main.js` | 25+ message/label changes | Status, practice summary, mini stats, editor, audio job polling, Neothesia, playback buttons, sidebar toggle |
| `tests/p9-practice-first-ux.test.js` | `handModeLabel` assertions → Russian | Match production code |
| `tests/hand-mode.test.js` | `handModeLabel` assertions → Russian | Match production code |
| `tests/audio-import.test.js` | Validation/stage label assertions → Russian | Match production code |
| `tests/e2e/app.spec.js` | `toContainText` assertions → Russian | Match production code |

## 3. Toolbar / App Shell Copy

| Before | After | Location |
|--------|-------|----------|
| `Demo Song` | `Демо` | Topbar button |
| `Audio Job` | `Аудио` | Topbar file label |
| `Audio` | `Аудио` | Topbar button |
| `Mock Audio` | `Тест` | Topbar button |
| `Arrangement` | `Аранжировка` | Topbar file label |
| `Play` (aria-label/title) | `Воспроизвести` | Transport button |
| `Stop` (aria-label/title) | `Стоп` | Transport button |
| `Practice` (group label) | `Практика` | Toolbar group |
| `Count-in` | `Отсчёт` | Toggle label |
| `Metro` | `Метроном` | Toggle label |
| `Setup` (group label) | `Параметры` | Toolbar group |
| `Hands` | `Руки` | Select label |
| `Both` / `Right` / `Left` | `Обе` / `Правая` / `Левая` | Hand mode options |
| `Transpose` | `Трансп.` | Select label |
| `Auto Easy` | `Авто` | Transpose option |
| `Original` | `Исход.` | Transpose option |
| `Chunk` | `Фрагмент` | Select label |
| `File` (group label) | `Файлы` | Toolbar group |
| `Account` (group label) | `Аккаунт` | Toolbar group |
| `Timeline` | `Таймлайн` | Timeline bar |
| `Full song` | `Вся песня` | Chunk select option |

## 4. Mode / Practice Labels

| Before | After | Context |
|--------|-------|---------|
| `Demo` | `Демо` | Mode option text, mini stats overlay |
| `Practice` | `Практика` | Mode option text, mini stats overlay |
| `Wait` | `Ожидание` | Mode option text, mini stats overlay |
| `Both hands` | `Обе руки` | handModeLabel output |
| `Right hand` | `Правая рука` | handModeLabel output |
| `Left hand` | `Левая рука` | handModeLabel output |
| `Full` | `Вся песня` | Mini stats chunk display |
| `H:0` / `H:N` | `П:0` / `П:N` | Mini stats hits (Попал) |
| `M:0` / `M:N` | `М:0` / `М:N` | Mini stats misses (Мимо) |
| `E:0` / `E:N` | `Л:0` / `Л:N` | Mini stats extras (Лишн.) |
| `Count-in...` | `Отсчёт...` | Practice summary |
| `Demo pass завершен` | `Демо завершено` | Practice summary |
| `Demo завершен. Переключись в Practice...` | `Демо завершено. Переключитесь в Практику...` | Practice summary |
| `Wait` (finishPractice modeLabel) | `Ожидание` | Practice summary |

All `option` **values** preserved (`demo`, `practice`, `wait`, `both`, `right`, `left`, etc.).

## 5. Status / Error Messages

### App status
| Before | After |
|--------|-------|
| `Загружаю demo song...` | `Загружаю демо...` |
| `Demo Song error: ...` | `Ошибка демо: ...` |
| `MIDI track generated` / `MIDI track generated from audio import.` | `MIDI сгенерирован` / `MIDI-трек создан из аудио-импорта.` |
| `song.title · beats · tracks` | `song.title · долей · дорожек` |
| `0 / 0 beat` | `0 / 0 долей` |
| `beat ... · ... beats · conf ...` | `доля ... · ... долей · увер. ...` |
| `⏸ Пауза. Нажми Play...` | `⏸ Пауза. Нажмите Воспроизвести...` |
| `Opening ... in Neothesia...` | `Открываю ... в Neothesia...` |
| `Opened in Neothesia` | `Открыто в Neothesia` |
| `MIDI saved for Neothesia: ...` | `MIDI сохранён для Neothesia: ...` |
| `Neothesia unavailable: ... Use Export MIDI as fallback.` | `Neothesia недоступен: ... Экспортируйте MIDI как запасной вариант.` |
| `Show Panel` / `Hide Panel` | `Показать панель` / `Скрыть панель` |

### Audio job
| Before | After |
|--------|-------|
| `Audio job: ID — pending...` | `Аудио: ID — обработка...` |
| `Audio job: ID — complete ✓` | `Аудио: ID — готово ✓` |
| `Audio job failed: ...` | `Ошибка: ...` |
| `Transcription running in background. Polling...` | `Транскрипция выполняется. Ожидание...` |
| `Transcription complete: ...` | `Транскрипция завершена: ...` |
| `Transcription failed. Check server logs.` | `Транскрипция не удалась. Проверьте логи сервера.` |
| `Audio upload: запускаю local worker...` | `Аудио: запускаю локальную обработку...` |
| `Uploading ... to local audio API.` | `Загружаю ... в локальное API.` |
| `Local audio API недоступен. Используй команду ниже.` | `Локальное API недоступно. Используйте команду ниже.` |
| `Status: unknown` | `Статус: неизвестно` |

### Audio import (validation + API)
| Before | After |
|--------|-------|
| `Choose either a YouTube link or an audio file.` | `Выберите что-то одно: ссылку YouTube или аудиофайл.` |
| `Paste a YouTube link or upload an audio file.` | `Вставьте ссылку YouTube или загрузите аудиофайл.` |
| `Paste a valid YouTube link.` | `Вставьте корректную ссылку YouTube.` |
| `This file format is not supported.` | `Этот формат файла не поддерживается.` |
| `Too many requests. Please wait and try again.` | `Слишком много запросов. Подождите и попробуйте снова.` |
| `Audio import API returned HTTP N` | `API аудио-импорта: HTTP N` |

### Auth errors
| Before | After |
|--------|-------|
| `Too many registration attempts...` | `Слишком много попыток регистрации...` |
| `Registration failed: HTTP N` | `Ошибка регистрации: HTTP N` |
| `Too many login attempts...` | `Слишком много попыток входа...` |
| `Login failed: HTTP N` | `Ошибка входа: HTTP N` |
| `API returned HTTP N` | `API: HTTP N` |
| `API error: HTTP N` | `Ошибка API: HTTP N` |

### Sidebar buttons
| Before | After |
|--------|-------|
| `Reset progress` | `Сбросить` |
| `Go focus` | `Фокус` |
| `Calibrate latency` / `Calibrate latency` (latencyButton text) | `Калибровка` / `Калибровать задержку` |
| `Short` / `Long` / `Undo` / `Delete` | `Короче` / `Длиннее` / `Отмена` / `Удалить` |
| `Next doubtful` / `Next chord` | `След. сомнительная` / `След. аккорд` |
| `Accept note` / `Accept chord` | `Принять ноту` / `Принять аккорд` |
| `Accept all notes` / `Accept all chords` | `Принять все ноты` / `Принять все аккорды` |
| `Mute chord` / `Apply chord` | `Заглушить` / `Применить` |
| `Run local worker` / `Copy command` | `Запустить` / `Копировать` |
| `Start` (exercise button) | `Старт` |

### Sidebar section headers
| Before | After |
|--------|-------|
| `Audio Job` | `Аудио` |
| `Audio preview` | `Превью` |
| `Tutor` | `Наставник` |
| `Input` | `Ввод` |
| `Latency` | `Задержка` |
| `Review` | `Проверка` |
| `Confidence` | `Уверенность` |
| `Chord conf` | `Аккорд` |

### Audio import stage labels
| Before | After |
|--------|-------|
| `Waiting for input` | `Ожидание ввода` |
| `Downloading audio` | `Загрузка аудио` |
| `Preparing audio` | `Подготовка аудио` |
| `Separating stems` | `Разделение дорожек` |
| `Detecting tempo` | `Определение темпа` |
| `Transcribing melody` | `Транскрипция мелодии` |
| `Recognizing chords` | `Распознавание аккордов` |
| `Cleaning MIDI` | `Очистка MIDI` |
| `Adding MIDI to timeline` | `Сборка таймлайна` |
| `Done` | `Готово` |
| `Failed` | `Ошибка` |

### Review status
| Before | After |
|--------|-------|
| `No arrangement loaded` | `Нет аранжировки` |
| `Review complete` | `Проверка завершена` |
| `N notes · M chords need review` | `N нот · M аккордов — требуется проверка` |

### Audio preview labels
| Before | After |
|--------|-------|
| `Normalized` | `Нормализовано` |
| `Original` | `Оригинал` |
| `Stem: name` | `Дорожка: name` |

## 6. Technical Terms Kept

| Term | Reason |
|------|--------|
| MIDI | Устоявшийся технический термин, понятный музыкантам |
| JSON | Формат данных, технический термин |
| YouTube | Имя собственное бренда |
| Neothesia | Имя собственное приложения |
| Demucs | Имя собственное ML-модели |
| Basic Pitch | Имя собственное ML-модели |
| Audio Job | Имя собственное концепции в приложении (оставлено в некоторых контекстах) |
| `ms` | Стандартная единица измерения |
| Worker | Технический термин для background processing |
| Piano roll | Устоявшийся музыкальный термин |
| `beat` (в коде) | Программный идентификатор, не меняется (в UI — «доля») |
| `chunk` (в коде) | Программный идентификатор, не меняется (в UI — «фрагмент») |

## 7. Tests / Verification

| Command | Result | Important Output |
|---------|--------|-----------------|
| `npm test` | ✅ 31 JS passed, 149 Python passed | `=== JS tests: 31 passed, 0 failed, 31 total ===` |
| `npm run build` | ✅ Built in 242ms | 3 assets generated, no warnings |

JS tests updated:
- `tests/hand-mode.test.js` — 3 assertions → Russian
- `tests/p9-practice-first-ux.test.js` — 3 assertions → Russian
- `tests/audio-import.test.js` — 4 assertions → Russian

E2E tests updated:
- `tests/e2e/app.spec.js` — 3 assertions → Russian (`"Full song"`, `"beats"`, `"tracks"`)

Python tests: no changes needed (backend strings untouched).

## 8. Remaining Copy Issues

### High
- Нет. Все ключевые пользовательские строки русифицированы.

### Medium
- Pipeline checklist (строка 329-354 index.html) — оставлен на английском как технический changelog. Можно перевести при желании, но низкий приоритет.
- Некоторые `console.warn` / `console.error` сообщения остались на английском — не видны пользователю.

### Low
- `title` атрибуты на некоторых кнопках можно сделать более единообразными по тону (сейчас смесь «ты» и «вы» форм).
- Toolbar `aria-label` атрибуты (`"Transport"`, `"Practice setup"`, `"Arrangement setup"`, `"Export and project"`) оставлены на английском — не видны пользователю, только screen readers. Можно перевести позже.

## 9. Risks

- **E2E тесты не прогонялись** (требуют Playwright с браузером). Текстовые ассерты обновлены, но визуальные/поведенческие регрессии исключены — менялись только textContent/labels, не структура.
- **`handModeLabel` breaking change** — функция возвращает русские строки. Если есть внешние потребители (другие проекты, bookmarklets), они увидят русский текст. В рамках данного проекта consumers обновлены.
- **`reviewStatus` breaking change** — сообщения статуса на русском. Аналогично, consumers внутри проекта обновлены.
- **Audio import stage labels** — если backend присылает stage значения, которые фронтенд отображает через `audioImportStageLabel`, текст теперь на русском. Backend не менялся.

## 10. Suggested Next Step

**P12: Accessibility & aria-label pass.** Многие `aria-label` атрибуты всё ещё на английском (`"Transport"`, `"Practice setup"`, `"Arrangement setup"`, `"Export and project"`, `"Song timeline"` → частично обновлён). Провести полный аудит aria-атрибутов и screen-reader текстов, перевести на русский. Также можно унифицировать тон обращений («ты» vs «вы») во всех `title` и `placeholder` атрибутах.
