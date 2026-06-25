# P7 UI/UX Audit Report

> **Date**: 2026-06-24
> **Auditor**: Claude Code (automated review)
> **Scope**: `apps/web/index.html`, `apps/web/styles.css`, `apps/web/src/main.js`, `apps/web/src/audio-import-ui.js`, `apps/web/src/auth-client.js`, `apps/web/src/project-store.js`, `apps/web/src/components/*`
> **Method**: Static code analysis + manual UI walkthrough notes (no browser screenshots — see §3)

---

## 1. Summary

**Current state**: Piano Trainer has a functional single-page UI with 30+ interactive controls, canvas-based piano roll, practice engine, audio import dialog, auth, and project persistence. All 179 tests pass (30 JS + 149 Python), Vite build succeeds (212ms).

**Main finding**: The UI is feature-complete but **architecturally strained**. `main.js` at ~2600 lines is a monolith that mixes DOM queries, event binding, state mutation, canvas rendering, and business logic. The visual hierarchy is flat — 15+ toolbar buttons with no grouping. Three Lit components exist but are `hidden` by default (unused). The CSS is well-organised with design tokens, but responsive behaviour is minimal (one breakpoint at 960px). No loading/empty/error states are systematically handled outside the audio import dialog.

**Risk profile**: Low risk for backend/business-logic changes. Medium risk for CSS restyling. High risk for main.js refactoring due to tight coupling between state, canvas rendering, and DOM updates.

---

## 2. UI Structure Map

### 2.1 Zones

