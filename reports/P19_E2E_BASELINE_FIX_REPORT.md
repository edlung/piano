# P19 E2E Baseline Fix Report

## 1. Summary

**Goal:** Restore green non-visual E2E baseline after P8–P17 UI/UX changes.

**Before P19:** 96 passed, 7 failed (non-visual E2E).  
**After P19:** 103 passed, 0 failed (non-visual E2E). All other suites green.

**Root cause distribution:**
- 3 failures: stale test expectations (sidebar auto-expands after demo load — intentional P8–P17 behaviour change)
- 3 failures: stale Russian text expectations (P11 Russian UI consistency changed copy)
- 1 failure: real UI bug (Space bar double-firing from canvas + window handlers, introduced by P17 accessibility canvas `keydown` listener)

**7/7 fixed. No tests deleted, no broad skips, no weakened coverage.**

---

## 2. Failure Reproduction

| # | Test file | Test name | Failure | Root cause | Stale test or real bug |
|---|-----------|-----------|---------|------------|------------------------|
| 1 | `tests/e2e/app.spec.js:285` | Sidebar panel › sidebar starts collapsed | `expect(shell).toHaveClass(/sidebarCollapsed/)` — sidebar no longer collapsed after demo load | Demo load auto-expands sidebar (P8–P17 intentional change). `beforeEach` loads demo, so sidebar is expanded by test time | Stale test |
| 2 | `tests/e2e/app.spec.js:290` | Sidebar panel › sidebar toggle expands panel | `expect(shell).not.toHaveClass(/sidebarCollapsed/)` — toggle collapses instead of expanding (already expanded) | Demo auto-expand changes initial state; toggle behaviour reversed from test's perspective | Stale test |
| 3 | `tests/e2e/app.spec.js:296` | Sidebar panel › sidebar toggle is reversible | `expect(shell).toHaveClass(/sidebarCollapsed/)` — wrong expected state after two toggles | Same as above; two toggles from expanded → collapsed → expanded, not the reverse | Stale test |
| 4 | `tests/e2e/app.spec.js:366` | Computer keyboard input › Space bar toggles playback | `expect(playIcon).toHaveClass(/pauseIcon/)` — icon stays `playIcon`, playback never started | Canvas `keydown` handler (P17) calls `togglePlayback()`, event bubbles to window, window handler also calls `togglePlayback()` — double-toggle cancels playback | **Real bug** |
| 5 | `tests/e2e/app.spec.js:541` | Transpose › transpose auto option exists | `options.some(t => t.includes("Auto"))` — option text is "Авто", not "Auto" | P11 Russian UI localisation changed `<option value="auto">Авто</option>` | Stale test |
| 6 | `tests/e2e/app.spec.js:563` | Note editor › editor status shows instruction | `expect(...).toContainText("Выбери ноту")` — UI says "Выберите ноту на piano roll." | P11 Russian UI formal register: `main.js:2414` sets `"Выберите ноту на piano roll."` | Stale test |
| 7 | `tests/e2e/app.spec.js:646` | Timeline › timeline value shows beat position | `expect(...).toContainText("beat")` — UI says "долей" | P11 Russian UI: `main.js:946` sets `"0 / 0 долей"`, demo load shows `"0 / 16 долей"` | Stale test |

---

## 3. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/src/main.js` | Added `event.stopPropagation()` in canvas Space keydown handler | Fix double-fire bug — canvas handler + window handler both calling `togglePlayback()` |
| `tests/e2e/app.spec.js:285-301` | Updated 3 sidebar tests: names, initial state expectations, toggle direction | Demo auto-expands sidebar now; tests reflect current behaviour |
| `tests/e2e/app.spec.js:539-542` | Changed `"Auto"` → `"Авто"` in transpose option assertion | Russian localisation (P11) |
| `tests/e2e/app.spec.js:562-564` | Changed `"Выбери ноту"` → `"Выберите ноту"` in editor status assertion | Russian formal register (P11) |
| `tests/e2e/app.spec.js:645-647` | Changed `"beat"` → `"дол"` in timeline value assertion | Russian localisation (P11) |
| `apps/web/index.html:174` | Changed timeline default `0 / 0 beat` → `0 / 0 долей` | Consistency with JS-updated text |
| `apps/web/index.html:284` | Changed editor default `Выбери ноту` → `Выберите ноту` | Consistency with JS-updated text |

---

## 4. Fixes Applied

### Fix 1–3: Sidebar tests

**Root cause:** P8–P17 introduced auto-expand of sidebar when a song loads (`main.js:2292-2300`). The `beforeEach` loads a demo song, so the sidebar is expanded by the time assertions run. The tests assumed the sidebar starts collapsed after demo load.

