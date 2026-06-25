# P16 Adaptive Piano Roll Report

## 1. Summary

Added adaptive scaling for the piano roll canvas so that beat density and
playhead offset respond to viewport size. On small screens the piano roll now
shows fewer beats (larger note rectangles, readable labels), while desktop
behaviour is preserved unchanged. No business logic, playback timing, scoring,
or data model was touched.

**Key changes:**
- New pure helper module `apps/web/src/piano-roll-view.js`
- `visibleBeatsForSize(width, height)` — returns 6–16 beats based on canvas height
- `playheadBottomOffset(keyboardEl)` — reads live keyboard height from DOM
- `VISIBLE_BEATS` and `PLAYHEAD_BOTTOM_OFFSET` constants replaced with dynamic calls
- All visual functions (`draw`, `drawGrid`, `drawBarSelection`, `visibleRollNotes`, `hitTestNote`, `barIndexFromRollY`) updated

---

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/src/piano-roll-view.js` | **New** — adaptive scaling helpers | Pure functions, testable without DOM |
| `apps/web/src/main.js` | Replace `VISIBLE_BEATS` / `PLAYHEAD_BOTTOM_OFFSET` with dynamic helpers | Responsive piano roll rendering |
| `tests/piano-roll-view.test.js` | **New** — unit tests for helpers | Verify helper logic across sizes |

---

## 3. Scaling Audit

### Previous fixed constants

| Constant | Value | Purpose |
|----------|-------|---------|
| `VISIBLE_BEATS` | 16 | Visible beat window on piano roll |
| `PLAYHEAD_BOTTOM_OFFSET` | 80 | Bottom margin matching keyboard height |

### Usages found (before change)

| Function | Line | How `VISIBLE_BEATS` used |
|----------|------|--------------------------|
| `visibleRollNotes()` | 1488 | `nowBeat + VISIBLE_BEATS + 1` — note fetch range |
| `hitTestNote()` | 1622 | `height / VISIBLE_BEATS` — pxPerBeat |
| `barIndexFromRollY()` | 1636 | `height / VISIBLE_BEATS` — pxPerBeat |
| `draw()` | 1738 | `height / VISIBLE_BEATS` — pxPerBeat |
| `drawGrid()` | 1805 | `firstBeat + VISIBLE_BEATS + 2` — grid loop bound |

| Function | Line | How `PLAYHEAD_BOTTOM_OFFSET` used |
|----------|------|-----------------------------------|
| `hitTestNote()` | 1626 | Passed to `beatToRollY()` |
| `barIndexFromRollY()` | 1637 | Passed to `playheadY()` |
| `draw()` | 1747, 1772 | Passed to `beatToRollY()` and `playheadY()` |
| `drawGrid()` | 1806 | Passed to `beatToRollY()` |
| `drawBarSelection()` | 1831-1832 | Passed to `beatToRollY()` |

### Safe replacement strategy

- Rename old constants → import `MAX_VISIBLE_BEATS` from helper module (used only as default parameter value)
- Compute `visibleBeats` once per frame in `draw()`, `hitTestNote()`, `barIndexFromRollY()`
- Thread `visibleBeats` / `playheadOffset` through function parameters with sensible defaults
- Zero changes to: chunk duration, playback beat, timeline selection, practice scoring, MIDI export, arrangement generation

---

## 4. Adaptive Visible Beats

### Helper: `visibleBeatsForSize(_width, height)`

**Logic:**
1. If `height` is falsy or ≤ 0 → fallback to `MAX_VISIBLE_BEATS` (16)
2. `ideal = floor(height / 28)` — max beats while keeping ≥ 28 px/beat
3. Clamp to `[MIN_VISIBLE_BEATS, MAX_VISIBLE_BEATS]` = `[6, 16]`
4. Snap down to nearest preferred step: `[6, 8, 10, 12, 14, 16]`

### Breakpoints (approximate)

| Canvas height | pxPerBeat | Visible beats | Screen class |
|---------------|-----------|---------------|--------------|
| ≥ 448 px | ≥ 28 px | 16 | Desktop |
| 392–447 px | ≥ 28 px | 14 | Medium |
| 336–391 px | ≥ 28 px | 12 | Medium-small |
| 280–335 px | ≥ 28 px | 10 | Small |
| 224–279 px | ≥ 28 px | 8 | Very small |
| 168–223 px | ≥ 28 px | 6 | Minimal |
| < 168 px | < 28 px | 6 (floor) | Extreme |

### Fallback behavior

- No canvas / zero height → `MAX_VISIBLE_BEATS` (16)
- Height < 168 px → `MIN_VISIBLE_BEATS` (6) — labels may clip but notes remain functional

---

## 5. Adaptive Playhead Offset

### Helper: `playheadBottomOffset(keyboardEl)`

**Logic:**
1. If `keyboardEl` is null/undefined → fallback `DEFAULT_PLAYHEAD_OFFSET` (80)
2. Read `getBoundingClientRect().height` from the `.keyboard` element
3. If valid (>0) → return it; otherwise fallback to 80

### Keyboard height sources (CSS)

| Breakpoint | Keyboard height |
|------------|-----------------|
| Default (> 640px) | 80 px |
| ≤ 640px | 60 px |
| ≤ 480px | 50 px |

The helper automatically tracks CSS changes — no hardcoded breakpoints needed.

---

## 6. Renderer Integration

### Functions updated

| Function | Change |
|----------|--------|
| `draw()` | Computes `visibleBeats` + `playheadOffset`, passes to child functions |
| `drawGrid()` | Accepts `visibleBeats` and `playheadOffset` params (backward-compatible defaults) |
| `drawBarSelection()` | Accepts `playheadOffset` param (backward-compatible default) |
| `visibleRollNotes()` | Accepts optional `visibleBeats` param (default: `MAX_VISIBLE_BEATS`) |
| `hitTestNote()` | Computes `visibleBeats` + `playheadOffset` locally |
| `barIndexFromRollY()` | Computes `visibleBeats` + `playheadOffset` locally |

### What was NOT changed

- `currentBeat()` — playback beat tracking
- `selectedChunk()` / chunk duration
- `songBeatsPerBar()` / `songEndBeat()`
- `updateTimelineUi()` — timeline sync
- `drawRollBackground()`, `drawCountIn()`
- Practice scoring (`practice-engine.js`)
- Audio/transcription logic
- MIDI export
- Data model (`arrangement.js`, `project-store.js`)
- All backend code

### Timing / scoring safety

The adaptive helpers only affect the **visual window** (how many beats are drawn).
Playback position, note timing, and scoring all use `currentBeat()` which is
unaffected. The visual window can shrink to 6 beats on a phone — the playhead
still tracks the correct beat, notes still fall at the right time.

---

## 7. UI Indicator

**Not added.** Rationale:

- The beat count is implicit in the grid spacing — users see more/fewer grid lines
- Adding a "Масштаб: N долей" label would add visual noise to an already dense UI
- At desktop (16 beats) the indicator would be constant and useless
- At mobile the user is focused on playing, not reading scale metadata
- This can be revisited if user feedback requests it

---

## 8. Tests / Verification

### Commands to run

```sh
# Unit tests for adaptive helpers
node tests/piano-roll-view.test.js

