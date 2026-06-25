# P34 Rename Demo Mode Report

## 1. Summary

Переименован playback mode label с `Демо` на `Просмотр` во всех user-facing местах.
Внутренние идентификаторы (`value="demo"`, `loadDemoSong`, `createDemoMidi`, etc.) сохранены без изменений.
Изменения затронули только UI copy: option label, mode help text, screen reader announcement, session completion messages.

**Причина**: P28 удалил user-facing Demo button, а P33 сделал progressive sample loading.
Теперь режим `Демо` в `modeSelect` может путать пользователя — кнопки Demo больше нет,
режим не загружает демо-песню автоматически, а по смыслу это playback/listen/watch mode без оценки.

---

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html:52` | `<option value="demo">Демо</option>` → `Просмотр` | User-facing mode select label |
| `apps/web/src/main.js:2158` | `demo: "Слушайте и смотрите ноты."` → `"Просмотр без оценки."` | Mode help text shown below select |
| `apps/web/src/main.js:2164` | `demo: "Режим Демо"` → `"Режим Просмотр"` | Screen reader announcement on mode switch |
| `apps/web/src/main.js:2186` | `Демо завершено.` → `Просмотр завершён.` | Session completion message (loop variant) |
| `apps/web/src/main.js:2187` | `Демо завершено. Переключитесь...` → `Просмотр завершён. Переключитесь...` | Session completion message (final variant) |
| `apps/web/src/main.js:2189` | `announce("Демо завершено.")` → `announce("Просмотр завершён.")` | Screen reader announcement on finish |
| `storage/static/index.html:53` | `<option value="demo">Демо</option>` → `Просмотр` | Static served copy (tracked in git) |
| `tests/p9-practice-first-ux.test.js:23` | `demo: "Слушайте и смотрите ноты."` → `"Просмотр без оценки."` | Test copy of MODE_HELP_TEXTS |
| `tests/p9-practice-first-ux.test.js:38-41` | Assertions about "Слушайте"/"смотрите" → "Просмотр"/"оценки" | Updated test assertions to match new text |
| `docs/mvp.md:16` | `режимы demo/practice;` → `режимы просмотр/практика;` | User-facing mode names in docs |
| `docs/UI_REGRESSION_CHECKLIST.md:41` | `Demo/Practice/Wait` → `Просмотр/Практика/Ожидание` | Checklist mode names for human testers |

---

## 3. Demo Wording Audit

| Occurrence | Type | Action |
|------------|------|--------|
| `apps/web/index.html:52` — `<option>Демо</option>` | User-facing | Changed to `Просмотр` |
| `apps/web/src/main.js:2158` — help text `"Слушайте и смотрите ноты."` | User-facing | Changed to `"Просмотр без оценки."` |
| `apps/web/src/main.js:2164` — screen reader `"Режим Демо"` | User-facing | Changed to `"Режим Просмотр"` |
| `apps/web/src/main.js:2186-2187` — `"Демо завершено."` | User-facing | Changed to `"Просмотр завершён."` |
| `apps/web/src/main.js:2189` — `announce("Демо завершено.")` | User-facing | Changed to `"Просмотр завершён."` |
| `storage/static/index.html:53` — `<option>Демо</option>` | User-facing | Changed to `Просмотр` |
| `tests/p9-practice-first-ux.test.js:23` — help text copy | Test (assertion) | Updated to match new text |
| `tests/p9-practice-first-ux.test.js:38-41` — "Слушайте"/"смотрите" assertions | Test (assertion) | Updated to check "Просмотр"/"оценки" |
| `docs/mvp.md:16` — `режимы demo/practice` | User-facing doc | Changed to `режимы просмотр/практика` |
| `docs/mvp.md:32` — `встроенная demo song` | Internal concept | Kept (refers to fixture, not mode) |
| `docs/UI_REGRESSION_CHECKLIST.md:31` — `test demo fixture` | Internal/test | Kept (test infrastructure) |
| `docs/UI_REGRESSION_CHECKLIST.md:41` — `Demo/Practice/Wait` | User-facing doc | Changed to `Просмотр/Практика/Ожидание` |
| `docs/UI_REGRESSION_CHECKLIST.md:140` — `Demo loaded` snapshot test | Internal/test name | Kept (canvas visual test name) |
| `apps/web/src/main.js:47` — `import { createDemoMidi }` | Internal code | Kept |
| `apps/web/src/main.js:148` — `demoSong: document.querySelector(...)` | Internal code | Kept |
| `apps/web/src/main.js:593` — `function loadDemoSong()` | Internal code | Kept |
| `apps/web/src/main.js:1225` — `value !== "demo"` | Internal code | Kept |
| `apps/web/src/main.js:2183` — `value === "demo"` | Internal code | Kept |
| `apps/web/src/main.js:2987-2989` — `__PIANO_TRAINER_TEST__` hook | Internal/test | Kept |
| `tests/e2e/app.spec.js:82` — `demo song button is not visible` | Test name | Kept (tests P28 removal) |
| `tests/e2e/ui-smoke.spec.js:47` — `demo button is not visible` | Test name | Kept |
| All `createDemoMidi()` / `loadDemoSong()` calls in tests | Test fixtures | Kept |
| All Python `_demo_song_ir()` references | Test fixtures | Kept |

---

## 4. UI Copy Changes

### Mode option
- **Old**: `<option value="demo">Демо</option>`
- **New**: `<option value="demo">Просмотр</option>`
- **Preserved**: `value="demo"` (internal logic unchanged)

### Mode label helper (screen reader)
- **Old**: `demo: "Режим Демо"`
- **New**: `demo: "Режим Просмотр"`

### Mode help text
- **Old**: `demo: "Слушайте и смотрите ноты."`
- **New**: `demo: "Просмотр без оценки."`
- **Rationale**: Shorter, clearer — communicates that this is a view-only mode with no scoring.

### Status / session texts
- **Old**: `"Демо завершено."` (×3 occurrences)
- **New**: `"Просмотр завершён."`
- **Old**: `"Демо завершено. Переключитесь в Практику, когда будете готовы сыграть."`
- **New**: `"Просмотр завершён. Переключитесь в Практику, когда будете готовы сыграть."`

---

## 5. Test Updates

### Updated expectations
- `tests/p9-practice-first-ux.test.js`
  - Help text: `"Слушайте и смотрите ноты."` → `"Просмотр без оценки."`
  - Assertion: `includes("Слушайте") || includes("смотрите")` → `includes("Просмотр") || includes("оценки")`
  - Assertion message: `"Demo text mentions listening/watching"` → `"Просмотр text mentions viewing / no evaluation"`

### Preserved demo fixture
- `loadDemoSong()` function unchanged (test-only hook `window.__PIANO_TRAINER_TEST__`)
- `createDemoMidi()` unchanged
- All E2E tests using `loadDemoSong()` continue to work
- E2E test names containing "demo" kept (e.g., "demo song button is not visible", "demo loaded piano roll canvas")
- `#demoSongButton` not attached assertion kept (verifies P28 removal)