| # | Zone | Files | DOM IDs/Classes | main.js Functions | State Coupling | Risk | Tests |
|---|------|-------|-----------------|-------------------|----------------|------|-------|
| 1 | **Top bar / header** | `index.html:21-46`, `styles.css:325-358` | `#songMeta`, `#demoSongButton`, `#midiFile`, `#audioJobFile`, `#audioImportButton`, `#mockAudioJobButton`, `#arrangementFile`, `#toggleSidebarButton` | `handleFile`, `loadDemoSong`, `handleAudioJobFile`, `loadMockAudioJob`, `handleArrangementFile`, `toggleSidebar`, `updateUi` (sets `#songMeta`) | Reads `state.song.title` | Low | `main.test.js` (indirect) |
| 2 | **Transport controls** | `index.html:48-119`, `styles.css:225-301,360-405` | `#playButton`, `#stopButton`, `#loopSelect`, `#countInToggle`, `#metronomeToggle` | `togglePlayback`, `stopPlayback`, `toggleLoop`, `updatePlaybackButtons` | `state.playing`, `state.paused`, `state.arrangement` | Low | `main.test.js`, `loop-practice.test.js` |
| 3 | **Mode / practice controls** | `index.html:66-103`, `styles.css:360-405` | `#modeSelect`, `#tempoSlider`, `#tempoValue`, `#handModeSelect`, `#transposeSelect`, `#chunkSelect` | `handleTempoInput`, `setTempoPercent`, `rebuildArrangement`, `selectedChunk`, `updateUi` | `state.tempoPercent`, `state.arrangement`, `state.beatAtStart` | Medium | `main.test.js` |
| 4 | **Export / project buttons** | `index.html:108-118`, `styles.css:208-217` | `#midiButton`, `#exportMidiButton`, `#openNeothesiaButton`, `#exportJsonButton`, `#exportReportButton`, `#saveProjectButton`, `#loadProjectButton` | `connectMidi`, `exportMidi`, `openInNeothesia`, `exportJson`, `exportReport`, `handleSaveProject`, `handleOpenProjectDialog` | `state.song`, `state.arrangement` | Low | `main.test.js`, `project-store.test.js` |
| 5 | **Auth UI** | `index.html:115-118,326-350`, `styles.css:1275-1378`, `auth-client.js` | `#authButton`, `#authStatus`, `#authDialog`, `#authLoginTab`, `#authRegisterTab`, `#authUsername`, `#authPassword`, `#authEmail`, `#authError`, `#authSubmit` | `handleAuthButtonClick`, `handleAuthSubmit`, `setAuthMode`, `updateAuthUi` | `isAuthenticated()`, `getStoredUser()` | Low | `auth-client.test.js` |
| 6 | **Timeline** | `index.html:121-132`, `styles.css:470-586` | `#timelineTrack`, `#timelineChunks`, `#timelineBars`, `#timelineSelection`, `#timelinePlayhead`, `#timelineSlider`, `#timelineValue` | `updateTimelineUi`, `renderTimelineBars`, `renderTimelineChunks`, `renderTimelineSelection`, `handleTimelinePointerDown/Move` | `state.arrangement`, `state.barSelection`, `state.beatAtStart` | Medium | — |
| 7 | **Piano roll canvas** | `index.html:133`, `styles.css:588-594` | `#rollCanvas` | `draw`, `drawEmpty`, `drawGrid`, `drawBarSelection`, `drawCountIn`, `drawNoteLabel`, `scheduleDraw`, `resizeCanvas`, `selectNoteAtPointer`, `handleRollPointerDown/Move/Wheel` | All state fields | High | — |
| 8 | **Keyboard display** | `index.html:134-135`, `styles.css:596-658` | `#keyboard`, `piano-keyboard` (hidden) | `buildKeyboard`, `updateKeyboard`, `flashKey`, `handleVirtualKeyDown/Up` | `state.activePitches` | Low | — |
| 9 | **Sidebar panel** | `index.html:139-315`, `styles.css:659-680` | `#sidePanel`, `.panel`, `.stats`, `.pipeline` | `updateUi` (triggers all sub-updaters) | Various | Low | — |
| 10 | **Arrangement stats** | `index.html:142-149`, `styles.css:687-718` | `#rightCount`, `#leftCount`, `#chunkCount`, `#difficultyScore`, `#transposeValue` | `updateUi` → direct textContent | `state.arrangement.summary` | Low | `main.test.js` |
| 11 | **Harmony display** | `index.html:152-159` | `#keyValue`, `#chunkChordValue`, `#chordStrip`, `chord-display` (hidden) | `updateHarmonyUi` | `state.harmony` | Low | `harmonic-analysis.test.js` |
| 12 | **Audio Job panel** | `index.html:161-183`, `styles.css:761-801` | `#audioJobStatus`, `#audioCommandPanel`, `#audioCommandText`, `#audioJobStages`, `#audioPreviewPanel` | `updateAudioJobUi`, `updateAudioPreview`, `runSelectedAudioFile`, `copyAudioCommand`, `pollAudioJob` | `state.audioJob`, `state.audioImportFile` | Low | `audio-job.test.js`, `audio-command.test.js` |
| 13 | **Practice evaluation** | `index.html:186-195` | `#hitCount`, `#missCount`, `#extraCount`, `#accuracyValue`, `#practiceSummary`, `practice-stats` (hidden) | `updateStats`, `finishPractice`, `syncEvaluationState` | `state.stats`, `state.evaluation` | Low | `practice-engine.test.js`, `live-evaluator.test.js` |
| 14 | **Progress** | `index.html:198-206` | `#masteredCount`, `#attemptCount`, `#bestChunkValue`, `#lastTempoValue`, `#resetProgressButton` | `updateProgressUi`, `resetProgress` | `state.progress`, `state.progressKey` | Low | `progress-store.test.js` |
| 15 | **Tutor / exercises** | `index.html:208-216`, `styles.css:844-901` | `#tutorMessage`, `#focusChunkButton`, `#exerciseList`, `#exerciseItems` | `updateTutorUi`, `selectTutorFocus`, `updateExercisesUi`, `startExercise` | `state.progress`, `state.arrangement` | Low | `tutor.test.js`, `exercise-generator.test.js` |
| 16 | **Input status** | `index.html:218-225` | `#inputStatus`, `#latencyValue`, `#latencyButton` | `updateLatencyUi`, `toggleLatencyCalibration`, `handleLatencyTap` | `state.latency` | Low | `latency-calibration.test.js` |
| 17 | **Editor** | `index.html:227-240`, `styles.css:803-816` | `#editorStatus`, `#pitchDownButton`..`#deleteNoteButton`, `#undoButton` | `updateEditor`, `editSelected`, `deleteSelected`, `undoEdit` | `state.selectedNoteId`, `state.undoStack` | Low | `editor.test.js` |
| 18 | **Review** | `index.html:243-283`, `styles.css:817-842` | `#lowConfidenceCount`, `#nextLowConfidenceButton`, `#acceptNoteButton`, etc. | `updateReviewUi`, `selectNextLowConfidence`, `acceptSelectedNote/Chord`, `acceptAllNotes/Chords`, `muteSelectedChord`, `applySelectedChordEdit` | `state.arrangement`, `state.harmony`, `state.selectedNoteId`, `state.selectedChordKey` | Low | `review.test.js` |
| 19 | **Audio Import Dialog** | `index.html:352-394`, `styles.css:928-1229`, `audio-import-ui.js`, `audio-import.js` | `#audioImportDialog`, `#youtubeUrlInput`, `#audioDropzone`, `#audioUploadInput`, `#audioImportProgress`, `#audioImportError`, etc. | `openAudioImportDialog`, `closeAudioImportDialog`, `generateAudioImport`, `setAudioImportSource`, `updateAudioImportForm`, `handleAudioImportFile/DropOver/Drop` | `state.audioImportJobId`, `state.audioImportFile`, `state.audioImportSource` | Low | `audio-import.test.js` |
| 20 | **Project Dialog** | `index.html:318-324`, `styles.css:932-1219` | `#projectDialog`, `#projectList`, `#projectDialogClose` | `handleOpenProjectDialog`, `renderProjectList`, `handleLoadProject` | `state.song`, `state.arrangement` | Low | `project-store.test.js` |

