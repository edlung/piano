# P28 Remove Demo Button Report

**Date**: 2026-06-24
**Status**: ✅ Complete

---

## 1. Summary

The user-facing **Demo button** (`#demoSongButton` with label `Демо`) has been removed from the application header. It occupied space and gave the app a demo/debug appearance.

The underlying `loadDemoSong()` function and `createDemoMidi()` data are preserved as a **test-only fixture**, exposed via `window.__PIANO_TRAINER_TEST__.loadDemoSong()` — a hook that E2E tests call through `page.evaluate()`. No user-visible button or menu triggers the demo path in production.

All tests pass (33 JS unit, 149 Python, 117 E2E, 4 visual snapshots).

---

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Removed `#demoSongButton` button element from header | Remove user-facing Demo button |
| `apps/web/styles.css` | Removed `.demoButton` CSS class | Dead style cleanup |
| `apps/web/src/main.js` | Guarded `elements.demoSong` event listener with `if` check; added `window.__PIANO_TRAINER_TEST__ = { loadDemoSong }` | Prevent crash on missing button; expose test-only hook |
| `tests/e2e/helpers.js` | **Created** — shared `loadDemoSong(page)` helper | Single source of truth for E2E demo loading |
| `tests/e2e/app.spec.js` | Import helper; replace all `page.locator(DEMO_BUTTON).click()` → `loadDemoSong(page)`; add assertion that `#demoSongButton` is not attached | Decouple tests from removed UI |
| `tests/e2e/ui-smoke.spec.js` | Import helper; replace all clicks; change label test from "has Russian label" to "is not attached" | Decouple tests from removed UI |
| `tests/e2e/canvas-visual.spec.js` | Import helper; replace inline `loadDemo()` with thin wrapper | Decouple tests from removed UI |
| `docs/UI_REGRESSION_CHECKLIST.md` | Replace Demo button references with MIDI import / test fixture language | Keep checklist accurate |

---

## 3. Demo Usage Audit

| Usage | Location | Action |
|-------|----------|--------|
| **UI button** `#demoSongButton` | `apps/web/index.html:30` | **REMOVED** |
| **CSS** `.demoButton` | `apps/web/styles.css:563` | **REMOVED** |
| **JS element query** `elements.demoSong` | `apps/web/src/main.js:148` | **KEPT** (harmless null, guarded) |
| **JS event listener** `elements.demoSong.addEventListener("click", loadDemoSong)` | `apps/web/src/main.js:501` | **GUARDED** with `if (elements.demoSong)` |
| **JS function** `loadDemoSong()` | `apps/web/src/main.js:591-599` | **KEPT** (used by test hook) |
| **JS function** `createDemoMidi()` | `apps/web/src/demo-song.js` | **KEPT** (used by tests + demo load) |
| **modeSelect** `<option value="demo">Демо</option>` | `apps/web/index.html:60` | **KEPT** (playback mode, not Demo button) |
| **mode check** `modeSelect.value !== "demo"` | `apps/web/src/main.js` | **KEPT** (playback logic, not UI) |
| **mode help text** `demo: "Слушайте и смотрите ноты."` | `apps/web/src/main.js:2148` | **KEPT** (playback mode help text) |
| **E2E** `DEMO_BUTTON` constant + clicks | `tests/e2e/app.spec.js` | **REPLACED** with `loadDemoSong(page)` helper |
| **E2E** `DEMO_BUTTON` constant + clicks | `tests/e2e/ui-smoke.spec.js` | **REPLACED** with `loadDemoSong(page)` helper |
| **E2E** `DEMO_BUTTON` + local `loadDemo()` | `tests/e2e/canvas-visual.spec.js` | **REPLACED** with shared helper |
| **Unit tests** `createDemoMidi()` usage | `tests/demo-song.test.js`, `tests/main.test.js`, `tests/p9-practice-first-ux.test.js` | **UNCHANGED** (data fixture, not UI) |

---

## 4. User-Facing UI Change

### Before
```
Header import group: [Демо] [MIDI] [Импорт]
```

### After
```
Header import group: [MIDI] [Импорт]
```

- **Button removed**: `#demoSongButton` with text `Демо`
- **Header after**: Two import buttons (MIDI, Импорт) remain, balanced
- **Spacing impact**: Minimal — one fewer button in `.headerImport` group; header remains compact and balanced
- **Sidebar toggle**: Unaffected, remains visible
- **modeSelect**: Still has `Демо` playback mode option — this is a playback setting, not a song-load button

