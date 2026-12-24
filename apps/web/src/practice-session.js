/**
 * The practice attempt and its record (D1).
 *
 * One owner for what the player is doing right now — the live evaluation, the
 * notes already judged, the running hit/miss/extra counts — and for the
 * progress that outlives the attempt.  Judging itself stays in
 * live-evaluator.js and the storage format in progress-store.js; this module
 * holds them together so the application never has to keep the evaluation
 * session, the stats derived from it and the progress key in step by hand.
 *
 * Progress is keyed on the document's identity (D2): revision, hands,
 * transposition and evaluation mode.  Progress recorded for another identity
 * is a different record and must not be read — or written — under this one.
 *
 * @module practice-session
 */

import {
  createEvaluationSession,
  evaluationStats,
  judgeMisses,
  judgeNoteOn,
} from "./live-evaluator.js";
import { summarizePractice } from "./practice-engine.js";
import {
  loadProgress,
  makeProgressKey,
  recordAttempt,
  saveProgress,
} from "./progress-store.js";

/** A fresh record each time: a shared one would be mutated by recordAttempt. */
function emptyProgress() {
  return { version: 1, chunks: {} };
}

const EMPTY_STATS = { hits: 0, misses: 0, extras: 0 };

/**
 * @param {object} [options]
 * @param {Storage|null} [options.storage] where progress is kept; null keeps
 *   progress in memory only (a session with no place to save to).
 */
export function createPracticeSession({ storage = null } = {}) {
  let evaluation = createEvaluationSession();
  let stats = { ...EMPTY_STATS };
  /** @type {Set<string>} */
  let judged = new Set();
  let extras = [];
  let extraNotes = [];
  /** @type {string|null} */
  let progressKey = null;
  let progress = emptyProgress();

  /** The stats and the judged set are views of the evaluation, not copies. */
  function sync() {
    stats = evaluationStats(evaluation);
    judged = evaluation.judgedNoteIds;
  }

  // Keep failed writes keyed by document until retry. Never re-score on retry.
  const pending = new Map();
  function save() {
    if (!storage || !progressKey) return;
    pending.set(progressKey, progress);
    flush();
  }
  function flush() {
    for (const [key, value] of pending) {
      try {
        saveProgress(storage, key, value);
        pending.delete(key);
      } catch {
        return false;
      }
    }
    return true;
  }

  return {
    // --- the attempt ------------------------------------------------------

    get evaluation() { return evaluation; },
    get stats() { return stats; },
    /** Ids of the notes already judged in this attempt. */
    get judgedNotes() { return judged; },
    get extraBeats() { return extras; },
    get extraNotes() { return extraNotes; },

    /** Start a fresh attempt: nothing judged, no counts carried over. */
    beginAttempt() {
      evaluation = createEvaluationSession();
      stats = { ...EMPTY_STATS };
      judged = new Set();
      extras = [];
      extraNotes = [];
    },

    retrySave: flush,
    get unsaved() { return pending.size > 0; },
    clearJudged() {
      Object.assign(evaluation, createEvaluationSession());
      extras = [];
      extraNotes = [];
      sync();
    },

    /**
     * Judge one note-on against the notes in play.
     * @returns {{type: string, note?: any, timingErrorBeats?: number}}
     */
    noteOn(notes, { pitch, beat, mode }) {
      const result = judgeNoteOn(evaluation, notes, { pitch, beat, mode });
      if (result.type === "extra") {
        extras.push(beat);
        extraNotes.push({pitch,beat});
      }
      sync();
      return result;
    },

    /** Judge the notes whose window has passed; returns the ones missed. */
    missesAt(notes, beat) {
      const missed = judgeMisses(evaluation, notes, beat);
      if (missed.length > 0) {
        sync();
      }
      return missed;
    },

    /** Accuracy, message and the tempo to suggest next (practice-engine). */
    summarize(expectedNotes, tempoPercent) {
      return summarizePractice(stats, expectedNotes, tempoPercent);
    },

    /** Per-note detail for the progress record: what was missed and by how much. */
    noteErrors() {
      const detail = evaluationStats(evaluation);
      return {
        missedNoteIds: detail.missedNoteIds,
        timingErrorsByNote: detail.timingErrorsByNote,
      };
    },

    // --- the record -------------------------------------------------------

    get progress() { return progress; },
    get progressKey() { return progressKey; },

    /**
     * Point the session at a document.  Without `progress` the record for that
     * identity is loaded from storage; with it (a restored project) the given
     * record is adopted under the new key instead.
     *
     * @returns {boolean} whether the key changed
     */
    useDocument({ song, arrangement, identity, progress: restored = null }) {
      const key = song && arrangement ? makeProgressKey(song, arrangement, identity) : null;
      if (restored) {
        progressKey = key;
        progress = restored;
        return true;
      }
      if (key === progressKey) {
        return false;
      }
      progressKey = key;
      progress = pending.get(key) ?? (key && storage ? loadProgress(storage, key) : emptyProgress());
      return true;
    },

    /**
     * The chunks played from their first note to their last in this attempt,
     * whatever range was selected.
     * @param {Array<{id: string, startBeat: number}>} notes the notes in play
     * @param {Array<{id: string, startBeat: number, endBeat: number}>} chunks
     */
    passedChunks(notes, chunks) {
      return chunks.flatMap((chunk) => {
        const inside = notes.filter((note) => note.startBeat >= chunk.startBeat && note.startBeat < chunk.endBeat);
        if (inside.length === 0 || !inside.every((note) => judged.has(note.id))) {
          return [];
        }
        const misses = inside.filter((note) => evaluation.missedNoteIds.has(note.id)).length;
        const foreign = extraNotes.filter(({ beat }) => beat >= chunk.startBeat && beat < chunk.endBeat).length;
        return [{
          chunkId: chunk.id,
          expected: inside.length,
          hits: inside.length - misses,
          misses,
          extras: foreign,
          noteIds: new Set(inside.map((note) => note.id)),
        }];
      });
    },

    /**
     * Record one finished attempt against the chunk it was played on, and
     * against the chunks `passed` on the way (see passedChunks): a good run of
     * the whole piece must not leave its fragments untouched.  One attempt is
     * one write, so it is stored whole or not at all.
     * @param {{chunkId: string, summary: any, tempoPercent: number, identity?: any,
     *   passed?: Array<{chunkId: string, expected: number, hits: number, misses: number, extras: number, noteIds: Set<string>}>}} result
     */
    recordResult({ chunkId, summary, tempoPercent, identity, passed = [] }) {
      const errors = this.noteErrors();
      progress = recordAttempt(progress, chunkId, summary, tempoPercent, errors, identity);
      for (const { chunkId: id, expected, hits, misses, extras, noteIds } of passed) {
        progress = recordAttempt(
          progress,
          id,
          { accuracy: Math.round((hits / expected) * 100), hits, misses, extras },
          tempoPercent,
          {
            missedNoteIds: [...errors.missedNoteIds].filter((note) => noteIds.has(note)),
            timingErrorsByNote: new Map([...errors.timingErrorsByNote].filter(([note]) => noteIds.has(note))),
          },
          identity,
          { passing: true },
        );
      }
      save();
      return progress;
    },

    /** Throw away the record for this document, keeping the key. */
    clearProgress() {
      if (!progressKey) {
        return false;
      }
      progress = emptyProgress();
      save();
      return true;
    },
  };
}
