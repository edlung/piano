/**
 * The practice document and everything derived from it (D1).
 *
 * One owner for the song, its time map, the editable arrangement, the harmony
 * and the interval indexes the scheduler, the evaluator and the renderer read.
 * The document changes only through the commands below, each of which keeps
 * the derived values consistent: the transposed view is always re-derived from
 * the editable base, the indexes are rebuilt whenever the notes change, and the
 * memoised note selection is dropped with them.
 *
 * What is not here: playback, practice judging, the DOM.  The controller
 * answers questions about the music; the application decides what to do about
 * the answer.
 *
 * @module document-controller
 */

import { createFaithfulArrangement } from "./arrangement.js";
import { cloneArrangement } from "./editor.js";
import { createTimeMap } from "./musical-time.js";
import { createNoteIndex } from "./note-index.js";
import { normalizeSong } from "./note-input.js";
import { HIGHEST_PITCH, LOWEST_PITCH } from "./pitch-window.js";
import { createProjectDocumentId } from "./project-store.js";
import { transposeArrangement, transposeHarmony } from "./transpose.js";

/**
 * @typedef {"midi"|"audio"|"audio_import"|"arrangement"|"project"} DocumentSource
 */

/**
 * An arrangement built fresh from a song (rebuild -> createFaithfulArrangement,
 * arrangement.js) already has every note inside the instrument's playable
 * range.  One that arrives ready-made — an arrangement file, a restored
 * project — skips that step, so without this a note outside it would sit in
 * the document forever: counted, but never drawn, never on a key, never
 * sampled (the renderer, the keyboard and the sample cache all stop at
 * LOWEST_PITCH..HIGHEST_PITCH).
 *
 * @param {import('./types.ts').Arrangement|null|undefined} arr
 * @returns {import('./types.ts').Arrangement|null}
 */
function clampToInstrumentRange(arr) {
  if (!arr) {
    return arr ?? null;
  }
  // Returns the same array (or arrangement) reference when every note was
  // already in range — the overwhelmingly common case — so adopting an
  // arrangement that needed no repair is still "used as given", not a copy.
  const clampHand = (notes) => {
    if (!notes || notes.length === 0) {
      return notes;
    }
    let changed = false;
    const next = notes.map((note) => {
      const pitch = Math.min(HIGHEST_PITCH, Math.max(LOWEST_PITCH, Math.round(note.pitch)));
      if (pitch === note.pitch) {
        return note;
      }
      changed = true;
      return { ...note, pitch };
    });
    return changed ? next : notes;
  };
  const rightHand = clampHand(arr.rightHand);
  const leftHand = clampHand(arr.leftHand);
  if (rightHand === arr.rightHand && leftHand === arr.leftHand) {
    return arr;
  }
  return { ...arr, rightHand, leftHand };
}

