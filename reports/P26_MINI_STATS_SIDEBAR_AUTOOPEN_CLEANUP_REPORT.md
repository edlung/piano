# P26 Mini Stats & Sidebar Auto-Open Cleanup Report

## 1. Summary

Removed the practice mini stats overlay (`#practiceMiniStats`) that floated over the timeline/canvas area, and disabled sidebar auto-expand on MIDI/Demo song load. Sidebar now stays collapsed until the user manually toggles it via the `#toggleSidebarButton`.

**Removed:**
- `#practiceMiniStats` DOM element with all nested `.miniStat` spans
- `updateMiniStats()` function and all call sites
- 8 `elements.*` entries (practiceMiniStats, miniMode, miniTempo, miniChunk, miniAccuracy, miniHits, miniMisses, miniExtras)
- `sidebarTouchedByUser` and `autoExpandedSidebarOnce` state flags
- Auto-expand logic block in `handleFirstLoad()`
- All `.practiceMiniStats` and `.miniStat` CSS rules (main + 3 responsive breakpoints)

**Preserved:**
- Sidebar stats (`#hitCount`, `#missCount`, `#extraCount`, `#accuracyValue`)
- Session summary banner (`#sessionSummaryBanner`)
- Timeline progress/chunk indicators
- Compact header layout
- Sidebar toggle button and manual toggle behavior
- Sidebar skip-link functionality

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Removed `#practiceMiniStats` div (9 lines) | Remove mini stats overlay DOM |
| `apps/web/src/main.js` | Removed 8 elements entries, 2 state flags, `updateMiniStats()` function, 3 call sites, auto-expand block in `handleFirstLoad()` | Remove mini stats JS + disable sidebar auto-open |
| `apps/web/styles.css` | Removed `.practiceMiniStats`, `.miniStat`, and responsive rules (3 breakpoints) | Cleanup unused CSS |
| `tests/e2e/app.spec.js` | Replaced auto-expand tests with collapsed-after-load tests; added sidebar open to Hand Modes, MIDI Export, Transpose `beforeEach` | Adapt tests to new sidebar behavior |
| `tests/e2e/ui-smoke.spec.js` | Replaced mini-stats visibility tests with "not attached" test; fixed sidebar icon expectation (✕ → ☰) | Adapt to removed overlay and no auto-expand |
| `tests/p9-practice-first-ux.test.js` | Updated section 2 to reflect removed state flags; renamed sections 3–5 to remove "mini stats" references | Keep tests accurate for underlying data logic |
| `tests/e2e/canvas-visual.spec.js-snapshots/*.png` | Updated 3 visual snapshots (demo-canvas-1280x720, demo-canvas-practice, demo-canvas-480x800) | Canvas viewport changed because overlay was removed |

## 3. Mini Stats Overlay Removal

### DOM removed
```html
<!-- REMOVED from apps/web/index.html -->
<div id="practiceMiniStats" class="practiceMiniStats" hidden>
  <span class="miniStat" id="miniMode">Демо</span>
  <span class="miniStat" id="miniTempo">100%</span>
  <span class="miniStat" id="miniChunk">-</span>
  <span class="miniStat" id="miniAccuracy">-</span>
  <span class="miniStat" id="miniHits">П:0</span>
  <span class="miniStat" id="miniMisses">М:0</span>
  <span class="miniStat" id="miniExtras">Л:0</span>
</div>
```

### JS removed
- **Elements**: `practiceMiniStats`, `miniMode`, `miniTempo`, `miniChunk`, `miniAccuracy`, `miniHits`, `miniMisses`, `miniExtras`
- **Function**: `updateMiniStats()` (~28 lines)
- **Call sites**: 3 removed (chunkSelect change, tempoSlider change, updateStats)

### CSS removed
- Main rules: `.practiceMiniStats` block (position absolute overlay), `.miniStat` block, `.miniStat[id="miniMode"]`, `.miniStat[id="miniAccuracy"]`
- 960px breakpoint: `.practiceMiniStats { flex-wrap: wrap; ... }`
- 640px breakpoint: `.practiceMiniStats`, `.miniStat`, `.miniStat[id="miniExtras"]`, `.miniStat[id="miniMisses"]`
- 480px breakpoint: `.practiceMiniStats`, `.miniStat[id="miniChunk"]`, `.miniStat[id="miniTempo"]`, `.miniStat[id="miniMode"]`, `.miniStat[id="miniAccuracy"]`, `.miniStat[id="miniHits"]`

### Stats preserved elsewhere
- Sidebar: `#hitCount`, `#missCount`, `#extraCount`, `#accuracyValue` — updated by `updateStats()`
- Session summary banner: `#sessionSummaryBanner` — shown after practice sessions
- Timeline: chunk progress bands remain

