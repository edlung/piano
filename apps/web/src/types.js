/**
 * Shared type definitions for the Piano Trainer.
 *
 * These are JSDoc typedefs (not TypeScript) so they work with plain
 * JavaScript editors that support the TypeScript language service.
 * No runtime cost — purely for IDE autocompletion and documentation.
 *
 * @module types
 */

/**
 * A single note in a track or arrangement.
 *
 * @typedef {object} NoteEvent
 * @property {string} id            — unique ID
 * @property {number} pitch         — MIDI note number (21 = A0, 108 = C8)
 * @property {number} startBeat     — position in beats
 * @property {number} durationBeats — length in beats
 * @property {number} velocity      — MIDI velocity (1–127)
 * @property {'left'|'right'} hand  — which hand plays this note
 * @property {string} [label]       — optional display label
 * @property {number} [confidence]  — 0–1 for audio-derived notes
 * @property {'midi'|'musicxml'|'audio'|'manual'|'arranger'} [source]
 */

/**
 * @typedef {object} ChordEvent
 * @property {string} root           — e.g. "C", "F#", "N"
 * @property {string} quality        — e.g. "maj", "min", "dim", "unknown"
 * @property {number} startBeat
 * @property {number} durationBeats
 * @property {number} [confidence]
 * @property {string} [source]
 */

/**
 * @typedef {object} KeySignature
 * @property {string} tonic      — e.g. "C", "Eb"
 * @property {'major'|'minor'} mode
 * @property {number} confidence
 */

/**
 * @typedef {object} HarmonyAnalysis
 * @property {KeySignature} key
 * @property {ChordEvent[]} chords
 */

/**
 * @typedef {object} TempoEvent
 * @property {number} bpm
 * @property {number} startBeat
 */

/**
 * @typedef {object} TimeSignature
 * @property {number} numerator
 * @property {number} denominator
 */

/**
 * @typedef {object} Song
 * @property {string} title
 * @property {'midi'|'musicxml'|'audio'} sourceType
 * @property {string} [format]
 * @property {number} [ticksPerBeat]
 * @property {number} durationBeats
 * @property {TimeSignature} [timeSignature]
 * @property {TempoEvent[]} tempoEvents
 * @property {NoteEvent[]} [notes]            — raw notes before arrangement
 * @property {import('./types.js').Track[]} [tracks]
 * @property {number} [channel]               — MIDI channel hint
 */

/**
 * @typedef {object} Track
 * @property {string} id
 * @property {string} name
 * @property {'melody'|'bass'|'harmony'|'drums'|'piano'|'unknown'} role
 * @property {NoteEvent[]} notes
 * @property {number} [confidence]
 */

/**
 * @typedef {object} PracticeChunk
 * @property {string} id
 * @property {string} name
 * @property {number} startBeat
 * @property {number} endBeat
 * @property {number} [startBar]
 * @property {number} [endBar]
 * @property {number} [recommendedTempoPercent]
 */

/**
 * @typedef {object} ArrangementSummary
 * @property {string|null} melodyTrack
 * @property {string|null} bassTrack
 * @property {string} leftHandSource
 * @property {string} handSplitStrategy
 * @property {number} estimatedDifficulty     — 0–100
 * @property {number} [transposeSemitones]
 * @property {number} [durationBeats]
 */

/**
 * @typedef {object} Arrangement
 * @property {string} songId
 * @property {'faithful'|'absolute_beginner'|'beginner'|'easy'} level
 * @property {object} [options]
 * @property {NoteEvent[]} rightHand
 * @property {NoteEvent[]} leftHand
 * @property {PracticeChunk[]} practiceChunks
 * @property {ArrangementSummary} [summary]
 */

/**
 * @typedef {object} ChunkProgress
 * @property {number} bestAccuracy
 * @property {number} attempts
 * @property {object} [lastAttempt]
 * @property {string[]} [missedNoteIds]
 * @property {object} [timingErrorsByNote]
 */

/**
 * @typedef {object} ProgressData
 * @property {number} version
 * @property {Record<string, ChunkProgress>} chunks
 */

/**
 * @typedef {object} EvaluationSession
 * @property {Set<string>} judgedNoteIds
 * @property {Array} noteEvents
 * @property {Array} extraEvents
 * @property {string[]} missedNoteIds
 * @property {Record<string, number>} timingErrorsByNote
 */

/**
 * @typedef {object} LatencyProfile
 * @property {number} latencyMs
 * @property {boolean} active
 * @property {number[]} samples
 */

/**
 * @typedef {object} AppState
 * @property {Song|null} song
 * @property {Arrangement|null} arrangement
 * @property {HarmonyAnalysis|null} harmony
 * @property {HarmonyAnalysis|null} baseHarmony
 * @property {object|null} audioJob
 * @property {boolean} playing
 * @property {boolean} paused
 * @property {number} pausedBeat
 * @property {number} beatAtStart
 * @property {number} waitBeat
 * @property {number} tempoPercent
 * @property {number} currentRepeat
 * @property {number} repeatCount
 * @property {number} startedAt
 * @property {number} countInUntil
 * @property {PracticeChunk|null} barSelection
 * @property {object|null} barDrag
 * @property {string|null} previousChunkSelection
 * @property {string|null} selectedNoteId
 * @property {string|null} selectedChordKey
 * @property {Arrangement[]} undoStack
 * @property {string|null} progressKey
 * @property {ProgressData} progress
 * @property {EvaluationSession} evaluation
 * @property {LatencyProfile} latency
 * @property {{hits:number,misses:number,extras:number}} stats
 * @property {number|null} animation
 * @property {number|null} pendingDraw
 * @property {{width:number,height:number,ratio:number}} canvasSize
 * @property {Set<number>} scheduledNotes
 * @property {number|null} lastPlaybackBeat
 * @property {Set<string>} judgedNotes
 * @property {Set<number>} activePitches
 * @property {Set<string>} activeComputerKeys
 * @property {number|null} lastMetronomeBeat
 * @property {string|null} audioImportJobId
 * @property {number|null} audioImportPollTimer
 * @property {string} audioImportSource
 * @property {File|null} audioImportFile
 */

// eslint-disable-next-line no-unused-vars
const _types_defined = true; // file is pure typedef, no exports needed