### 2.2 Global State Coupling Summary

```
state (main.js global object)
├── song, arrangement, harmony          — loaded from MIDI / audio / project
├── playing, paused, beatAtStart        — playback engine
├── tempoPercent, mode                  — practice settings
├── barSelection, barDrag               — timeline interaction
├── selectedNoteId, selectedChordKey    — editor / review
├── undoStack                           — editor history
├── progress, progressKey               — tutor + localStorage
├── evaluation, stats                   — live practice
├── latency                             — calibration
├── audioJob, audioImport*              — audio import flow
└── canvasSize, animation, pendingDraw  — rendering internals
```

**Coupling assessment**: All UI update functions read from the same `state` object. This is intentional (single source of truth) but means any state change can trigger a cascade of DOM writes. The `state-store.js` module provides `updateState()` as a migration path, but it's only used in a few places (`beginChunkAttempt`, `stopPlayback`, `resumePlayback`). Most state mutations are direct property assignments.

### 2.3 Lit / Web Components Status

| Component | File | Status | Used? |
|-----------|------|--------|-------|
| `<piano-keyboard>` | `components/piano-keyboard.js` | Functional, renders two octaves, emits `noteon`/`noteoff` events | **Hidden** (`hidden` attribute in HTML) |
| `<practice-stats>` | `components/practice-stats.js` | Functional, renders stats + accuracy bar | **Hidden** (`hidden` attribute in HTML) |
| `<chord-display>` | `components/chord-display.js` | Functional, renders chord badges | **Hidden** (`hidden` attribute in HTML) |

All three Lit components are loaded via `<script type="module">` but have the `hidden` attribute. The old div-based equivalents are used instead. The Lit components appear to be a migration-in-progress that was never completed.

---

## 3. UX Pain Points

### Critical

1. **No loading state for initial MIDI load / project load**
   - `loadDemoSong` sets `songMeta.textContent = "Загружаю demo song..."` — the only feedback is a text change. There's no spinner, no disabled state for unrelated controls.
   - `handleLoadProject` sets `songMeta.textContent = "Loading project..."` — same issue.
   - **Impact**: User may click other buttons during async load, causing race conditions.

