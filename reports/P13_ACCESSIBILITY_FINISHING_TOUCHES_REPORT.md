# P13 Accessibility Finishing Touches Report

**Date:** 2026-06-24
**Branch:** main

---

## 1. Summary

P13 closed low-risk accessibility gaps identified in P12:

- **Explicit label associations** — added `for`/`id` links to 10 toolbar/file controls.
- **Sidebar skip-link** — added a second skip-link targeting `#sidePanel` with JS to auto-expand collapsed sidebar.
- **Reduced motion** — added `@media (prefers-reduced-motion: reduce)` CSS block disabling transitions, animations, spinners, and smooth scrolling.
- **Timeline ARIA** — added `aria-valuetext` with Russian beat position text; declared `#timelineValue` as `aria-live="off"`.
- **All 31 JS + 149 Python tests pass. Build succeeds.**

No migrations, no backend changes, no canvas renderer changes, no practice/audio/transcription logic changes.

---

## 2. Files Changed

| File | Change | Reason |
|------|--------|--------|
| `apps/web/index.html` | Added `for` attributes to 10 labels; added second skip-link; added `tabindex="-1"` to `#sidePanel`; added `aria-live="off"` to `#timelineValue` | Explicit label associations (WCAG 1.3.1), skip-link navigation, timeline ARIA cleanup |
| `apps/web/styles.css` | Added `@media (prefers-reduced-motion: reduce)` block at end of file | WCAG 2.3.3 — Animation from Interactions |
| `apps/web/src/main.js` | Added sidebar skip-link handler (expand + focus); added `aria-valuetext` to `updateTimelineUi` | Skip-link JS behavior, timeline screen reader value |

---

## 3. Explicit Labels

| Control | ID | Label `for` added | Notes |
|---------|-----|-------------------|-------|
| `modeSelect` | `modeSelect` | ✅ | Wrapping `<label>` now has `for="modeSelect"` |
| `tempoSlider` | `tempoSlider` | ✅ | Wrapping `<label class="tempoControl">` now has `for="tempoSlider"` |
| `handModeSelect` | `handModeSelect` | ✅ | Wrapping `<label>` now has `for="handModeSelect"` |
| `transposeSelect` | `transposeSelect` | ✅ | Wrapping `<label>` now has `for="transposeSelect"` |
| `chunkSelect` | `chunkSelect` | ✅ | Wrapping `<label>` now has `for="chunkSelect"` |
| `countInToggle` | `countInToggle` | ✅ | Wrapping `<label class="toggle">` now has `for="countInToggle"` |
| `metronomeToggle` | `metronomeToggle` | ✅ | Wrapping `<label class="toggle">` now has `for="metronomeToggle"` |
| `midiFile` | `midiFile` | ✅ | Wrapping `<label class="fileButton">` now has `for="midiFile"` |
| `audioJobFile` | `audioJobFile` | ✅ | Wrapping `<label class="fileButton">` now has `for="audioJobFile"` |
| `arrangementFile` | `arrangementFile` | ✅ | Wrapping `<label class="fileButton">` now has `for="arrangementFile"` |
| `loopSelect` | `loopSelect` | N/A | This is a `<button>` with `aria-label="Зациклить"` — already correct |

All existing `id` attributes preserved. No JS selector changes needed.

---

## 4. Sidebar Skip Link

### Implementation

```html
<a class="skipLink" href="#sidePanel">Перейти к панели инструментов</a>
```

Added as second skip-link after the existing "Перейти к piano roll" link.

### Collapsed-sidebar behavior

When the sidebar is collapsed (`sidebarCollapsed` class present on `.shell`), activating the skip-link:

1. **Expands sidebar** — removes `sidebarCollapsed` class from `.shell`
2. **Updates toggle button** — sets `aria-expanded="true"`, updates icon to `✕`, updates title to "Скрыть панель"
3. **Focuses `#sidePanel`** — via `requestAnimationFrame` after layout update

### Focus behavior

- `#sidePanel` (`<aside>`) received `tabindex="-1"` so it can be programmatically focused
- After skip-link activation, focus moves to the panel so screen readers announce its content
- The panel becomes the focus target, and users can Tab into interactive elements inside

### ARIA behavior

