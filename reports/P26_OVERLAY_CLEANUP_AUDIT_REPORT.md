# P26 Overlay Cleanup Audit Report

**Date:** 2026-06-24
**Scope:** Final cleanup after P22–P25 removal of compact header overlays: NextStepHint, NextRecommendedChunk, miniProgress.

---

## 1. Summary

P26 confirmed that the overlay removal from P25 is complete and clean:

- **Removed:** 2 dead `stage--summary-visible` classList calls from `main.js` (the class was no longer used in CSS).
- **Confirmed clean:** All 11 dead overlay tokens are fully gone from HTML, JS, and CSS — no orphaned DOM references, no dead CSS selectors.
- **Session summary:** Functional, unaffected — uses `sessionSummaryBanner--visible` + `hidden` attribute (both live in CSS).
- **Tests:** All 182 unit tests, 112 E2E tests, 4 visual tests pass. No snapshot changes.

---

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/src/main.js` | Removed `classList.add("stage--summary-visible")` from `showSessionSummary()` | CSS no longer defines `.stage--summary-visible` — dead code |
| `apps/web/src/main.js` | Removed `classList.remove("stage--summary-visible")` from `dismissSessionSummary()` | CSS no longer defines `.stage--summary-visible` — dead code |

**No other files changed.**

---

## 3. Dead Overlay Audit

| Token | Status | Remaining usage | Action |
|-------|--------|-----------------|--------|
| `nextStepHint` | CLEAN | Only in `tests/e2e/ui-smoke.spec.js:122` — negative assertion `.not.toBeAttached()` | Keep test as-is |
| `nextRecommendedChunk` | CLEAN | Only in `tests/e2e/ui-smoke.spec.js:131` — negative assertion `.not.toBeAttached()` | Keep test as-is |
| `nextRecommendedChunkGo` | CLEAN | No matches anywhere | None |
| `nextRecommendedChunkLabel` | CLEAN | No matches anywhere | None |
| `miniProgress` | CLEAN | Only in `tests/e2e/ui-smoke.spec.js:140` — negative assertion `.not.toBeAttached()` | Keep test as-is |
| `miniStatProgress` | CLEAN | No matches anywhere | None |
| `stage--summary-visible` | REMOVED | Was in `main.js` lines 2169 & 2189 — unused by CSS | Removed both classList calls |
| `nextStepHintShown` | CLEAN | No matches anywhere | None |
| `showNextStepHint` | CLEAN | No matches anywhere | None |
| `dismissNextStepHint` | CLEAN | No matches anywhere | None |
| `updateNextRecommendedChunk` | CLEAN | No matches anywhere | None |
| `selectNextRecommendedChunk` | CLEAN | No matches anywhere | None |

**Negative tests in `ui-smoke.spec.js`:** All 3 assertions (`#nextStepHint`, `#nextRecommendedChunk`, `#miniProgress`) remain as valid regression guards — they verify removed overlays never reappear. Correct, kept.

---

## 4. `stage--summary-visible` Cleanup

### Was it used?
- **In CSS:** No. Zero matches in `styles.css`. The class was defined in a previous version but removed during P22–P25 CSS cleanup.
- **In JS:** Yes — `showSessionSummary()` added it and `dismissSessionSummary()` removed it from `#mainStage`. Both calls had no visual effect after CSS cleanup.

### Removed from where
- `apps/web/src/main.js`, line 2169: `if (stage) stage.classList.add("stage--summary-visible");` — **removed**
- `apps/web/src/main.js`, line 2189: `if (stage) stage.classList.remove("stage--summary-visible");` — **removed**

### Session summary unaffected?
- **YES.** The banner show/hide uses `elements.sessionSummaryBanner.hidden` and `classList.add/remove("sessionSummaryBanner--visible")` — both are still defined in CSS and fully functional.
- The removed `stage--summary-visible` was a repositioning hint for overlays that no longer exist.

---

## 5. Session Summary Sanity

| Check | Result |
|-------|--------|
| `#sessionSummaryBanner` element exists | ✅ Line 103 in `index.html` |
| Show (`showSessionSummary`) | ✅ Sets `hidden = false` + adds `sessionSummaryBanner--visible` |
| Hide (`dismissSessionSummary`) | ✅ Removes `sessionSummaryBanner--visible` + sets `hidden = true` |
| Close button | ✅ `#sessionSummaryClose` button calls `dismissSessionSummary()` (line 104 in `index.html`) |
| Auto-hide timer (12s) | ✅ Unchanged — `setTimeout(dismissSessionSummary, 12000)` |
| `aria-live` / `role` | ✅ `aria-live="polite"` on `#sessionSummaryBanner` (line 103) |
| No references to deleted overlays | ✅ `sessionRecommendation()` returns a plain text object — no overlay IDs |
| CSS `sessionSummaryBanner--visible` defined | ✅ `styles.css:2497` — `display: flex; opacity: 1;` |
| CSS `sessionSummaryBanner[hidden]` defined | ✅ `styles.css:2501` — `display: none;` |
| No collision rules referencing removed blocks | ✅ No dead selectors found |

---

## 6. Tests / Verification

| Command | Result | Important output |
|---------|--------|-----------------|
| `npm test` | ✅ 33 JS + 149 Python = **182 passed, 0 failed** | All green |
| `npm run build` | ✅ Built in 246ms | No warnings |
| `npm run test:e2e` | ✅ **112 passed** (28.4s) | Includes ui-smoke overlay negative tests |
| `npm run test:visual` | ✅ **4 passed** (2.3s) | No visual changes |

---

## 7. Visual Snapshots

**Not changed.** The removal of `stage--summary-visible` class add/remove has zero visual impact because:

1. CSS has no `.stage--summary-visible` rules.
2. `#mainStage` rendering is unaffected — the class had no style rules attached.
3. `sessionSummaryBanner` show/hide uses its own `sessionSummaryBanner--visible` class (unchanged).

No visual snapshot updates needed.

---

## 8. Remaining Cleanup Issues

### High
_(none)_

### Medium
- **CSS section comments are misleading:** `styles.css` has three `/* ---- Stage overlays ---- */` comment headers (lines 1948, 2078) and one `/* P15: Overlay collision prevention */` (line 1840). The rules under them are all still live (`.practiceMiniStats`, `.miniStat`, `.sessionSummaryBanner`) — they're compact header stats and the summary banner, not "overlays." The comments are stale but harmless. Consider renaming in a future pass.

### Low
- **`nextStepHintShown` may linger in tutor plan logic:** The flag name implies overlay behavior that no longer exists. Verified it's not in `main.js`, but `tutor.js` may still use it internally for decision logic (not UI). If found in future passes, rename to something neutral like `_hintDelivered`.

---

## 9. Suggested Next Step

**P27: CSS comment cleanup + compact header naming audit.**
Rename "Stage overlays" CSS section headers to "Compact header" or similar, audit `.practiceMiniStats` naming (it's no longer "mini" — it's the primary stats bar), and remove any remaining P15-era collision/prevention terminology from CSS comments. No functional changes — comment-only cleanup.