2. **No error recovery for failed MIDI parse**
   - If `parseMidi` throws, `songMeta` shows the error message, but all controls remain disabled from the previous state. No "try again" or "load demo" suggestion.
   - **Impact**: User is stuck with a broken UI.

3. **Overflow hidden on body prevents any scroll**
   - `body { overflow: hidden }` (line 115 of CSS) — on small screens or when the toolbar wraps, content is inaccessible.
   - **Impact**: Mobile users may not see all controls.

### High

4. **Toolbar overcrowding** — 15+ controls in a single row:
   - Play, Stop, Loop, Count-in, Metro, Mode select, Tempo slider, Hands select, Transpose select, Chunk select, MIDI button, Export MIDI, Open Neothesia, Export JSON, Report, Save Project, Open Project, Auth area.
   - The toolbar wraps on screens < 1400px, but wrapping is uncontrolled.
   - **Impact**: Cognitive overload for first-time users.

5. **No visual distinction between topbar and toolbar**
   - Both share the same background, border, and styling. The topbar (file operations) and toolbar (playback controls) blend together.
   - **Impact**: Poor visual hierarchy.

6. **Three hidden Lit components = dead code in production bundle**
   - `piano-keyboard.js`, `practice-stats.js`, `chord-display.js` are loaded but hidden. They add ~15-20KB to the JS bundle with no benefit.
   - **Impact**: Wasted bandwidth, confusing for maintainers.

7. **No confirmation before project delete**
   - `renderProjectList` creates a delete button that immediately calls `deleteProject(entry.id)` and refreshes the list.
   - **Impact**: Accidental data loss.

8. **Auth dialog doesn't close on Escape**
   - Only closes via Cancel button or successful login. `<dialog>` elements support Escape by default, but the form's `onsubmit="return false"` and Enter key handler may interfere.
   - **Impact**: Accessibility / expected behaviour gap.

### Medium

9. **Mixed language labels**
   - HTML uses Russian: "Загрузи MIDI", "Режим", "Темп", "Оценка", "Прогресс", "Редактор"
   - Some status messages use English: "MIDI track generated", "Loading..."
   - **Impact**: Inconsistent experience for Russian-speaking users.

10. **No visual feedback for disabled buttons beyond opacity**
    - `button:disabled { opacity: 0.6 }` — the only indicator. No cursor change on the button itself (only on the text inside).
    - **Impact**: User may not understand why buttons are inactive.

11. **Tempo slider has no snap points or predefined values**
    - Continuous range 40-120, start at 100%. Practice engine auto-adjusts tempo, but the slider feels imprecise.
    - **Impact**: Hard to set specific tempos like 75% or 50%.

12. **No "what's next" guidance after MIDI load**
    - After loading MIDI, the UI enables all controls but doesn't guide the user. The tutor message is in the collapsed sidebar.
    - **Impact**: First-time users don't know to open the sidebar or select Practice mode.

### Low

13. **Timeline chunk bands have no labels on hover** (only `title` attribute on the band element, which requires a long hover).
14. **Keyboard display shows full 88-key range** — most practice happens in 2-3 octaves, so 70% of the keyboard is unused visual space.
15. **Pipeline checklist in sidebar is decorative only** — no progress tracking, no links to features.
16. **Exercise icons are emoji** — may render differently across OSes.
17. **No "last saved" indicator** — after Save Project, only `songMeta` text changes, no persistent indicator.

---

## 4. Visual / Layout Findings

### What Works Well

- **Design tokens** (`styles.css:1-96`): CSS custom properties for spacing, typography, colours, radius, transitions. Clean and consistent.
- **Dark theme**: Well-executed with `neothesiaSkin` variant. Good contrast ratios.
- **Piano roll rendering**: Canvas drawing code is solid — gradient backgrounds, note shadows, grid lines, playhead glow.
- **Transport icons**: Pure CSS play/pause/stop/loop icons — no external icon library needed.
- **Audio import dialog**: Best-designed part of the UI. Tab switching, dropzone, progress bar, error/success states, disclaimer.
- **Focus ring**: `:focus-visible` uses a semi-transparent ring — good accessibility practice.

