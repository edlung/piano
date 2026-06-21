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
  judgedNoteIds: Set<string>;
  noteEvents: unknown[];
  extraEvents: unknown[];
  missedNoteIds: string[];
  timingErrorsByNote: Record<string, number>;
}

export interface LatencyProfile {
  latencyMs: number;
  active: boolean;
  samples: number[];
}

// ---------------------------------------------------------------------------
// Application state
// ---------------------------------------------------------------------------

export interface AppState {
  song: Song | null;
  arrangement: Arrangement | null;
  harmony: HarmonyAnalysis | null;
  baseHarmony: HarmonyAnalysis | null;
  audioJob: Record<string, unknown> | null;
  playing: boolean;
  paused: boolean;
  pausedBeat: number;
  beatAtStart: number;
  waitBeat: number;
  tempoPercent: number;
  currentRepeat: number;
  repeatCount: number;
  startedAt: number;
  countInUntil: number;
  barSelection: PracticeChunk | null;
  barDrag: Record<string, unknown> | null;
  previousChunkSelection: string | null;
  selectedNoteId: string | null;
  selectedChordKey: string | null;
  undoStack: Arrangement[];
  progressKey: string | null;
  progress: ProgressData;
  evaluation: EvaluationSession;
  latency: LatencyProfile;
  stats: { hits: number; misses: number; extras: number };
  animation: number | null;
  pendingDraw: number | null;
  canvasSize: { width: number; height: number; ratio: number };
  scheduledNotes: Set<number>;
  lastPlaybackBeat: number | null;
  judgedNotes: Set<string>;
  activePitches: Set<number>;
  activeComputerKeys: Set<string>;
  lastMetronomeBeat: number | null;
  audioImportJobId: string | null;
  audioImportPollTimer: number | null;
  audioImportSource: string;
  audioImportFile: File | null;
}
