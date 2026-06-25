# P18 Canvas Visual Snapshots Report

## 1. Summary

Added 4 minimal Playwright visual snapshot tests for the piano roll `<canvas>` element. These catch major visual regressions in canvas rendering — missing notes, grid lines, beat/bar markers, octave labels, and playhead — that DOM-based tests cannot detect.

Snapshots are stable in Chromium headless on macOS. Tests are tagged `@visual` and excluded from Linux CI via `--grep-invert "@visual"` because Playwright screenshot filenames include the OS suffix (`-darwin` vs `-linux`).

**No app UI, canvas renderer, or business logic was changed.**

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `tests/e2e/canvas-visual.spec.js` | Added (new file) | 4 visual snapshot tests for piano roll canvas |
| `tests/e2e/canvas-visual.spec.js-snapshots/` | Added (new directory, 4 PNG files) | Baseline screenshots for snapshot comparison |
| `package.json` | Added `test:visual` script, updated `test:e2e` to exclude `@visual` | Separate commands for visual vs regular E2E |
| `.github/workflows/test.yml` | Added `--grep-invert "@visual"` to E2E step | Exclude visual tests from Linux CI |
| `docs/UI_REGRESSION_CHECKLIST.md` | Added section 11 | Document visual snapshot coverage and usage |

## 3. Playwright Screenshot Audit

### Method
- Used `expect(locator).toHaveScreenshot()` targeting `#rollCanvas` only (not full page)
- Narrow scope: canvas element only, no surrounding UI chrome
- `animations: "disabled"` option to pause any CSS transitions/animations

### Viewport / Device Scale
- Default viewport: **1280×720** (Playwright `devices["Desktop Chrome"]`)
- Device scale factor: **1** (headless Chromium default)
- Responsive test: **480×800** via `page.setViewportSize()`
- Canvas internal resolution uses `devicePixelRatio`; at scale factor 1, canvas pixels = CSS pixels

### Stability Decisions
- Canvas rendering after Demo load is **synchronous**: `rebuildArrangement()` calls `draw()` directly (not via `requestAnimationFrame`)
- Playhead is **deterministic when stopped**: `currentBeat()` returns `state.beatAtStart` (0 after load)
- No Play button / active animation snapshots — only stopped/idle states
- Wait condition: `expect(page.locator("#playButton")).not.toBeDisabled()` confirms song loaded and canvas drawn
- Colors come from CSS `:root` custom properties — deterministic in headless Chrome
- No time-dependent dynamic elements in the canvas snapshot area

### Snapshot Storage
- **Directory**: `tests/e2e/canvas-visual.spec.js-snapshots/` (Playwright default location: `<test-file>-snapshots/`)
- **Naming**: `<name>-chromium-darwin.png` (auto-suffixed with browser + OS)
- **4 baseline files** totalling ~200 KB

## 4. Snapshot Tests Added

| # | Test | Viewport | Target | Purpose |
|---|------|----------|--------|---------|
| 1 | Empty piano roll canvas | 1280×720 | `#rollCanvas` | Catches empty-state rendering regressions: background color, placeholder text |
| 2 | Demo loaded piano roll canvas | 1280×720 | `#rollCanvas` | Catches note rectangles, grid lines, beat/bar markers, octave labels, playhead line |
| 3 | Practice mode piano roll canvas | 1280×720 | `#rollCanvas` | Catches mode-related visual changes (if any introduced in future) |
| 4 | Responsive small canvas at 480×800 | 480×800 | `#rollCanvas` | Catches adaptive visible-beat count, label readability at narrow widths |

### Test 1: Empty state
- Opens app, waits for canvas visibility
- Verifies canvas has dimensions (width > 100, height > 100)
- Snapshots the empty canvas with placeholder text "Загрузи MIDI-файл, чтобы увидеть падающие ноты."

### Test 2: Demo loaded
- Clicks "Демо" button
- Waits for Play button to become enabled (confirms `rebuildArrangement()` completed and `draw()` was called)
- Snapshots canvas with notes, grid, beat markers, and playhead

### Test 3: Practice mode
- Loads Demo, then switches mode select to "Практика"
- Snapshots canvas — currently renders identically to Demo mode (same arrangement), but catches future mode-specific rendering changes

### Test 4: Responsive narrow
- Sets viewport to 480×800 before loading
- Loads Demo
- Snapshots canvas — at this width, visible beats adapt from 16 → fewer (based on `visibleBeatsForSize()`), labels may be smaller or hidden

## 5. Snapshot Stability / Tolerance

### Options Used
- `animations: "disabled"` — Playwright built-in, pauses CSS animations before capture
- No explicit `maxDiffPixelRatio` or `threshold` set — relies on Playwright defaults (strict pixel comparison)

