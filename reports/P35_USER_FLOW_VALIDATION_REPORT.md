# P35 User Flow Validation Report

**Date**: 2026-06-24
**Status**: ✅ PASS — no bugs found

---

## 1. Summary

Conducted a full end-to-end user flow validation after P22–P34 UI/audio changes. Verified the critical user path: page load → samples preload → MIDI load → play/practice → sidebar manual open → summary. No regressions found. All 340 tests (183 unit + 153 E2E non-visual + 4 visual) pass. No visual snapshot changes. Added one integrated smoke test covering the complete main user flow in sequence.

---

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `tests/e2e/app.spec.js` | Added P35 integrated smoke test (1 test, ~100 lines) | Single test covering complete main user flow from page load through sidebar to summary |
| `docs/UI_REGRESSION_CHECKLIST.md` | Updated sections 4, 6; added section 8 "Main User Flow"; renumbered sections 9→12; added last-updated date | Removed outdated references to removed UI elements (Practice mini-stats, Next Step Hint, Next Recommended Chunk); added P35 flow checklist |
| `reports/P35_USER_FLOW_VALIDATION_REPORT.md` | This report | Required deliverable |

---

## 3. Existing Coverage Audit

| Flow | Already covered by | Gap | Action |
|------|-------------------|-----|--------|
| Page load (title, canvas, keyboard) | `app.spec.js` → "Initial page load" | None | — |
| No Demo button | `app.spec.js` L82–89, `ui-smoke.spec.js` L47–49 | None | — |
| MIDI/Импорт button hit areas | `app.spec.js` → "P31 MIDI/Import hit-area" | None | — |
| MIDI/Импорт DOM order | `app.spec.js` L92–132 | None | — |
| Preload no-console errors | `ui-smoke.spec.js` → "Full page stability" | None | — |
| Demo fixture load | `app.spec.js` → "Demo song" | None | — |
| Mode select contains all 3 options | **Not explicitly tested** | No single assertion for all three labels | Added in P35 integrated test |
| Просмотр mode (formerly Демо) | `app.spec.js` L284–308 | Only tested switching, not label text | Added label assertion in P35 |
| Практика mode | `app.spec.js` L284–301 | None | — |
| Ожидание mode | `app.spec.js` L304–308 | None | — |
| Sidebar manual open | `app.spec.js` → "Sidebar panel" | Extensive coverage (12 tests) | — |
| Sidebar stays collapsed after load | `app.spec.js` L406–428 | None | — |
| Session summary | `ui-smoke.spec.js` → "Session summary" | None | — |
| Loop toggle | `app.spec.js` → "Loop toggle" | None | — |
| Count-in toggle | `app.spec.js` → "Count-in and metronome" | None | — |
| Metronome toggle | `app.spec.js` → "Count-in and metronome" | None | — |
| Responsive narrow header | `app.spec.js` → "P30 narrow header layout" | Extensive (13 tests across 4 viewports) | — |
| No NextStepHint/mini stats/next recommended | `ui-smoke.spec.js` L117–142 | None | — |
| Hand mode / transpose in sidebar | `app.spec.js` → "Hand modes" and "Transpose" | None | — |
| **Complete sequential user flow** | **Not covered** | No test walks through all steps in a single session | **Added P35 integrated test** |

---

## 4. Integrated Flow Test

### Test name
`main user flow: load song, practice controls, sidebar, summary`

### Location
`tests/e2e/app.spec.js` → "P35 Main user flow" describe block

### Steps covered
1. Open page → assert no `#demoSongButton` in DOM
2. Mode select: all three options present (`Просмотр`, `Практика`, `Ожидание`), internal value `demo` shows user-facing `Просмотр`
3. Sidebar starts collapsed (`.sidebarCollapsed`, `aria-expanded="false"`)
4. Load demo fixture via `loadDemoSong()` helper → Play enabled
5. Sidebar stays collapsed after load (P26: no auto-open)
6. Loop toggle (click → `aria-pressed="true"` → click → `"false"`)
7. Отсчёт toggle (check → uncheck)
8. Метроном toggle (check → uncheck)
9. Switch to Практика → mode help: "Играйте вместе"
10. Play → pause icon appears → Stop → play icon returns
11. Accuracy shows percentage after stop
12. Sidebar manual open → `aria-expanded="true"`, title "Закрыть панель"
13. Hand mode / transpose / stats visible and populated
14. No NextStepHint, no mini stats, no next recommended block (all removed in P26)
15. No unexpected `pageerror` events during entire flow
16. Switch back to Просмотр → label is "Просмотр", not "Демо"