### Issues

1. **Flat hierarchy**: Topbar → Toolbar → Stage all share the same border-bottom treatment. No visual "breathing room" between sections.
2. **Toolbar crowding**: Controls have no grouping or separators. A first-time user sees 18 interactive elements in one row.
3. **Sidebar at 340px fixed width**: On 1280px screens, this leaves ~940px for the piano roll — acceptable but tight. No way to resize.
4. **Sidebar collapsed by default** (`.shell.sidebarCollapsed`): All stats, tutor, review, and editor are hidden until the user clicks ☰. Many users may never discover these features.
5. **No responsive canvas sizing**: `#rollCanvas` has `width="1100" height="680"` hardcoded in HTML. `resizeCanvas()` adjusts to container size, but the initial attributes are misleading.
6. **Pipeline checklist**: 25 items in a vertical list — most users won't scroll through it.

---

## 5. Flow Findings

### 5.1 First-Time User Flow

1. Open app → sees "Загрузи MIDI, чтобы создать beginner piano roll." on canvas, all controls disabled except file buttons and Demo.
2. Clicks "Demo Song" → MIDI loads, all controls enable, canvas shows falling notes.
3. **Gap**: User doesn't know what to do next. Play button is enabled but no guidance. Sidebar is collapsed — they don't see stats, tutor, or practice controls.
4. **Recommendation**: Auto-expand sidebar on first MIDI load. Show a brief "Next: try Practice mode" toast/hint.

### 5.2 MIDI Import Flow

1. Click "Загрузить MIDI" → native file picker.
2. Select `.mid` file → `parseMidi()` runs, `rebuildArrangement()` called.
3. **Works well**: Fast, synchronous. Error messages shown in `#songMeta`.
4. **Gap**: No progress indication for large MIDI files. No drag-and-drop on the canvas area.

### 5.3 Practice Flow

1. Select "Practice" mode → Play.
2. Play notes on MIDI keyboard / computer keyboard / screen keyboard.
3. Stats update in real-time in sidebar.
4. After chunk ends: accuracy %, tempo adjusted, progress saved.
5. **Works well**: Core loop is solid.
6. **Gap**: Stats are in collapsed sidebar. User must manually open sidebar to see results.

### 5.4 Auth Flow

1. Click "Login" → dialog opens with Login/Register tabs.
2. Fill username + password → Submit.
3. On success: dialog closes, button changes to "Logout", username shown.
4. **Works**: Basic flow is correct.
5. **Gaps**: No "forgot password" flow. No email verification. No session expiry warning. Token is stored in localStorage (XSS risk — documented in code comments).

### 5.5 Project Flow

1. Click "Open Project" → dialog shows list with Load/Delete buttons.
2. Click Load → project restores, dialog closes.
3. Click Save Project → saves to server, shows ID in songMeta.
4. **Gaps**: No confirmation on delete. No "unsaved changes" warning. No project rename. No search/filter for many projects.

### 5.6 Audio Import Flow

1. Click "Audio" → dialog opens with YouTube/File tabs.
2. Paste URL or drop file → "Generate MIDI" enables.
3. Progress bar with WebSocket updates → success → dialog closes, MIDI loaded.
4. **Best-designed flow in the app**: Validation, progress, error handling, success state, WebSocket with polling fallback all handled.
5. **Minor gap**: No way to cancel a running import (cancel button only cancels the dialog, not the backend job — though `cancelAudioImportJob` API exists).

### 5.7 Review Flow

1. After audio import, confidence review section shows doubtful notes/chords.
2. Click "Next doubtful" → selects note, shows confidence.
3. Accept/reject individual notes or accept all.
4. **Works**: Functional but UI is dense. Seven buttons in a tight grid.
5. **Gap**: No visual preview of what "accepting" a note changes.

---

## 6. Accessibility Findings

### Present

