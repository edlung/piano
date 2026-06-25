# P9 Practice-First UX Report

## 1. Summary

Added four practice-first UX improvements that help users understand how to start training immediately after loading a song:

- **First-time guidance**: Non-blocking hint after first successful Demo/MIDI/Audio load with next-step instruction
- **Practice mini stats overlay**: Small stats strip in stage area showing mode, tempo, chunk, accuracy, hits/misses/extras
- **Sidebar auto-expand**: Sidebar automatically opens on first successful load (respects manual toggle)
- **Mode guidance**: Short Russian help text next to mode select explaining each mode

All changes are additive/minimal — no backend changes, no React migration, no canvas renderer changes, no practice engine changes.

---

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Added `#nextStepHint`, `#practiceMiniStats`, `#modeHelp` DOM elements | New UI containers for P9 features |
| `apps/web/styles.css` | Added `.nextStepHint`, `.practiceMiniStats`, `.miniStat`, `.modeHelp` styles | Visual styling for new elements |
| `apps/web/src/main.js` | Added session state flags (`nextStepHintShown`, `sidebarTouchedByUser`, `autoExpandedSidebarOnce`, `_firstLoadHandled`) | Track P9 session state |
| `apps/web/src/main.js` | Added `elements` references for new DOM nodes | Wire up JS → DOM |
| `apps/web/src/main.js` | Added `showNextStepHint()`, `dismissNextStepHint()`, `updateMiniStats()`, `updateModeHelp()`, `handleFirstLoad()` | Core P9 feature logic |
| `apps/web/src/main.js` | Modified `toggleSidebar()` — sets `sidebarTouchedByUser` | Respect manual toggle |
| `apps/web/src/main.js` | Modified `startPlayback()` — calls `dismissNextStepHint()` | Hint hides on Play |
| `apps/web/src/main.js` | Modified `updateUi()` — calls `handleFirstLoad()`, `updateModeHelp()` | Trigger P9 features on song load |
| `apps/web/src/main.js` | Modified `updateStats()` — calls `updateMiniStats()` | Keep mini stats in sync |
| `apps/web/src/main.js` | Modified `setTempoPercent()` — calls `updateMiniStats()` | Tempo changes reflected |
| `apps/web/src/main.js` | Modified chunk change handler — calls `updateMiniStats()` | Chunk changes reflected |
| `apps/web/src/main.js` | Added `updateModeHelp()` initial call on page load | Show default mode help |
| `apps/web/src/main.js` | Added event listeners: `nextStepHintClose` click, `modeSelect` change | Interactive behavior |
| `tests/p9-practice-first-ux.test.js` | New test file (5 test groups) | Verify P9 feature logic |

---

## 3. First-Time Guidance

### Implementation

- `#nextStepHint` — a `<div>` inside `.stage`, positioned above the timeline bar
- Default text: "Готово. Нажмите ▶ Demo, чтобы послушать, или выберите Practice, чтобы тренироваться."
- Close button (×) for manual dismissal
- Fade-in animation (300ms ease-out)

### When shown

- After first successful load of any song/arrangement in the current browser session
- Triggered by `handleFirstLoad()` inside `updateUi()`
- Guarded by `state.nextStepHintShown` (session-only, in-memory) — never repeats in same session

### When hidden/dismissed

- User clicks × close button → `dismissNextStepHint()` sets `hidden`
- User presses Play → `dismissNextStepHint()` called from `startPlayback()`
- Once dismissed, stays hidden for rest of session
- `state.nextStepHintShown = true` prevents re-show

### Session behavior

- State is purely in-memory (`state.nextStepHintShown`) — resets on page reload
- No localStorage dependency
- No spam on repeated loads

---

## 4. Practice Mini Stats

### Fields shown

| Field | Element ID | Content |
|-------|-----------|---------|
| Mode | `#miniMode` | Demo / Practice / Wait |
| Tempo | `#miniTempo` | e.g. "100%" |
| Chunk | `#miniChunk` | Chunk name or "Full" |
| Accuracy | `#miniAccuracy` | e.g. "85%" or "-" in Demo |
| Hits | `#miniHits` | e.g. "H:7" or "H:-" in Demo |
| Misses | `#miniMisses` | e.g. "M:2" or "M:-" in Demo |
| Extras | `#miniExtras` | e.g. "E:1" or "E:-" in Demo |

### Where displayed

- `#practiceMiniStats` — absolutely positioned in top-right corner of `.stage` (z-index: 5)
- Translucent background with backdrop blur, non-interactive (`pointer-events: none`)
- Hidden when no arrangement loaded (`[hidden]` attribute)