### What intentionally NOT tested
- Audio output (no sound assertions)
- Real MIDI file upload (uses test-only hook)
- Timing-sensitive assertions (uses short play/stop)
- Pixel-level canvas rendering (covered by separate `canvas-visual.spec.js`)
- Backend API calls (static server only)
- Cross-browser (Chromium only via Playwright config)

---

## 5. Bugs Found / Fixed

**None.** The validation revealed zero regressions.

Notable observations:
- `piano/salamander-multi/manifest.json` returns 404 in static server — expected, piano samples are for full backend environment; audio engine falls back to synth gracefully
- `src/types.js` import reference returns 404 — expected, it's a Vite-resolved import that doesn't map to a real file in static serving; no runtime impact
- Python http.server `BrokenPipeError` / `ConnectionResetError` in test output — standard noise from Playwright closing connections rapidly; no functional impact

---

## 6. Docs Update

Updated `docs/UI_REGRESSION_CHECKLIST.md`:
- Added "Last updated: 2026-06-24 (P35 validation)"
- Section 4 (Practice Flow): removed outdated references to Practice mini-stats bar and "Следующий фрагмент" recommendation; added mode help text specifics
- Section 6 (Sidebar): expanded with P26 sidebar behavior details, removed overlay references
- **New Section 8**: "Main User Flow (P35)" — checklist items mirroring the integrated test, with automated test reference
- Renumbered sections 9→12 accordingly

---

## 7. Tests / Verification

| Command | Result | Important Output |
|---------|--------|------------------|
| `npm test` | ✅ PASS | 34 JS + 149 Python = 183 total, 0 failed |
| `npm run build` | ✅ PASS | Built 38 modules in 225ms, no warnings |
| `npm run test:e2e:nonvisual` | ✅ PASS | 153 passed (44.0s) |
| `npm run test:visual` | ✅ PASS | 4 passed (2.7s), no snapshot changes |
| `npm run test:e2e -- --grep "P35"` | ✅ PASS | 1 passed (P35 integrated flow, 1.3s) |

**Total**: 340 tests, 0 failures.

---

## 8. Visual Snapshots

| Snapshot | Changed? |
|----------|----------|
| `empty-canvas.png` | Not changed |
| `demo-canvas.png` | Not changed |
| `practice-canvas.png` | Not changed |
| `demo-canvas-480x800.png` | Not changed |

All 4 snapshots match existing baselines on macOS (darwin).

---

## 9. Remaining Risks

### High
- **None.** All core user flows verified and covered by automated tests.

### Medium
- **Samples manifest 404 in static mode**: `piano/salamander-multi/manifest.json` is not served by the static Python server. The audio engine falls back to synth, but if piano samples were needed for production without a full backend, the static server config would need updating.
- **CI Linux visual baselines**: Not re-verified in this pass (local macOS only). If visual tests pass on macOS, Linux baselines may need separate update if rendering differs.

### Low
- **`src/types.js` 404**: Harmless in static serving (Vite resolves it at build time). Only visible in dev/static mode logs.
- **Mode help `srOnly` class**: Mode help text is screen-reader only. Manual testing should confirm screen readers announce mode changes correctly after P34 rename.
- **Session summary visibility**: Very short practice sessions (<1s of playback) may not trigger summary banner — acceptable behavior.

---

## 10. Suggested Next Step

**P36: Release checklist / deploy prep.** With P1–P35 complete, the product is stable:
- All 340 tests green
- Full user flow verified
- No known regressions
- UI is consistent (Russian labels, compact header, on-demand sidebar, no floating overlays)

Recommended:
1. Create a release checklist (`docs/RELEASE_CHECKLIST.md`)
2. Verify production build (`npm run build` artifacts in `storage/static/`)
3. Test with full backend (`npm start` + `npm run dev`) for Save Project / Open Neothesia / Audio Import flows
4. Docker build verification
5. Environment variable audit (`.env.example`, `.env.prod.example`, `.env.prod.ci.example`)
6. Tag `v1.0.0-rc1` if ready