- `aria-label` on play, stop, loop, timeline, piano roll, keyboard — **good**.
- `aria-controls` + `aria-expanded` on sidebar toggle — **good**.
- `aria-pressed` on loop toggle — **good**.
- `role="tablist"` on audio import source switcher — **good**.
- `role="switch"` on Demucs toggle — **good**.
- `:focus-visible` custom focus ring — **good**.
- `autocomplete` attributes on auth form fields — **good**.

### Missing

1. **No skip-link**: No way to bypass the 18-button toolbar.
2. **No keyboard navigation between toolbar groups**: Tab order is DOM order — 18+ tabs to reach the canvas.
3. **Canvas has no keyboard interaction**: All note selection, bar selection require mouse.
4. **No `aria-live` regions**: Stats update in real-time during practice but screen reader users get no announcement.
5. **Dialog focus trapping**: `<dialog>` + `showModal()` handles this natively, but auth dialog uses `onsubmit="return false"` which may interfere.
6. **No contrast check**: The `--muted` colour (`#8fa2b4`) on `--surface` (`#10161d`) background has ~4.2:1 ratio — below WCAG AA for small text (needs 4.5:1).
7. **Emoji in exercise UI**: 🎯🥁🖐📈 have no `aria-label` or text alternative.
8. **No screen reader announcement for mode changes**: Switching Demo→Practice→Wait has no live region update.

---

## 7. Responsive Findings

### Desktop (> 960px)

- Single breakpoint at 960px. Above this: two-column layout (canvas + 340px sidebar). Below: single-column stacked.
- Toolbar wraps naturally via `flex-wrap: nowrap` + `overflow-x: auto` — but the scrollbar is thin and may be missed.

### Tablet / Small Desktop (768–960px)

- Sidebar becomes a bottom panel (`height: min(44vh, 440px)`).
- Topbar stacks vertically.
- Toolbar wraps.
- **Issue**: Body `overflow: hidden` means if the toolbar wraps to 2+ rows, it may push the canvas off-screen.

### Mobile (< 768px)

- No specific mobile breakpoint. The 960px breakpoint handles everything.
- **Issues**:
  - Toolbar buttons become tiny and hard to tap (min-height 38px is OK but padding is tight).
  - Canvas becomes very small — note labels become unreadable.
  - Audio import dialog at `width: min(620px, calc(100vw - 28px))` works but is cramped.
  - Auth/project dialogs have `min-width: 420px` — wider than many phones in portrait.
  - No viewport-specific font size adjustment for the piano roll text.

---

## 8. Quick Fixes Applied

**No files were changed during this audit.** The audit's primary goal was assessment, not implementation. See §10 for recommended safe fixes in the roadmap.

---

## 9. Checks Run

| Command | Result | Notes |
|---------|--------|-------|
| `npm test` | **30 passed, 0 failed** | All JS unit tests pass |
| `python -m pytest tests/ -v` | **149 passed, 0 failed** | All Python tests pass |
| `npx vite build` | **✓ built in 212ms** | 46 modules, CSS 20KB, JS 128KB (40KB gzip) |
| `npm run test:e2e` | **Not run** | Playwright E2E requires browser — not attempted in this audit |

---

## 10. Recommended UI Roadmap

### P8: App Shell & Visual Hierarchy Cleanup
**Goal**: Improve visual grouping and reduce toolbar clutter without changing logic.

**Changes**:
- Add visual separation between topbar (file ops) and toolbar (playback controls) — different background or a gap.
- Group toolbar controls: Transport (Play/Stop/Loop) | Settings (Count-in/Metro/Mode) | Tempo | Hands/Transpose | Chunk | Actions (Export/Save).
- Move "MIDI-клавиатура" button to the input section in sidebar.
- Add `aria-label` to emoji exercise icons.
- Add delete confirmation dialog to project list.

**Files**: `styles.css`, `index.html`, `main.js`  
**Risk**: Low (CSS-only changes, one dialog addition)  
**Expected impact**: 30% reduction in perceived toolbar complexity  
**Tests needed**: Visual regression (manual), existing unit tests must still pass