### Update mechanism

- `updateMiniStats()` reads live state from `state.stats`, `state.tempoPercent`, `elements.modeSelect.value`, `selectedChunk()`
- Called from: `updateStats()` (every stats refresh), `setTempoPercent()` (tempo change), chunk change handler, `updateUi()` (indirectly via updateStats)

### Demo vs Practice/Wait behavior

- Demo mode: accuracy shows "-", hits/misses/extras show "H:-", "M:-", "E:-" — muted/empty
- Practice/Wait mode: live values from `state.stats` via `summarizePractice()`

---

## 5. Sidebar Auto-Expand

### Implementation

- `state.sidebarTouchedByUser` — set to `true` in `toggleSidebar()` whenever user clicks the toggle button
- `state.autoExpandedSidebarOnce` — set to `true` after first auto-expand
- `handleFirstLoad()` checks both flags: only auto-expands if neither is true
- If sidebar is already expanded (`!collapsed`), skip the toggle

### Manual toggle respect

- If user clicks sidebar toggle BEFORE any song load → `sidebarTouchedByUser = true` → no auto-expand
- If user clicks sidebar toggle AFTER auto-expand → sidebar toggles normally, `sidebarTouchedByUser = true` → future loads won't re-expand
- The auto-expand happens exactly once per session (`autoExpandedSidebarOnce` gate)

### Aria behavior

- `aria-expanded` on toggle button updated to `"true"` when auto-expanding
- Toggle icon text updated to `"✕"` (close icon)
- Title updated to `"Hide Panel"`

---

## 6. Mode Guidance

### Texts added

| Mode | Russian text |
|------|-------------|
| Demo | "Слушайте и смотрите ноты." |
| Practice | "Играйте вместе, ошибки считаются." |
| Wait | "Песня ждёт правильные ноты." |

### Update mechanism

- `updateModeHelp()` reads `elements.modeSelect.value`, sets `elements.modeHelp.textContent`
- Called on: mode select `change` event, `updateUi()` (song load), page init
- Styled as small muted text inline with toolbar, max-width 20ch with ellipsis overflow

---

## 7. Tests / Verification

| Command | Result | Important output |
|---------|--------|-----------------|
| `node tests/run-all.mjs` | 31 passed, 0 failed | `P9 Practice-First UX tests passed.` |
| `npm run build` | Built in 221ms | 3 assets output to `storage/static/` |

New test file: `tests/p9-practice-first-ux.test.js` — 5 test groups:
1. Mode guidance: mode → help text mapping (texts exist, are Russian, contain key words)
2. Session state flags: initial values, first-load transition, manual toggle lockout
3. Practice mini stats: chunk labels, hand mode labels, notes filtering, practice summary
4. Demo vs Practice mode: stats behaviour difference
5. Tempo percent: valid range and default value

---

## 8. Remaining UI Issues

### High

- No remaining high-priority issues identified from P9 scope

### Medium

- Mini stats overlay may overlap with timeline bar on very narrow viewports (responsive not yet tuned)
- Next-step hint only supports Russian; no i18n mechanism
- Mode help text truncated on narrow toolbars

### Low

- Mini stats position is fixed top-right — could be made configurable
- No animation on mini stats value changes (could add subtle transitions)
- Mode help text is static — could be extended with tooltip on hover

---

## 9. Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| `handleFirstLoad()` fires on every `updateUi()` call until `_firstLoadHandled` is set | Low | Guarded by `_firstLoadHandled` boolean — fires exactly once |
| Mini stats overlay overlaps piano roll notes | Low | Positioned in top-right corner, translucent, non-interactive — doesn't block notes or input |
| Sidebar auto-expand may resize canvas unexpectedly | Low | `scheduleDraw()` is called after expand to re-render canvas at new size |
| DOM queries for `#practiceMiniStats` etc. return null if HTML not updated | Low | All elements exist in `index.html` at build time; verified by successful build |
| Mode help text length on narrow screens | Low | Clamped with `text-overflow: ellipsis` and `max-inline-size: 20ch` |

---

## 10. Suggested Next Step

**P10: Progress-First UX** — improve how users see their learning progress without opening the sidebar:
- Add a progress bar or mini mastery indicator on chunks in the timeline
- Show "next recommended chunk" highlight directly on the piano roll
- Add a "session summary" toast after finishing practice (accuracy trend, chunks completed)
- Continue the overlay pattern established in P9