# Full test suite
npm test

# Build check
npm run build
```

### Test coverage (piano-roll-view.test.js)

| Test category | Cases |
|---------------|-------|
| Fallback / invalid input | Zero, negative, undefined, NaN, null → 16 |
| Desktop | 1100×800 → 16, 1100×680 → 16, 900×500 → 16 |
| Medium | 700×400 → 14, 700×420 → 14, 700×390 → 12 |
| Small | 400×300 → 10, 400×280 → 10, 400×250 → 8 |
| Very small | 350×200 → 6, 350×168 → 6, 350×100 → 6 |
| pxPerBeat guarantee | All breakpoints produce pxPerBeat ≥ 27 |
| Snap-to-steps | Every height 100–900 produces valid step [6,8,10,12,14,16] |
| playhead offset | null → 80, undefined → 80 |
| Constants | MIN=6, MAX=16, DEFAULT_OFFSET=80 |

### Expected results

| Command | Expected |
|---------|----------|
| `node tests/piano-roll-view.test.js` | ✅ piano-roll-view tests passed |
| `npm test` | All existing tests pass |
| `npm run build` | Vite build succeeds, no warnings |

---

## 9. Remaining UI Issues

### High
- None — P15 `VISIBLE_BEATS` issue resolved

### Medium
- `pxPerPitch` (horizontal key sizing) is still fixed — narrow widths can cramp black-key hit targets; could add horizontal adaptive zoom in a future P
- Canvas resize debouncing could be added to avoid rapid `resizeCanvas` calls during window resize

### Low
- Beat-label font size (9px) fixed — could scale with pxPerBeat
- Octave labels (10px) fixed — same consideration
- No user-facing scale indicator (see section 7)

---

## 10. Risks

| Risk | Likelihood | Mitigation |
|------|-----------|------------|
| Keyboard element missing from DOM | Low | `playheadBottomOffset()` falls back to 80 |
| Canvas not yet sized on first `draw()` | Low | `visibleBeatsForSize()` falls back to 16 |
| Very slow `getBoundingClientRect()` per frame | Very low | Called once per `draw()` frame, browser-cached |
| Beat-window change causes note pop-in at window edge | Low | `visibleRollNotes()` fetches ±1 beat margin; notes transition smoothly |
| Non-even beat counts (10, 14) look odd musically | Low | Bar lines still highlight correctly; visual density is primary concern |

---

## 11. Suggested Next Step

**P17: Horizontal adaptive scaling** — apply the same responsive approach to
`pxPerPitch` (key width). On narrow viewports the 88-key span compresses,
making black keys hard to tap. A `visiblePitchRangeForSize(width)` helper
could zoom to a playable octave range on small screens, with horizontal
scroll or auto-centering on the current hand position.