**Fix:**
- **"sidebar starts collapsed"**: renamed to `"sidebar starts collapsed on fresh load"` — navigates to `/` without demo, checks sidebar is collapsed on initial page load. Preserves coverage that the sidebar starts collapsed.
- **"sidebar toggle expands panel"**: renamed to `"sidebar toggle collapses panel after demo auto-expands"` — after demo load sidebar is expanded, click toggle collapses it, check for `sidebarCollapsed` class. Preserves toggle functionality coverage.
- **"sidebar toggle is reversible"**: updated assertion — two toggles from expanded state should end expanded (`not.toHaveClass(/sidebarCollapsed/)`). Preserves reversibility coverage.

**Coverage preserved:** ✅ Sidebar initial state tested, toggle action tested, toggle reversibility tested.

### Fix 4: Space bar double-fire

**Root cause:** P17 added an accessibility `keydown` listener on the canvas (`main.js:404-425`) that calls `togglePlayback()` on Space. The existing window-level `handleComputerKeyDown` (`main.js:1966-1976`) also calls `togglePlayback()` on Space. Since events bubble from canvas → window, both handlers fire, resulting in a double-toggle that cancels playback.

**Fix:** Added `event.stopPropagation()` in the canvas handler for the Space case. This prevents the event from reaching the window handler, so `togglePlayback()` is called exactly once.

**Coverage preserved:** ✅ Space bar playback toggle still works from canvas focus (test passes). Window-level Space handler still fires when focus is elsewhere (untouched).

### Fix 5: Transpose auto option text

**Root cause:** P11 Russian UI localisation changed the option text from `"Auto"` to `"Авто"`. The test was checking for the English substring.

**Fix:** Changed assertion from `.includes("Auto")` to `.includes("Авто")`.

**Coverage preserved:** ✅ Still verifies the auto-transpose option exists in the select element.

### Fix 6: Editor status instruction text

**Root cause:** P11 Russian UI formal register changed the instruction from informal `"Выбери ноту"` to formal `"Выберите ноту на piano roll."`. The test expected the old informal substring.

**Fix:** Changed expected substring from `"Выбери ноту"` to `"Выберите ноту"`.

**Coverage preserved:** ✅ Still verifies the editor shows an instruction message via `#editorStatus`.

### Fix 7: Timeline value text

**Root cause:** P11 Russian UI localisation changed beat labels from `"beat"` to `"долей"`. The JS code at `main.js:946` sets `"0 / 0 долей"`, and demo load produces `"0 / 16 долей"`.

**Fix:** Changed expected substring from `"beat"` to `"дол"` (matches both singular and plural forms).

**Coverage preserved:** ✅ Still verifies `#timelineValue` contains beat position information after demo load.

---

## 5. Coverage Integrity

- **Tests not deleted:** 0 deleted. All 7 failures were fixed, not removed.
- **No broad skips:** No `test.skip()`, `test.only()`, or conditional skipping introduced.
- **No broad console ignores:** No new `ignoreConsole` / `ignoreError` filters added.
- **Selectors improved where needed:** Sidebar tests now use fresh page navigation for the initial-state test instead of relying on `beforeEach` state. Russian text selectors use the actual UI strings.
- **No assertions weakened:** All assertions preserved; 3 assertions changed to correct Russian equivalent text (same semantic check), 3 assertions changed to match intentional state change, 1 bug fix prevents the underlying issue from occurring.

---

## 6. Verification

| Command | Result | Important output |
|---------|--------|------------------|
| `npm test` | ✅ PASS | 33 JS passed, 149 Python passed, 0 failed |
| `npm run build` | ✅ PASS | Built in 213ms, no warnings |
| `npx playwright test --config=playwright.config.js --grep-invert "@visual"` | ✅ PASS | **103 passed, 0 failed** (previously 96/7) |
| `npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js` | ✅ PASS | 4 passed (visual snapshots unchanged) |

**Full suite:** JS unit (33), Python unit (149), build, non-visual E2E (103), canvas visual E2E (4) — all green.

---

## 7. Remaining E2E Risks

### High
- *(none)*

### Medium
- The Space bar fix (`stopPropagation`) means the canvas handler now absorbs Space events. If future code adds an intermediate DOM listener that needs to hear Space, it won't. This is unlikely — the canvas handler is the right layer for canvas-scoped shortcuts.
- Sidebar auto-expand is tested post-demo-load only; no test verifies auto-expand happens on MIDI file upload (same code path, low risk).

### Low
- HTML defaults (`0 / 0 beat`, `Выбери ноту на piano roll.`) were inconsistent with JS-set values before P19. Fixed for consistency. No behavioural impact since JS overrides immediately.
- 3 Russian text assertions (`Авто`, `Выберите ноту`, `дол`) will need updating if the UI copy changes again. This is inherent to localised UI testing.

---

## 8. Suggested Next Step

**P20: Add E2E test for sidebar auto-expand behaviour.** The auto-expand-on-song-load behaviour is currently tested only implicitly (sidebar tests assume the expanded state after `beforeEach` demo load). An explicit test verifying "loading a song auto-expands the sidebar" would make the intent clearer and prevent future regressions.