- `#toggleSidebarButton` `aria-expanded` updated to `"true"` when sidebar auto-expands
- `#sidePanel` receives programmatic focus — screen readers announce the panel region

### State management

- The skip-link expand does **NOT** set `sidebarTouchedByUser = true`
- Manual sidebar toggle still works independently
- The auto-expand is a one-time accessibility action, not a user preference change

### JS added

```javascript
document.querySelector('.skipLink[href="#sidePanel"]')?.addEventListener("click", (event) => {
  event.preventDefault();
  const collapsed = elements.shell.classList.contains("sidebarCollapsed");
  if (collapsed) {
    elements.shell.classList.remove("sidebarCollapsed");
    elements.toggleSidebar.setAttribute("aria-expanded", "true");
    // ... update icon, title ...
    scheduleDraw();
  }
  requestAnimationFrame(() => {
    document.querySelector("#sidePanel")?.focus({ preventScroll: false });
  });
});
```

---

## 5. Reduced Motion

### CSS added

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
    scroll-behavior: auto !important;
  }
  .shell { transition: none !important; }
  .projectLoading::before { animation: none !important; ... }
  .nextStepHint { animation: none !important; }
  .sidebarCollapsible > summary::before { transition: none !important; }
}
```

### Animations/transitions affected

| Element | Original | Reduced motion |
|---------|----------|----------------|
| All `*` | Any `transition-duration` | `0.001ms` (effectively instant) |
| All `*` | Any `animation-duration` | `0.001ms` (completes instantly, single iteration) |
| `scroll-behavior` | Default | `auto` (no smooth scrolling) |
| `.shell` | `transition: grid-template-columns 200ms` | `none` |
| `.projectLoading::before` | `animation: spin 600ms linear infinite` | Static indicator |
| `.nextStepHint` | `animation: hintFadeIn 300ms` | `none` (appears instantly) |
| `.sidebarCollapsible > summary::before` | `transition: transform 160ms` | `none` |
| Buttons, selects | `transition: border-color 140ms, ...` | Instant via global `*` rule |
| `.timelineSelection` | `transition: opacity 150ms` | Instant |
| `.progressTrack span` | `transition: width 200ms` | Instant |
| `.audioDropzone` | `transition: border-color, background-color 140ms` | Instant |
| `.audioImportField input` | `transition: border-color, box-shadow 140ms` | Instant |
| Auth tabs | `transition: border-color, color 140ms` | Instant |
| `.projectItem` | `transition: border-color 120ms` | Instant |

### Limitations

- **Canvas rendering not affected** — the piano roll playhead, falling notes, and count-in timer are canvas-drawn and not CSS-animated. These are essential business playback and intentionally left unchanged.
- **Falling notes animation** on the canvas is driven by `requestAnimationFrame` in `main.js`, not CSS — not covered by this media query.
- **Spinner** uses a static fallback (right border colored) instead of animating.

---

## 6. Timeline / Progress ARIA

### What was improved

| Element | Change | Rationale |
|---------|--------|-----------|
| `#timelineSlider` | Added `aria-valuetext="Позиция X из Y долей"` (Russian) | Screen readers now announce a human-readable beat position, not just raw numeric value |
| `#timelineSlider` | `aria-valuetext` cleared when disabled (no arrangement loaded) | Prevents stale values |
| `#timelineValue` | Added `aria-live="off"` | Explicitly prevents screen reader spam on every frame update; the span is a plain element (not a live region), but the attribute makes intent clear |

### What was left for future iterations

| Item | Status | Reason |
|------|--------|--------|
| Keyboard scrubbing on timeline track | **Not implemented** | The track uses pointer events (`pointerdown`/`pointermove`) on a `<div>`, not a native focusable element. Native `<input type="range">` (`#timelineSlider`) already works with keyboard (← → Home End PgUp PgDn) — but it has `opacity: 0` so it's visually hidden. The visual track is not keyboard-operable. Full keyboard scrubbing requires refactoring the custom track to be focusable and handle key events — out of scope for this low-risk iteration. |
| `#timelineValue` explicit role | **Not changed** | Already a plain `<span>` — no implicit live region behavior. Adding `aria-live="off"` is a defensive declaration. |

### Keyboard accessibility of timelineSlider