### Stability Results
- **First run** (`--update-snapshots`): 4 passed, 4 baselines generated
- **Second run** (no update): 4 passed, 0 diff — **baselines match exactly**
- Snapshots are stable with zero pixel diff on re-run

### Known Limitations
- **Platform-specific**: Snapshots are `-chromium-darwin`. Running on Linux produces `-chromium-linux` and requires separate baselines. CI excludes these tests via `--grep-invert "@visual"`.
- **Font rendering**: Uses `system-ui` font — minor anti-aliasing differences possible across OS versions or font configurations
- **Canvas anti-aliasing**: Subpixel rendering may differ slightly across GPU/driver combinations
- **Theme variables**: Colors read from CSS `:root` custom properties — if theme changes, all snapshots need update

## 6. CI Decision

**Excluded from Linux CI.**

Reason: Playwright screenshot filenames include the OS suffix (`-darwin` on macOS, `-linux` on Linux). Snapshots committed to the repo are macOS-specific. Running on Linux CI would fail with "snapshot doesn't exist" because it looks for `-chromium-linux.png` files.

Mitigation implemented:
- `package.json` `test:e2e` script uses `--grep-invert "@visual"` to skip visual tests
- `.github/workflows/test.yml` E2E step also uses `--grep-invert "@visual"`
- Visual tests run locally via `npm run test:visual`
- To enable on Linux CI: generate `-linux` baselines by running `--update-snapshots` on a Linux runner, commit them alongside `-darwin` baselines

## 7. Docs Update

Added **Section 11: Automated Canvas Visual Snapshots (P18)** to `docs/UI_REGRESSION_CHECKLIST.md` covering:
- Test file location and run commands
- Table of what each snapshot covers
- What is NOT covered (playback animation, selection highlights, theme variants, cross-browser)
- CI integration note (excluded from Linux CI, how to enable)

## 8. Checks / Verification

| Command | Result | Notes |
|---------|--------|-------|
| `npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js --update-snapshots` | **4 passed** | Generated 4 baseline snapshots |
| `npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js` | **4 passed** | Confirmed stability — zero diff on re-run |
| `npx playwright test --config=playwright.config.js --grep-invert "@visual" --list` | **103 tests** in 2 files | Visual tests correctly excluded from listing |
| `node tests/run-all.mjs` | **33 passed, 0 failed** | All JS unit tests pass |
| `npx vite build` | **Build OK** (242ms) | Frontend compiles cleanly |
| `npx playwright test --config=playwright.config.js --grep-invert "@visual"` | **96 passed, 7 failed** | 7 failures are pre-existing (sidebar, transpose, editor, timeline — unrelated to P18) |

Snapshot files generated:
```
tests/e2e/canvas-visual.spec.js-snapshots/
├── empty-canvas-chromium-darwin.png       (27 KB)
├── demo-canvas-chromium-darwin.png        (126 KB)
├── practice-canvas-chromium-darwin.png    (126 KB)
└── demo-canvas-480x800-chromium-darwin.png (18 KB)
```

## 9. Remaining Visual Regression Risks

### High
- (none identified after P18 — the 4 snapshots cover the critical canvas states)

### Medium
- **Playback animation**: Canvas during active playback (scrolling notes, animated playhead) — too time-dependent to snapshot deterministically
- **Note selection highlight**: White stroke around selected note — covered by DOM tests for editor state, visual regression possible but low impact
- **Bar selection overlay**: Semi-transparent green overlay when bars are selected via timeline — transient state, already covered by DOM tests

### Low
- **Count-in visual indicator**: Brief count-in overlay during playback start — only visible for ~1-2 seconds, not captured
- **Theme/color-scheme variants**: No dark/light theme toggle exists — single theme only
- **Cross-browser rendering**: Only Chromium snapshots exist — Safari/Firefox canvas rendering may differ
- **Per-note pitch labels**: Labels only drawn when note rectangle ≥ 14×24px — very small notes skip labels, edge case not snapshotted
- **Octave labels at low zoom**: Octave labels (C1, C2, ...) only drawn when pxPerPitch ≥ 15 — responsive edge case

## 10. Suggested Next Step

**P19: Add Linux CI baselines for visual snapshots**

- Run `npx playwright test --config=playwright.config.js tests/e2e/canvas-visual.spec.js --update-snapshots` on a Linux machine (or Docker container)
- Commit the resulting `-chromium-linux.png` baselines alongside existing `-chromium-darwin.png` files
- Remove `--grep-invert "@visual"` from CI config to enable visual regression checks on every PR
- Both `-darwin` and `-linux` baselines can coexist in the same snapshot directory — Playwright picks the correct one per platform