---

## 6. Docs Update

### `docs/mvp.md`
- **Line 16**: `режимы demo/practice;` → `режимы просмотр/практика;`
- **Line 32**: `встроенная demo song для первого запуска.` — kept (internal concept, not user-facing mode name)

### `docs/UI_REGRESSION_CHECKLIST.md`
- **Line 41**: `Demo/Practice/Wait` → `Просмотр/Практика/Ожидание`
- **Line 31**: `test demo fixture` — kept (internal test infrastructure)
- **Line 140**: `Demo loaded` — kept (canvas visual snapshot test name)

---

## 7. Verification

| Command | Result | Important Output |
|---------|--------|-----------------|
| `npm test` | ✅ All passed | 34 JS + 149 Python = 183 total, 0 failures |
| `npm run build` | ✅ Success | Built in 135ms, 4 output files |
| `npm run test:e2e` | ✅ All passed | 156/156 passed (43.9s) |
| `npm run test:visual` | ✅ All passed | 4/4 passed (2.6s), no snapshot changes |
| `grep -rn "Демо"` (source files) | ✅ Clean | No remaining user-facing "Демо" in apps/web/, tests/, docs/ |

---

## 8. Visual Snapshots

- **Visual snapshots**: **Not changed** — all 4 canvas visual tests passed with existing baselines.
- The canvas rendering is unaffected by this change (mode label is in the `<select>` HTML element, not on canvas).
- No snapshot update needed.

---

## 9. Remaining Risks

### High
- None.

### Medium
- None.

### Low
- If any external script or integration scrapes the mode select for the word "Демо" (unlikely), it will break.
  Mitigation: `value="demo"` remains stable — any integration should use the value, not the label.
- `storage/static/index.html` is both tracked in git and regenerated by `npm run build`.
  The build already regenerated it with the new label. Ensure both source and build output stay in sync.

---

## 10. Suggested Next Step

Run a quick manual smoke test:
1. Open http://localhost:5173/apps/web/
2. Verify mode select shows `Просмотр` / `Практика` / `Ожидание`
3. Switch to `Просмотр` — verify help text shows `Просмотр без оценки.`
4. Load a MIDI file, press Play, let it finish — verify session message says `Просмотр завершён.`
5. Verify screen reader announces `Режим Просмотр` on mode switch