export function createDocumentController(onEdit = () => {}) {
  /** @type {import('./types.ts').Song|null} */
  let song = null;
  let timeMap = createTimeMap({});
  /** What validation repaired or dropped in the input (D2). @type {object|null} */
  let report = null;
  /** @type {import('./types.ts').Arrangement|null} */
  let baseArrangement = null;
  /** @type {import('./types.ts').Arrangement|null} */
  let arrangement = null;
  /** @type {import('./types.ts').HarmonyAnalysis|null} */
  let harmony = null;
  /** @type {import('./types.ts').HarmonyAnalysis|null} */
  let baseHarmony = null;
  /** @type {{both: any, right: any, left: any}|null} */
  let index = null;
  /** Bumped whenever the notes change, so derived caches can be keyed on it. */
  let version = 0;
  /** @type {import('./types.ts').Arrangement[]} */
  let undoStack = [];
  /** @type {string|null} */
  let documentId = null;
  let revision = 0;
  /** @type {object|null} */
  let provenance = null;
  let transpose = 0;
  // A guided phrase may play a derived two-hand score. Keep the original
  // document intact for export, sync, undo and return to the arranger.
  let practicePart = null;
  let practiceSource = null;
  let memo = { key: "", notes: /** @type {import('./types.ts').NoteEvent[]} */ ([]) };

  function bothHands() {
    if (!arrangement) {
      return [];
    }
    return [...(arrangement.rightHand ?? []), ...(arrangement.leftHand ?? [])];
  }

  /**
   * Rebuild the interval indexes and invalidate what was derived from the old
   * notes.  Every path that changes the arrangement ends here (D3/D6).
   */
  function reindex() {
    if (arrangement !== practicePart) practicePart = practiceSource = null;
    version += 1;
    memo = { key: "", notes: [] };
    if (!arrangement) {
      index = null;
      return;
    }
    const right = arrangement.rightHand ?? [];
    const left = arrangement.leftHand ?? [];
    index = {
      both: createNoteIndex([...right, ...left]),
      right: createNoteIndex(right),
      left: createNoteIndex(left),
    };
  }

  /** Re-derive the played view from the editable base at the current transpose. */
  function derive() {
    arrangement = baseArrangement ? transposeArrangement(baseArrangement, transpose) : null;
    // Both views come from the base, including the harmony: a document without
    // a base harmony has no played harmony either.
    harmony = transposeHarmony(baseHarmony, transpose);
    reindex();
  }

  return {
    // --- the document's current shape -------------------------------------

    get song() { return song; },
    get timeMap() { return timeMap; },
    get inputReport() { return report; },
    get arrangement() { return arrangement; },
    get baseArrangement() { return baseArrangement; },
    get harmony() { return harmony; },
    get baseHarmony() { return baseHarmony; },
    get version() { return version; },
    get documentId() { return documentId; },
    get revision() { return revision; },
    get provenance() { return provenance; },
    get transpose() { return transpose; },
    get canUndo() { return undoStack.length > 0; },
    get loaded() { return Boolean(arrangement); },

    /** The fields project-store writes into a snapshot. */
    snapshotFields() {
      return { song, arrangement: practiceSource ?? arrangement, baseArrangement, harmony, baseHarmony, documentId, revision, provenance };
    },

    showPracticePart(hands) {
      if (!arrangement) return;
      practiceSource ??= arrangement;
      arrangement = practicePart = { ...practiceSource, ...hands };
      reindex();
    },

    hidePracticePart() {
      if (!practiceSource) return false;
      arrangement = practiceSource;
      reindex();
      return true;
    },

    // --- commands ---------------------------------------------------------

    /**
     * Take a raw song from any input path — MIDI, transcription, arrangement
     * file, restored project — through validation (D2) and build its time map.
     * The caller is handed the report so it can tell the user what was
     * repaired; nothing is silently dropped without being counted.
     */
    adopt(rawSong) {
      const normalized = normalizeSong(rawSong);
      song = normalized.song;
      timeMap = normalized.timeMap;
      report = normalized.report;
      return normalized;
    },

    /** Note the source the song came from, for the snapshot's provenance. */
    setSourceType(sourceType) {
      if (song) {
        song.sourceType = sourceType;
      }
    },

    /** Start a new document: a fresh id, revision 0 and a stated origin. */
    beginDocument(sourceType) {
      documentId = createProjectDocumentId();
      revision = 0;
      provenance = {
        sourceType,
        createdAt: new Date().toISOString(),
        sourceUnavailable: false,
      };
      return { documentId, revision, provenance };
    },

    /**
     * Adopt the identity of a saved project instead of starting a new one.
     * Every field is optional — an omitted one resets to the same default
     * a brand-new document starts with.
     * @param {{documentId?: any, revision?: any, provenance?: any}} [identity]
     */
    setIdentity({ documentId: id, revision: rev, provenance: origin } = {}) {
      documentId = id ?? null;
      revision = rev ?? 0;
      provenance = origin ?? null;
    },

    setHarmony(next) {
      baseHarmony = next ?? null;
      harmony = baseHarmony;
    },

    /** Apply the same patch to the played harmony and to its base. */
    patchChords(patch) {
      harmony = patch(harmony);
      baseHarmony = patch(baseHarmony);
      onEdit();
    },

    /**
     * Derive the arrangement from the song.  `fromSource` re-derives the
     * editable base, which drops manual edits and the undo history with it;
     * without it only the transposed view is rebuilt.
     */
    rebuild({ fromSource = false, transposeSemitones = transpose } = {}) {
      transpose = transposeSemitones;
      if (!song) {
        return false;
      }
      if (fromSource || !baseArrangement) {
        // arrangement.js is not typed tightly enough to assign straight across:
        // its `level` widens to string.  The shape is the Arrangement shape.
        baseArrangement = /** @type {any} */ (createFaithfulArrangement(song, { timeMap }));
        undoStack = [];
      }
      derive();
      return true;
    },

    /** Take an arrangement that arrived ready-made (an arrangement file). */
    adoptArrangement(next, { transposeSemitones = 0 } = {}) {
      transpose = transposeSemitones;
      const clamped = clampToInstrumentRange(next);
      baseArrangement = clamped;
      arrangement = clamped;
      undoStack = [];
      reindex();
    },

    /** Restore both views of a saved project, keeping its transposition. */
    restore({ baseArrangement: base, arrangement: played, harmony: h, baseHarmony: baseH, transposeSemitones = 0 }) {
      transpose = transposeSemitones;
      const clampedBase = clampToInstrumentRange(base);
      baseArrangement = clampedBase;
      arrangement = clampToInstrumentRange(played) ?? clampedBase;
      baseHarmony = baseH ?? h ?? null;
      harmony = h ?? null;
      undoStack = [];
      reindex();
    },

    /** Change the transposition, re-deriving the view from the base. */
    setTranspose(semitones) {
      transpose = semitones;
      derive();
    },

    /** Re-derive the view at the transposition already in force. */
    refresh() {
      derive();
    },

    /**
     * Edit the base arrangement through `transform`, keeping an undo step.
     * Returns false when there is nothing to edit.
     */
    edit(transform, { immutable = false } = {}) {
      if (!baseArrangement) {
        return false;
      }
      // Review actions replace only the changed hand or decision. Share the
      // rest between undo steps. Legacy transforms receive a private copy.
      const next = transform(immutable ? baseArrangement : cloneArrangement(baseArrangement));
      undoStack.push(baseArrangement);
      baseArrangement = next;
      derive();
      onEdit();
      return true;
    },

    /** Undo the last edit; returns false when the history is empty. */
    undo() {
      const previous = undoStack.pop();
      if (!previous) {
        return false;
      }
      baseArrangement = previous;
      derive();
      onEdit();
      return true;
    },

    /** Forget the document, keeping the controller usable (an empty draft). */
    clear() {
      song = null;
      baseArrangement = null;
      arrangement = null;
      undoStack = [];
      reindex();
    },

    // --- queries ----------------------------------------------------------

    /** The interval index for a hand mode, or null before a document loads. */
    noteIndexFor(handMode) {
      if (!index) {
        return null;
      }
      return index[handMode] ?? index.both;
    },

    /** Every note of both hands — the range the sample set has to cover (D6). */
    allNotes: bothHands,

    /** Total notes in the document, both hands. */
    get noteCount() {
      return index ? index.both.length : 0;
    },

    /**
     * Notes whose onset falls in [from, to) for this hand mode.  Memoised by
     * identity: the scheduler, the evaluator and the stats all ask for the
     * same list many times per second, and the evaluator caches its own pitch
     * index against the list it was handed.
     */
    onsetsIn(from, to, handMode) {
      const idx = this.noteIndexFor(handMode);
      if (!idx) {
        return [];
      }
      const key = `${version}:${handMode}:${from}:${to}`;
      if (memo.key === key) {
        return memo.notes;
      }
      const notes = idx.onsetsIn(from, to);
      memo = { key, notes };
      return notes;
    },

    /**
     * Notes sounding anywhere in [from, to) — interval intersection, so a long
     * hold that started before the window is still included (D3).
     */
    notesIn(from, to, handMode) {
      const idx = this.noteIndexFor(handMode);
      return idx ? idx.intersecting(from, to) : [];
    },

    // --- musical time (D2) ------------------------------------------------

    /** Bar length in beats at `beat` — 4 in 4/4, 3 in 6/8, 1.5 in 3/8. */
    beatsPerBar(beat = 0) {
      return timeMap.barLengthAtBeat(beat);
    },

    endBeat() {
      return Math.max(0, song?.durationBeats ?? arrangement?.summary?.durationBeats ?? 0);
    },

    barCount() {
      return timeMap.barCount(this.endBeat());
    },

    barIndexAtBeat(beat) {
      return timeMap.barAtBeat(Math.max(0, beat)).bar;
    },

    beatAtBarIndex(bar) {
      return timeMap.beatAtBar(bar);
    },

    barsInRange(from, to) {
      return timeMap.barsInRange(from, to);
    },
  };
}
