# P21 Lit Components Decision Report

**Date:** 2026-06-24
**Author:** Claude (P21 UI Architecture Cleanup)
**Decision:** Option A — Remove unused Lit components

---

## 1. Summary

All three Lit components (`piano-keyboard`, `practice-stats`, `chord-display`) were **hidden** (`hidden` attribute) in the HTML, had fully functional **duplicate legacy DOM** in `main.js`, and were **not referenced programmatically** anywhere. No tests depended on them. The `lit` ^3.3.3 dependency existed solely for these three unused files.

**Action taken:** Removed all three component files, their `<script>` tags and hidden DOM elements from `index.html`, removed `lit` from `package.json`, and cleaned up the E2E smoke test's lit-related error filter.

**Result:** Bundle reduced, dependency tree simplified, zero visual/functional change. All tests pass (33 JS, 149 Python, 109 E2E, 4 visual snapshots unchanged).

---

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Removed 3 `<script type="module">` tags (piano-keyboard, practice-stats, chord-display) | Dead imports — components were hidden and unused |
| `apps/web/index.html` | Removed 3 hidden custom element tags (`<piano-keyboard>`, `<practice-stats>`, `<chord-display>`) | Dead DOM — `hidden` attribute made them invisible; legacy DOM handles the same UI |
| `apps/web/src/components/piano-keyboard.js` | **Deleted** | Dead code — legacy `buildKeyboard()` + `updateKeyboard()` in main.js provides on-screen keyboard |
| `apps/web/src/components/practice-stats.js` | **Deleted** | Dead code — legacy `updateStats()` + sidebar `<dl>` elements (`hitCount`, `missCount`, etc.) provide practice stats |
| `apps/web/src/components/chord-display.js` | **Deleted** | Dead code — legacy `updateHarmonyUi()` + `chordStrip` element provide chord display |
| `package.json` | Removed `"lit": "^3.3.3"` from dependencies | Only consumer was the three deleted component files |
| `tests/e2e/ui-smoke.spec.js` | Removed `lit` specifier resolution error filter (2 occurrences) | No longer needed — `lit` is not imported by any module |

---

## 3. Lit Components Audit

| Component | Current Status | Duplicate Legacy UI | Risk (Remove) | Risk (Wire Up) | Decision |
|-----------|---------------|---------------------|---------------|----------------|----------|
| `piano-keyboard` | Hidden in HTML. Renders 2-octave keyboard (C4–B5) with mouse/touch/keyboard input. Fires `noteon`/`noteoff` CustomEvents. | `buildKeyboard()` (main.js:1912–1941) builds DOM keys. `handleVirtualKeyDown/Up`, `updateKeyboard()`, `triggerInputPitch()` handle input. Fully functional. | **Very Low** — no programmatic references, no tests, hidden tag | **Medium** — would need to wire CustomEvents into existing `triggerInputPitch()` flow, test MIDI/computer-keyboard integration, risk snapshot changes | **Remove** |
| `practice-stats` | Hidden in HTML. Displays hits/misses/extras/accuracy with color-coded accuracy bar. | `updateStats()` (main.js:2118–2126) updates sidebar `<dl>` elements (`hitCount`, `missCount`, `extraCount`, `accuracyValue`). `updateMiniStats()` also shows same data in practice banner. | **Very Low** — no programmatic references, no tests, hidden tag | **Medium** — would need to update `updateStats()` to set attributes on the Lit element instead of DOM elements, risk snapshot changes in sidebar | **Remove** |
| `chord-display` | Hidden in HTML. Displays key label and chord badges with confidence coloring. | `updateHarmonyUi()` (main.js:2431–2448) renders chords into `chordStrip` `<p>` as text with `formatChord()`. `keyValue` and `chunkChordValue` elements show key/chord info. | **Very Low** — no programmatic references, no tests, hidden tag | **Medium-High** — chord data flow is complex (select chunk → filter chords → format), Lit element uses JSON attribute which is fragile, risk snapshot changes | **Remove** |

---

## 4. Decision Rationale

### Why Option A (Remove)

1. **Zero runtime usage.** All three components had the `hidden` HTML attribute and were never made visible. No code in `main.js` queries them by tag name, sets their attributes, or listens for their events.

2. **Duplicate legacy DOM is proven.** The legacy implementations have been working and maintained through P0–P20. They are battle-tested by existing E2E and visual snapshot tests.

3. **No test coverage for Lit components.** No unit, integration, E2E, or visual test references these components. Removing them cannot break any test.

4. **Bundle impact is real but small.** The `lit` library (~16 kB gzipped) was included in the production bundle solely for these three unused files. Removal eliminates this dependency entirely.

