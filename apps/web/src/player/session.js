import { createToasts } from "../app-ui.js";
import { elements } from "./elements.js";
import { createRecentStore, browserAdapter, browserContents } from "../recent-store.js";
import { createDocumentController } from "../document-controller.js";
import { createPracticeSession } from "../practice-session.js";
import { fullPitchWindow } from "../pitch-window.js";
import { createLatencyProfile, loadLatencyMs } from "../latency-calibration.js";
import { createAttemptWindow } from "../attempt-window.js";
import { createTransport } from "../transport.js";
import { readPreferences } from "../motion/preferences.js";
import { createRenderer } from "../renderer.js";
import { AudioEngine } from "../audio-engine.js";

/** @param {import("./api.ts").Player} player */
export function createSession(player) {
  const toasts = createToasts(elements.toastRegion);

  /** A short message at the bottom of the screen (errors, saves, imports). */
  function notify(message, options = {}) {
    return toasts.show(message, options);
  }

  // Recently opened songs (IndexedDB) and the practice diary (localStorage).
  const recent = createRecentStore(browserAdapter(), {
    contents: browserContents(),
    visible: id => {
      const prefix=player.drafts.scopedId("");
      return prefix ? id.startsWith(prefix) : !id.startsWith("profile:");
    },
  });

  /**
   * D1: the document and everything derived from it — the song, its time map,
   * the editable arrangement, the harmony and the interval indexes — has one
   * owner with explicit commands.  What is left in `state` below is the
   * application's own session: playback, selection, input and progress.
   */
  const doc = createDocumentController(() => {
    player.drafts.edited();
    player.studio?.library.schedule();
  });

  /**
   * D1: the attempt being played and the progress it is recorded against have
   * one owner too — the live evaluation, what it has judged, the running counts
   * and the stored record move together or not at all.
   */
  const practice = createPracticeSession({ storage: localStorage });

  /** @type {import('../types.ts').AppState} */
  const state = {
    playing: false,
    paused: false,
    pausedBeat: 0,
    barSelection: null,
    barDrag: null,
    // Touch gesture tracking for mobile scroll / long-press
    pointerStartX: 0,
    pointerStartY: 0,
    pointerStartTime: 0,
    pointerStartBeat: 0,
    pointerGesture: null, // null | 'note' | 'scroll' | 'bar-select'
    previousChunkSelection: null,
    // D7: one pitch window shared by the roll and the on-screen keys.
    pitchWindow: fullPitchWindow(),
    focusedKeyPitch: 60,
    waitRest: null,
    audioGeneration: 0,
    countingIn: false,
    lastMetronomeBeat: null,
    currentRepeat: 1,
    repeatCount: 1,
    beatAtStart: 0,
    attemptClock: 0,
    tempoPercent: Number(elements.tempoSlider.value),
    animation: null,
    ticker: null,
    pendingDraw: null,
    activePitches: new Set(),
    activeComputerKeys: new Map(),
    pressedPointers: new Map(),
    addingNote: null,
    octaveShift: 0,
    flashTimers: new Set(),
    waitBeat: 0,
    selectedNoteId: null,
    selectedChordKey: null,
    audioJob: null,
    audioImportFile: null,
    audioImportSource: "youtube",
    audioImportJobId: null,
    audioImportPollTimer: null,
    latency: createLatencyProfile({ latencyMs: loadLatencyMs(localStorage) }),
    // P26: sidebar auto-expand removed; sidebar toggles only via manual button
    _firstLoadHandled: false,
    // UX pass: what the player sees while and after playing.
    streak: 0,
    attempt: createAttemptWindow(),
    keyResults: new Map(),
    expectedKeySignature: "",
    lastResult: null,
    currentRecentId: null,
    reviewGuideActive: false,
  };

  // ---------------------------------------------------------------------------
  // Playback clock and transport (D3)
  // ---------------------------------------------------------------------------

  const transport = createTransport({ timeMap: doc.timeMap });

  // D1: the roll's renderer owns the canvas, the theme and layer caches and its
  // own profile.  D6: it times its own work, so the p95 budget is a measurement
  // rather than a claim.  `?profile=1` draws the readout on the roll; the same
  // numbers are always available through window.pianoDiagnostics().
  const motion = readPreferences();
  const renderer = createRenderer({ motion, canvas: elements.canvas, keyboard: elements.keyboard });
  const showRenderProfile = new URLSearchParams(window.location.search).has("profile");

  /** Shown on the roll while no document is loaded. */
  // The start screen covers the roll while nothing is open; the canvas only
  // paints its background.
  const EMPTY_ROLL_TEXT = "";

  const audio = new AudioEngine();

  return {
    audio, transport, state, doc,
    notify, practice, motion, toasts,
    renderer, showRenderProfile, EMPTY_ROLL_TEXT, recent,
  };
}