---

## 5. Test Fixture Strategy

### Chosen Option: Option A — Test-only window hook

A `window.__PIANO_TRAINER_TEST__` object is attached at the end of `main.js`:

```js
window.__PIANO_TRAINER_TEST__ = { loadDemoSong };
```

### Test Helper

`tests/e2e/helpers.js` provides a shared `loadDemoSong(page)` function:

```js
export async function loadDemoSong(page) {
  await page.evaluate(() => {
    window.__PIANO_TRAINER_TEST__.loadDemoSong();
  });
  await expect(page.locator(PLAY_BUTTON)).not.toBeDisabled({ timeout: 5000 });
}
```

### Production Safety

- `window.__PIANO_TRAINER_TEST__` is always present but the name clearly signals "test only"
- No UI element triggers it — user cannot accidentally invoke it
- The `loadDemoSong` function itself is the same internal path previously called by the button click
- No query param or conditional gating needed — the hook is harmless and does not affect normal operation

---

## 6. E2E Updates

### Helper Added

- `tests/e2e/helpers.js` — `loadDemoSong(page)` shared across all three spec files

### Tests Updated

| Test File | Changes |
|-----------|---------|
| `tests/e2e/app.spec.js` | Import helper, remove `DEMO_BUTTON` const, replace all ~25 clicks, add "demo song button is not visible" test |
| `tests/e2e/ui-smoke.spec.js` | Import helper, remove `DEMO_BUTTON` const, replace all ~14 clicks, change Russian label test → "is not attached" assertion |
| `tests/e2e/canvas-visual.spec.js` | Import helper, remove `DEMO_BUTTON` const, replace local `loadDemo()` with thin wrapper around shared helper |

### New Assertions

- `app.spec.js`: `expect(page.locator("#demoSongButton")).not.toBeAttached()` — header does not contain demo button
- `app.spec.js`: MIDI label and Import button still visible
- `ui-smoke.spec.js`: `expect(page.locator("#demoSongButton")).not.toBeAttached()` — demo button absent from DOM

---

## 7. Docs Update

`docs/UI_REGRESSION_CHECKLIST.md` updated:
- Section 1: "Демо" removed from Russian labels list → "MIDI, Импорт"
- Section 2: "Demo button is enabled" → "MIDI file button is enabled"
- Section 3: "Demo Load" → "Song Load (MIDI Import or Test Demo Fixture)"
- Section 4: "after demo load" → "after song load"
- Section 5: "after demo load" → "after song load"

---

## 8. Tests / Verification

| Command | Result | Important Output |
|---------|--------|------------------|
| `npm test` | ✅ 33 JS passed, 149 Python passed | All green, 0 failures |
| `npm run build` | ✅ Built in 207ms | No errors |
| `npm run test:e2e` | ✅ 117 passed (23.8s) | All E2E green, including new assertions |
| `npx playwright test ... canvas-visual.spec.js` | ✅ 4 passed (1.8s) | Visual snapshots unchanged |

---

## 9. Visual Snapshots

- **Changed**: No — all 4 visual snapshots pass without update
- **Why unchanged**: The canvas content (piano roll) is identical — only the header button was removed, which is outside the canvas element. Canvas bounds and content are unaffected.
- **Snapshots**: `empty-canvas.png`, `demo-canvas.png`, `practice-canvas.png`, `demo-canvas-480x800.png` — all matching existing baselines.

---

## 10. Remaining Risks

| Level | Risk | Mitigation |
|-------|------|------------|
| **Low** | `elements.demoSong` query returns `null` — any unguarded code path could throw | Only one `addEventListener` call existed; it's now guarded |
| **Low** | If someone adds a new button with id `demoSongButton`, E2E assertion will fail | Deliberate — prevents accidental re-introduction |
| **Low** | `dist/` directory may contain stale built files with demo button | `npm run build` regenerates correctly; dist is in `.gitignore` |

---

## 11. Suggested Next Step

**P29**: Consider whether the `modeSelect` option `Демо` (playback mode) should be renamed to avoid confusion — e.g., `Просмотр` (View) or `Авто` (Auto). The mode functionality itself is unchanged and valuable (auto-play without scoring), but the label `Демо` may mislead users now that the Demo button is gone.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
