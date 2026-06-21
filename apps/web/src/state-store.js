/**
 * Centralized state management for the Piano Trainer.
 *
 * The application state is a plain object.  This module provides:
 *   createState()  — factory for the initial state shape
 *   updateState()  — controlled mutation (single point of change)
 *
 * Migration path:
 *   Currently main.js mutates state properties directly.  Over time,
 *   all mutations should go through updateState() so that side-effects
 *   (UI updates, canvas redraws, localStorage writes) can be triggered
 *   from a single place.
 *
 * @module state-store
 */

/**
 * Create the initial application state.
 * @returns {import('./types.ts').AppState}
 */
export function createState() {
  return {
    song: null,
    arrangement: null,
    harmony: null,
    baseHarmony: null,
    audioJob: null,
    playing: false,
    paused: false,
    pausedBeat: 0,
    beatAtStart: 0,
    waitBeat: 0,
    tempoPercent: 100,
    currentRepeat: 1,
    repeatCount: 1,
    startedAt: 0,
    countInUntil: 0,
    barSelection: null,
    barDrag: null,
    previousChunkSelection: null,
    selectedNoteId: null,
    selectedChordKey: null,
    undoStack: [],
    progressKey: null,
    progress: { version: 1, chunks: {} },
    evaluation: { judgedNoteIds: new Set(), noteEvents: [], extraEvents: [], missedNoteIds: [], timingErrorsByNote: {} },
    latency: { latencyMs: 0, active: false, samples: [] },
    stats: { hits: 0, misses: 0, extras: 0 },
    animation: null,
    pendingDraw: null,
    canvasSize: { width: 0, height: 0, ratio: 0 },
    scheduledNotes: new Set(),
    lastPlaybackBeat: null,
    judgedNotes: new Set(),
    activePitches: new Set(),
    activeComputerKeys: new Set(),
    lastMetronomeBeat: null,
    audioImportJobId: null,
    audioImportPollTimer: null,
    audioImportSource: "youtube",
    audioImportFile: null,
  };
}

/**
 * Apply partial updates to the state object.
 *
 * This is the SINGLE mutation point.  All state changes should go
 * through this function so that subscribers (UI, canvas, localStorage)
 * can react consistently.
 *
 * @param {import('./types.ts').AppState} state — mutable state object
 * @param {Partial<import('./types.ts').AppState>} partial — fields to update
 * @returns {import('./types.ts').AppState} the same state object (for chaining)
 */
export function updateState(state, partial) {
  Object.assign(state, partial);
  // Future: emit change event for subscribers
  return state;
}

/**
 * Reset playback-related state (used by stopPlayback).
 * @param {import('./types.ts').AppState} state
 * @returns {import('./types.ts').AppState}
 */
export function resetPlaybackState(state) {
  return updateState(state, {
    playing: false,
    paused: false,
    pausedBeat: 0,
    beatAtStart: 0,
    waitBeat: 0,
    animation: null,
    activePitches: new Set(),
    activeComputerKeys: new Set(),
    scheduledNotes: new Set(),
    lastPlaybackBeat: null,
    judgedNotes: new Set(),
    evaluation: { judgedNoteIds: new Set(), noteEvents: [], extraEvents: [], missedNoteIds: [], timingErrorsByNote: {} },
    lastMetronomeBeat: null,
    currentRepeat: 1,
    repeatCount: 1,
  });
}