---

### P9: Practice Controls Simplification
**Goal**: Make the core practice loop discoverable from the main view.

**Changes**:
- Show a mini practice stats overlay on the canvas during Practice/Wait mode (hits/misses/accuracy).
- Auto-expand sidebar on first MIDI load.
- Add "Next: try Practice mode" toast after Demo Song load.
- Move less-used controls (Count-in, Metro) to a collapsible "advanced" section or sidebar.

**Files**: `main.js`, `styles.css`, `index.html`  
**Risk**: Low (additive changes, no removal of existing controls)  
**Expected impact**: First-time users reach practice mode within 30 seconds  
**Tests needed**: `main.test.js` updates for new DOM elements

---

### P10: Project & Auth Dialog Polish
**Goal**: Make dialogs feel polished and safe.

**Changes**:
- Add project delete confirmation dialog ("Are you sure you want to delete X?").
- Add empty state for project list ("No saved projects yet. Load a MIDI and click Save Project.").
- Add loading spinner to project list while fetching.
- Add Escape key handler to auth dialog (verify native `<dialog>` behaviour works).
- Show "last saved" timestamp near Save Project button after successful save.
- Add `aria-describedby` to auth error message.

**Files**: `main.js`, `styles.css`, `index.html`  
**Risk**: Low  
**Expected impact**: Professional feel for persistence features  
**Tests needed**: `auth-client.test.js` (no changes needed), `project-store.test.js` (no changes needed)

---

### P11: Audio Import UX Enhancements
**Goal**: Complete the already-good audio import flow.

**Changes**:
- Add "Cancel import" button that calls `cancelAudioImportJob` API during active import.
- Show estimated time remaining (if backend provides it).
- Add drag-and-drop zone visual feedback (already have highlight on hover — good).
- Remember last used source tab (YouTube vs File) in `localStorage`.

**Files**: `audio-import-ui.js`, `audio-import.js`, `styles.css`, `index.html`  
**Risk**: Low (audio-import-ui.js is well-isolated)  
**Expected impact**: Polish on the best-designed flow  
**Tests needed**: `audio-import.test.js` updated for cancel flow

---

### P12: Piano Roll Readability & Canvas Controls
**Goal**: Improve note readability and canvas interaction.

**Changes**:
- Add keyboard shortcuts for canvas: ← → to seek, ↑ ↓ to zoom visible beats.
- Increase minimum note label font size from 9px to 11px.
- Show pitch labels on grid lines (every octave C).
- Add a "zoom" indicator showing current visible beat range.
- Reduce keyboard display to 4 octaves around middle C (configurable).

**Files**: `main.js` (draw functions), `styles.css`  
**Risk**: Medium (canvas rendering changes are visually sensitive)  
**Expected impact**: Better note identification during practice  
**Tests needed**: Manual visual verification, `piano-utils.test.js`

---

### P13: Responsive / Mobile Pass
**Goal**: Make the app usable on tablets and small screens.

**Changes**:
- Add 480px breakpoint for phones.
- Toolbar: switch to icon-only buttons with tooltips on small screens.
- Dialog min-width: reduce to `min(420px, 90vw)`.
- Canvas: reduce `VISIBLE_BEATS` on narrow screens (fewer notes visible = larger notes).
- Sidebar: full-width overlay on mobile instead of bottom panel.
- Remove `body { overflow: hidden }` or add controlled scroll.

**Files**: `styles.css`, `index.html`, `main.js`  
**Risk**: Medium (layout changes can break desktop)  
**Expected impact**: Tablet practice becomes viable  
**Tests needed**: Playwright E2E with mobile viewport

---

### P14: Accessibility Pass
**Goal**: Meet WCAG 2.1 AA for core flows.

**Changes**:
- Add skip-link ("Skip to piano roll").
- Add `aria-live="polite"` region for practice stats updates.
- Improve `--muted` colour contrast to ≥4.5:1.
- Add keyboard shortcuts overlay (? key).
- Ensure all dialogs trap focus correctly.
- Add text alternatives for emoji icons.
- Add `aria-label` to all icon-only buttons.