- `#timelineSlider` is a **native `<input type="range">`** with:
  - `min`, `max`, `step` set dynamically
  - `aria-label="Позиция воспроизведения"`
  - `aria-valuetext` with Russian beat description
- Native keyboard support: **Arrow keys** (fine), **Page Up/Down** (coarse), **Home/End** (boundaries)
- Screen readers announce the range value via `aria-valuetext`
- The slider is visually hidden (`opacity: 0`) but remains in the accessibility tree and keyboard-focusable

---

## 7. Tests / Verification

| Command | Result | Important Output |
|---------|--------|------------------|
| `npm test` | ✅ All 31 JS tests passed | `JS tests: 31 passed, 0 failed, 31 total` |
| `npm test` (Python) | ✅ All 149 Python tests passed | `149 passed in 28.87s` |
| `npm run build` | ✅ Build succeeded | `✓ built in 219ms` — `index-C67arK-G.css` (29.06 kB), `index-DRiD983-.js` (136.31 kB) |

No test regressions. No new tests added — the changes are purely declarative (HTML attributes, CSS media query) and don't introduce new logic paths requiring isolated test coverage.

---

## 8. Remaining Accessibility Issues

### High

| Issue | Source | Notes |
|-------|--------|-------|
| Timeline keyboard scrubbing | P12 | The custom track (`#timelineTrack`) is not keyboard-operable. Only the hidden native range input works with keyboard. Making the visual track keyboard-accessible requires refactoring the drag/click logic with focus management and key handlers. |
| Canvas content not accessible to screen readers | P12 | The piano roll notes, grid, playhead, and count-in are canvas-rendered. No text alternatives for individual notes. This is inherent to the canvas architecture and requires a parallel DOM/text layer. |

### Medium

| Issue | Source | Notes |
|-------|--------|-------|
| No `prefers-contrast` handling | New | High-contrast mode not tested or accommodated |
| `#rollCanvas` `aria-label` is static | P12 | Does not reflect current song/chunk state |
| Practice stats live region could be more structured | P9 | `#practiceAnnouncement` works but could use `role="alert"` for critical messages |

### Low

| Issue | Source | Notes |
|-------|--------|-------|
| No `prefers-color-scheme` light mode | Known | App is dark-only by design — not an accessibility gap per se |
| `#songMeta` uses `role="status"` with frequent text updates | P9 | Could cause verbosity for some screen reader users; acceptable for now |
| Audio import dialog form labels | P12 | Some labels in the audio import dialog use implicit nesting only — could benefit from explicit `for` in future pass |

---

## 9. Risks

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Skip-link JS error if `#sidePanel` element missing | Very low | Skip-link does nothing; no crash | Optional chaining (`?.`) on all queries; graceful no-op |
| `prefers-reduced-motion: reduce` overrides Canvas requestAnimationFrame | None | None | The CSS rule targets CSS animations/transitions only; `requestAnimationFrame` in JS is unaffected |
| Build output CSS size increase | None | +~0.3 kB gzipped | The reduced-motion block is compact (~25 lines) |
| `aria-valuetext` format differs from `#timelineValue` text | Low | Screen reader says one thing, visual text says slightly different thing | Both use `formatBeat()` — same formatting function. `aria-valuetext` uses "Позиция ... из ..." prefix, visual text uses "... / ... долей". Minor difference, intentional. |
| Sidebar skip-link focuses hidden content when sidebar is collapsed | Low | Focus moves to invisible element | The JS handler expands the sidebar BEFORE focusing. If JS fails, the element still receives focus but content is hidden via `.sidebarCollapsed .panel > * { display: none }` — the panel itself (the `<aside>`) is still in the DOM. |

---

## 10. Suggested Next Step

**P14: Canvas accessibility baseline.** The piano roll (`#rollCanvas`) is the core of the app and entirely invisible to screen readers. A parallel approach could:

1. Add an `aria-live` region that describes the current visible notes (pitch, hand, position) as a text list, updated at low frequency (e.g., every beat)
2. Add `aria-describedby` on `#rollCanvas` pointing to that region
3. This doesn't require changing the canvas renderer — just adding a text mirror updated in `scheduleLoop` or `updateTimelineUi`

This would make the core practice experience accessible to screen reader users without a full canvas rewrite.