5. **Git history preserves the code.** If Lit migration is revisited in the future, the components can be restored from git history and evaluated against the then-current codebase.

### Why NOT Option B (Keep but document)

Keeping dead code adds ongoing maintenance burden:
- `lit` stays as a dependency requiring updates and security audits
- Developers may wonder if these components should be used
- Bundle includes unused library code
- Documentation alone doesn't reduce technical debt

### Why NOT Option C (Wire one component)

Wiring even one component (`practice-stats` being the most plausible) would require:
- Modifying `updateStats()` to set Lit element attributes instead of DOM `textContent`
- Testing that the Lit rendering matches the existing DOM output exactly
- Risk of visual snapshot diffs in the sidebar
- Risk of timing issues (Lit renders asynchronously via `lit-html`)
- The benefit is marginal — the legacy `<dl>` is simpler, faster (no virtual DOM), and already tested

---

## 5. Bundle / Runtime Impact

### Before (with lit)

```
storage/static/assets/index-*.js    ~135 kB estimated (with lit ~16 kB gzipped overhead)
```

### After (without lit)

```
storage/static/assets/index-C8T68E84.js    118.64 kB (gzip: 35.51 kB)
storage/static/assets/index-Ch1uVpHo.css    36.01 kB (gzip:  7.58 kB)
storage/static/index.html                   27.96 kB (gzip:  6.49 kB)
```

**Modules transformed:** 38 (down from ~42 with lit and 3 component files)

**Runtime impact:** None. No code was executing from the Lit components (they were hidden, and their `customElements.define()` calls ran but the elements were never interacted with). Removing them eliminates:
- 3 ES module loads at startup
- `lit` library parsing and initialization
- 3 `customElements.define()` registrations
- 3 `LitElement.connectedCallback()` calls (which added pointer event listeners, now also removed)

### Cleanup after removal

```sh
npm uninstall lit   # optional — already removed from package.json
```

The empty `apps/web/src/components/` directory was also removed.

---

## 6. main.js Seam Audit

`main.js` is ~3055 lines. Below are low-risk extraction candidates identified during the audit. No extractions were performed — this is a forward-looking map only.

| Candidate | Current Functions | Dependencies | Risk | Recommended Future Module |
|-----------|-------------------|-------------|------|---------------------------|
| **Auth UI controller** | `setAuthMode()`, `handleAuthButtonClick()`, `handleAuthSubmit()`, `updateAuthUi()`, `_authMode` variable | `auth-client.js` (login, logout, register, isAuthenticated, getStoredUser, onAuthChange), DOM elements | **Low** — self-contained, pure UI orchestration, already tested via `auth-client.test.js` | `ui/auth-controller.js` |
| **Project dialog controller** | `handleSaveProject()`, `handleOpenProjectDialog()`, `renderProjectList()`, `handleLoadProject()` | `project-store.js` (buildProjectSnapshot, saveProject, loadProject, listProjects, restoreProjectState), DOM elements, `state` | **Low** — already modularised in project-store.js, UI is just rendering | `ui/project-dialog.js` |
| **Practice overlay controller** | `showNextStepHint()`, `dismissNextStepHint()`, `showSessionSummary()`, `dismissSessionSummary()`, `updateNextRecommendedChunk()`, `selectNextRecommendedChunk()` | DOM elements, `state`, `nextTutorChunk()`, tutor.js | **Low** — P9/P14 code is well-isolated, already tested in `p9-practice-first-ux.test.js` and `p14-progress-first-ux.test.js` | `ui/practice-overlay.js` |
| **Dialog helpers** | `closeDialogOnEscape()`, `closeDialogOnBackdrop()`, `showConfirmDialog()` | DOM elements only | **Very Low** — pure utility, no state dependencies | `ui/dialog-utils.js` |
| **Keyboard UI** | `buildKeyboard()`, `updateKeyboard()`, `handleVirtualKeyDown()`, `handleVirtualKeyUp()`, `flashKey()` | `state.activePitches`, DOM elements, `audio`, `piano-utils.js` | **Low** — already a distinct subsystem, ~80 lines | `ui/virtual-keyboard.js` |
| **Timeline renderer** | `renderTimelineChunks()`, `renderTimelineBars()`, `renderTimelineSelection()`, `updateTimelineUi()`, `handleTimelinePointerDown/Move()`, `handleRangePointerUp()` | `state` (arrangement, barSelection, progress), DOM elements, `piano-utils.js` | **Medium** — intertwined with playback state (`currentBeat()`), careful decoupling needed | `ui/timeline.js` |
| **Canvas renderer helpers** | `drawGrid()`, `drawBarSelection()`, `drawCountIn()`, `drawRollBackground()`, `drawNoteLabel()`, `noteFillStyle()`, `fillRoundedRect()`, `strokeRoundedRect()`, `roundedRectPath()`, `resizeCanvas()`, `themeColor()`, `themeRgb()` | `ctx` (canvas 2D context), `piano-utils.js`, `piano-roll-view.js`, CSS custom properties | **Medium** — pure rendering functions, but depend on `ctx` singleton and `state` for beat position | `ui/canvas-renderer.js` |
| **Progress UI helpers** | `updateProgressUi()`, `updateHarmonyUi()`, `updateReviewUi()`, `updateTutorUi()`, `updateExercisesUi()`, `updateEditor()`, `updateAudioJobUi()`, `updateAudioPreview()` | `state`, DOM elements, multiple helper modules | **Medium** — each function updates a sidebar section; well-scoped but numerous | `ui/sidebar-controller.js` |
| **Mini stats** | `updateMiniStats()` | `state`, DOM elements, `summarizePractice()`, `summarizeProgress()` | **Very Low** — single function, pure DOM update | `ui/mini-stats.js` |
| **Mode help** | `updateModeHelp()` | `elements.modeSelect`, `elements.modeHelp`, `announce()` | **Very Low** — 10 lines, pure UI | (inline, too small to extract) |
| **First load handler** | `handleFirstLoad()` | `state`, `showNextStepHint()`, `announce()`, sidebar toggle | **Very Low** — 30 lines, single call site | (inline, too small to extract) |

