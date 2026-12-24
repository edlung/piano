/**
 * Shared type definitions for the Piano Trainer.
 * @module types
 */

// ---------------------------------------------------------------------------
// Music primitives
// ---------------------------------------------------------------------------

export interface NoteEvent {
  /** Unique ID */
  id: string;
  /** MIDI note number (21 = A0, 108 = C8) */
  pitch: number;
  /** Position in beats */
  startBeat: number;
  /** Length in beats */
  durationBeats: number;
  /** MIDI velocity (1–127) */
  velocity: number;
  /** Which hand plays this note */
  hand: "left" | "right";
  /** Optional display label */
  label?: string;
  /** 0–1 for audio-derived notes */
  confidence?: number;
  /** Origin of the note */
  source?: "midi" | "musicxml" | "audio" | "manual" | "arranger";
}

export interface ChordEvent {
  /** e.g. "C", "F#", "N" */
  root: string;
  /** e.g. "maj", "min", "dim", "unknown" */
  quality: string;
  startBeat: number;
  durationBeats: number;
  confidence?: number;
  source?: string;
}

export interface KeySignature {
  /** e.g. "C", "Eb" */
  tonic: string;
  mode: "major" | "minor";
  confidence: number;
}

export interface HarmonyAnalysis {
  key: KeySignature;
  chords: ChordEvent[];
}

export interface TempoEvent {
  bpm: number;
  startBeat: number;
}

export interface TimeSignature {
  numerator: number;
  denominator: number;
}

// ---------------------------------------------------------------------------
// Song & arrangement
// ---------------------------------------------------------------------------

export interface Song {
  exerciseKind?: string;
  pedalEvents?: {beat:number; value:number}[];
  title: string;
  sourceType: "midi" | "musicxml" | "audio";
  format?: string;
  ticksPerBeat?: number;
  durationBeats: number;
  timeSignature?: TimeSignature;
  tempoEvents: TempoEvent[];
  /** Raw notes before arrangement */
  notes?: NoteEvent[];
  tracks?: Track[];
  /** MIDI channel hint */
  channel?: number;
}

export interface Track {
  id: string;
  name: string;
  role: "melody" | "bass" | "harmony" | "drums" | "piano" | "unknown";
  notes: NoteEvent[];
  confidence?: number;
}

export interface PracticeChunk {
  id: string;
  name: string;
  startBeat: number;
  endBeat: number;
  startBar?: number;
  endBar?: number;
  recommendedTempoPercent?: number;
}

export interface ArrangementSummary {
  melodyTrack: string | null;
  bassTrack: string | null;
  leftHandSource: string;
  handSplitStrategy: string;
  /** 0–100 */
  estimatedDifficulty: number;
  transposeSemitones?: number;
  durationBeats?: number;
}

export interface Arrangement {
  songId: string;
  level: "faithful" | "absolute_beginner" | "beginner" | "easy";
  options?: Record<string, unknown>;
  rightHand: NoteEvent[];
  leftHand: NoteEvent[];
  practiceChunks: PracticeChunk[];
  reviewedAttacks?: Record<string, string>;
  summary?: ArrangementSummary;
}

// ---------------------------------------------------------------------------
// Progress & evaluation
// ---------------------------------------------------------------------------

export interface ChunkProgress {
  bestAccuracy: number;
  attempts: number;
  lastAttempt?: Record<string, unknown>;
  missedNoteIds?: string[];
  timingErrorsByNote?: Record<string, number>;
}

export interface ProgressData {
  version: number;
  chunks: Record<string, ChunkProgress>;
}

export interface EvaluationSession {
  hits: number;
  misses: number;
  extras: number;
  timingErrors: number[];
  judgedNoteIds: Set<string>;
  missedNoteIds: Set<string>;
  timingErrorsByNote: Map<string, number>;
  toleranceBeats: number;
  missAfterBeats: number;
  /** Miss cursor over the onset-sorted list it was last used with (D3). */
  missCursor: number;
  missNotes: unknown;
  missBeat: number;
}

export interface LatencyProfile {
  latencyMs: number;
  active: boolean;
  samples: number[];
}

// ---------------------------------------------------------------------------
// Application state
// ---------------------------------------------------------------------------

/**
 * The application's own session: playback, selection and input.
 *
 * The practice document — song, time map, arrangement, harmony, the interval
 * indexes and the undo history — belongs to document-controller.js, the
 * attempt and its progress record to practice-session.js, and the canvas with
 * its caches to renderer.js (D1: one owner, explicit commands).
 */
export interface AppState {
  playing: boolean;
  paused: boolean;
  pausedBeat: number;
  barSelection: PracticeChunk | null;
  barDrag: Record<string, unknown> | null;
  pointerStartX: number;
  pointerStartY: number;
  pointerStartTime: number;
  pointerStartBeat: number;
  pointerGesture: "note" | "scroll" | "bar-select" | null;
  previousChunkSelection: string | null;
  /** D7: one pitch window shared by the roll and the on-screen keys. */
  pitchWindow: { low: number; high: number; span: number };
  focusedKeyPitch: number;
  /** D2: the rest wait mode is currently playing out, if any. */
  waitRest: { fromBeat: number; toBeat: number; restBeats: number } | null;
  /** D3: generation token the audio engine is playing. */
  audioGeneration: number;
  countingIn: boolean;
  lastMetronomeBeat: number | null;
  currentRepeat: number;
  repeatCount: number;
  passCountIn?: boolean;
  beatAtStart: number;
  /** On the audio clock: strikes heard before it belong to nothing. */
  attemptClock: number;
  tempoPercent: number;
  animation: number | null;
  /** D3: scheduler interval id — audio runs off rAF. */
  ticker: number | null;
  pendingDraw: number | null;
  activePitches: Set<number>;
  /** How far Z / X moved the computer keyboard's letters, in octaves. */
  octaveShift: number;
  /** Letter → the note it started. */
  activeComputerKeys: Map<string, number>;
  /** Pointer → the on-screen key it holds. */
  pressedPointers: Map<number, number>;
  /** Closes the hint while the next press on the roll adds a note. */
  addingNote: (() => void)|null;
  /** Pending key-flash timers, cleared when playback stops. */
  flashTimers: Set<number>;
  waitBeat: number;
  selectedNoteId: string | null;
  selectedChordKey: string | null;
  /** Parsed audio-job payload from the server; shape follows audio-job.js. */
  audioJob: Record<string, any> | null;
  audioImportFile: File | null;
  audioImportSource: string;
  audioImportJobId: string | null;
  audioImportPollTimer: number | null;
  latency: LatencyProfile;
  /** Guards the timeline slider against re-entering its own seek. */
  _seekInProgress?: boolean;
  /** A tap that ended a drag must not also select a note. */
  skipNextCanvasClick?: boolean;
  /** Auto-dismiss timer for the session summary. */
  _sessionSummaryTimer?: number | null;
  _firstLoadHandled: boolean;
  /** Notes in a row played right in this attempt (the HUD). */
  streak: number;
  /** performance.now() when the attempt started, for the practice diary. */
  attempt: ReturnType<typeof import("./attempt-window.js").createAttemptWindow>;
  /** Keys briefly shown green or red after they were played. */
  keyResults: Map<number, "correct" | "wrong">;
  /** Which keys are lit as "play next"; the DOM is touched only on change. */
  expectedKeySignature: string;
  /** The last attempt's result card model (for its buttons). */
  lastResult: any;
  /** Recent-songs id of the open document. */
  currentRecentId: string | null;
  /** The step-by-step review of doubtful notes is running. */
  reviewGuideActive: boolean;
}