## 4. Sidebar Auto-Open Disabled

### Previous behavior (P9/P14)
- On first Demo/MIDI load, sidebar auto-expanded via `handleFirstLoad()`
- Flag `sidebarTouchedByUser` tracked whether user manually toggled sidebar
- Flag `autoExpandedSidebarOnce` guarded against double-expand

### New behavior (P26)
- Sidebar starts collapsed on fresh page load
- After Demo load: sidebar remains collapsed
- After MIDI load: sidebar remains collapsed
- User must click `#toggleSidebarButton` to open sidebar
- No auto-expand logic runs on song load

### Manual toggle behavior
- Sidebar opens/closes only via `#toggleSidebarButton` click
- If user opens sidebar manually, it stays open across song load
- If user closes sidebar manually, it stays closed across song load
- `aria-expanded` and icon (☰/✕) update correctly on toggle

### Skip-link behavior
- Skip-link to `#sidePanel` still opens sidebar and focuses the panel
- Uses same expand logic as before (button-independent)

## 5. Tests Updated

### Obsolete tests removed/inverted
| Test | Old expectation | New expectation |
|------|----------------|-----------------|
| "loading demo auto-expands sidebar" | `not.toHaveClass(sidebarCollapsed)`, `aria-expanded=true` | **Removed**, replaced with "sidebar stays collapsed after demo load" |
| "user sidebar choice before demo load is respected" | sidebar stays collapsed because user already toggled | **Replaced** with "manual open before demo stays open" and "manual close before demo stays closed" |
| "sidebar toggle collapses panel after demo auto-expands" | sidebar starts expanded (from auto-expand), click collapses | **Removed**, replaced with "sidebar toggle button visible after demo load" |
| "sidebar toggle icon changes after demo load" | icon = "✕" (auto-expanded) | icon = "☰" (stays collapsed) |
| "mini-stats becomes visible after demo load" | `toBeVisible()` | `not.toBeAttached()` |

### New tests added
- `sidebar stays collapsed after demo load` — fresh page → demo load → sidebar still collapsed
- `sidebar toggle button visible after demo load` — toggle present and visible
- `manual open before demo stays open after demo load` — open sidebar → load demo → stays open
- `manual close before demo stays closed after demo load` — open→close sidebar → load demo → stays closed

### Sidebar-open added to existing test beforeEach
- **Hand modes** tests: open sidebar to access `#handModeSelect`
- **MIDI export** tests: open sidebar to access `#exportMidiButton`
- **Transpose** tests: open sidebar to access `#transposeSelect`

### Updated test file: `tests/p9-practice-first-ux.test.js`
- Section 2: Replaced `sidebarTouchedByUser`/`autoExpandedSidebarOnce` flag tests with `_firstLoadHandled`-only test
- Sections 3–5: Renamed to remove "mini stats" from titles; preserved all data logic assertions (chunkLabel, summarizePractice, handModeLabel, notesForHandMode)

## 6. Visual Snapshots

### Changed snapshots
| Snapshot | Reason |
|----------|--------|
| `demo-canvas-1280x720-chromium-darwin.png` | Canvas viewport grew slightly because mini stats overlay was removed from `.stage` |
| `demo-canvas-practice-chromium-darwin.png` | Same — overlay no longer occupies top-right corner |
| `demo-canvas-480x800-chromium-darwin.png` | Same — overlay removed at narrow viewport too |

All 3 snapshots were regenerated with `--update-snapshots`. The diffs show only the removal of the overlay element — no rendering regressions in notes, piano roll, timeline, or keyboard.

## 7. Verification

| Command | Result | Notes |
|---------|--------|-------|
| `npm test` | 33 JS passed, 149 Python passed | All green |
| `npm run build` | Built in 225ms | No errors |
| `npm run test:e2e` | 110 passed | All green after test updates |
| `npm run test:visual` | 4 passed (snapshots updated) | Visual diffs expected — overlay removal |

## 8. Remaining UI Issues

### High
- Responsive layout: sidebar in mobile view uses `min(44vh,440px)` which may need tuning now that hand/transpose controls require sidebar open more often

### Medium
- The `modeHelp` element in the header still exists and shows mode guidance text — this is a compact alternative to the removed mini stats and works well

### Low
- E2E tests that use sidebar elements (Hand Modes, MIDI Export, Transpose) now explicitly open the sidebar in `beforeEach` — could be refactored to use a shared helper

## 9. Suggested Next Step

**P27: Practice mode UX polish** — review the practice flow end-to-end with sidebar collapsed by default:
- Ensure session summary banner positioning works correctly without the overlay
- Improve discoverability of sidebar when it contains essential controls (hand mode, transpose)
- Consider a visual indicator/hint if user plays in practice mode without ever opening the sidebar