**Summary:** ~8 candidates are low/very-low risk for future extraction. The top-3 safest are: **dialog helpers**, **mini stats**, and **auth UI controller**. Timeline renderer and canvas renderer are the highest-value but medium-risk — they would benefit most from extraction but need careful testing.

---

## 7. Tests / Verification

| Command | Result | Notes |
|---------|--------|-------|
| `npm test` (JS) | **33 passed, 0 failed** | All unit tests green |
| `npm test` (Python) | **149 passed, 47 subtests passed** | All backend tests green |
| `npm run build` | **Build succeeded** | 38 modules, 118.64 kB JS, 36.01 kB CSS. No lit in bundle |
| `npm run test:e2e` | **109 passed** (26.4s) | Full E2E suite green. Chrome on macOS |
| `npm run test:visual` | **4 passed** (2.2s) | Canvas snapshots unchanged — confirms zero visual impact |
| Visual inspection | **No diffs** | Hidden elements don't render — removing them is invisible |

---

## 8. Remaining UI Architecture Debt

### High

- **`main.js` is ~3055 lines monolithic.** Contains ~15 distinct UI subsystems (playback, canvas rendering, keyboard input, MIDI, editor, review, auth, projects, audio import, timeline, practice overlays, stats, harmony, tutor, latency). Extraction is safe in principle but needs methodical per-subsystem approach.

### Medium

- **Lit migration deferred indefinitely.** The Lit experiment showed the component model works (CustomEvents, attributes, reactive rendering) but didn't reach feature parity with the legacy DOM. If component-based architecture is desired in the future, start with a single greenfield feature rather than rewriting existing UI.
- **No shared UI component library.** Buttons, toggles, dialogs, stats grids are all built ad-hoc with `document.createElement()` or static HTML. A lightweight set of factory functions (not a framework) could reduce duplication.
- **CSS uses BEM-like conventions inconsistently.** Some elements use descriptive classes (`.sidebarSection`, `.timelineChunkBand`), others rely on ID selectors.

### Low

- **`elements` object has ~180 DOM references.** A DOM registry pattern could make this more manageable as subsystems are extracted.
- **`state` object is a flat bag of ~35 properties.** As subsystems extract, each can own its portion of state.
- **`announce()` accessibility helper is used ad-hoc.** A dedicated a11y module could centralize screen-reader announcements with message dedup and priority.
- **E2E smoke test no longer filters "lit" errors.** Cleaned up in this P21 — no further action needed.

---

## 9. Suggested Next Step

**P22: Extract low-risk pure utilities from main.js**

Start with the three safest candidates identified in the seam audit:
1. `ui/dialog-utils.js` — `closeDialogOnEscape()`, `closeDialogOnBackdrop()`, `showConfirmDialog()`
2. `ui/mini-stats.js` — `updateMiniStats()`
3. `ui/virtual-keyboard.js` — `buildKeyboard()`, `updateKeyboard()`, flash and event handlers

These are pure DOM utilities with no state dependencies, well-tested indirectly via E2E, and extraction would remove ~200 lines from `main.js` with near-zero risk. Each extraction should:
- Copy functions verbatim into new module
- Import and re-export from `main.js`
- Run full test suite to confirm no regressions
- Commit each extraction separately for clean git history
