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

    /** Record one finished attempt against the chunk it was played on. */
    recordResult({ chunkId, summary, tempoPercent, identity }) {
      progress = recordAttempt(
        progress,
        chunkId,
        summary,
        tempoPercent,
        this.noteErrors(),
        identity,
      );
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