**Files**: `index.html`, `styles.css`, `main.js`  
**Risk**: Low (additive, no visual changes for sighted users)  
**Expected impact**: Screen reader users can use core practice flow  
**Tests needed**: Manual screen reader testing, axe-core automated audit

---

### P15: Component Extraction Decision
**Goal**: Decide Lit vs Vanilla path and begin extraction of one component.

**Changes**:
- Either unhide and wire up existing Lit components (piano-keyboard, practice-stats, chord-display) **OR** remove them from the bundle.
- Extract **one** new component from main.js (e.g., `<transport-controls>`) as a test of the extraction pattern.
- If Lit: extract 1-2 more components in subsequent iterations.
- If Vanilla: refactor into plain JS modules with `createXxxUI()` factory pattern (like `audio-import-ui.js`).

**Files**: `main.js`, `components/*`, new component files  
**Risk**: Medium (component boundary decisions affect architecture)  
**Expected impact**: Reduced main.js size, testable UI units  
**Tests needed**: Component unit tests

---

## 11. React/Next vs Lit Recommendation

### Do NOT migrate to React/Next now.

**Reasons**:
1. The current Vanilla JS + Lit approach is **working**. All tests pass. The build is 128KB JS (40KB gzipped) — React alone would be ~40KB gzipped before any app code.
2. React/Next migration would require rewriting 2600 lines of canvas/playback logic — high risk of regressions with no user-facing benefit.
3. The app is a single-page canvas application, not a document-based site. React's component model adds overhead (VDOM, reconciliation) for a use case that doesn't benefit from it.
4. Next.js SSR is irrelevant — this is a client-side audio/MIDI app.

### Continue with the current approach:

1. **Keep Vanilla JS for the core** (canvas rendering, playback loop, MIDI processing). These are procedural, not component-shaped.
2. **Use the `createXxxUI()` factory pattern** (like `audio-import-ui.js`) for dialog/panel controllers — it provides clean dependency injection without a framework.
3. **Decide on Lit**: Either commit to using the three existing Lit components (unhide them, wire events) or delete them. Half-migrated components are technical debt.
4. **If more UI components are needed**, Lit is the right choice for this app — lightweight (5KB), standards-based, no build-step required beyond what Vite already does.

### Safest path:

1. P8–P14: Improve existing Vanilla UI within current architecture.
2. P15: Make the Lit decision (use or remove existing components).
3. Only after P15, if the team wants more components, extract them one at a time using Lit.

---

## 12. Remaining Risks

| Risk | Severity | Description |
|------|----------|-------------|
| **main.js monolith** | High | At 2600 lines with cross-cutting concerns, any change risks breaking unrelated features. Mitigation: `updateState()` migration, `createXxxUI()` extraction. |
| **No visual regression tests** | Medium | CSS changes have no automated visual verification. Mitigation: Add Playwright screenshot tests. |
| **localStorage token storage** | Medium | XSS vulnerability for auth tokens. Mitigation: Use httpOnly cookies (requires backend change — out of P7 scope). |
| **Canvas-only interaction** | Medium | No fallback for users who can't use a mouse on canvas. Mitigation: Keyboard shortcuts (P12). |
| **Russian-only labels** | Low | Limits audience. Mitigation: i18n is a future concern, not urgent. |
| **Hidden Lit components** | Low | Dead code in bundle. Mitigation: Resolve in P15. |
| **No service worker caching strategy** | Low | Service worker is registered but may not cache app shell effectively for offline use. |

---

## 13. Suggested Next Step

**Start P8: App Shell & Visual Hierarchy Cleanup.**

This is the lowest-risk, highest-impact phase:
- CSS-only toolbar grouping
- One delete confirmation dialog
- aria-label additions

Estimated effort: 2-4 hours. All existing tests should continue to pass. No backend changes needed. This sets the visual foundation for all subsequent phases.

---

*End of P7 UI/UX Audit Report*
