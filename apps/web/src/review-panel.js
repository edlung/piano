/**
 * Owns the sidebar Review panel: its DOM and the commands its buttons run
 * (D1 followup — one of the panels `main.js` used to hold with no owner of
 * its own, alongside tutor/exercises, import and project).
 *
 * `review.js` is the pure confidence/review-status logic; this module is
 * what wires it to the DOM. Like the editor, review doesn't own everything
 * it touches — it shares the single note/chord selection
 * (`state.selectedNoteId`/`selectedChordKey`) with the editor panel, and
 * jumping to the chunk a reviewed note or chord falls in writes the main
 * timeline's own idea of where playback starts (`elements.chunkSelect`,
 * `state.beatAtStart`) rather than anything review owns.
 *
 * All external dependencies — state, elements and the callbacks this panel
 * has to reach back into main.js for — are injected, following the same
 * shape as `audio-import-ui.js`'s `createAudioImportUI`.
 *
 * @module review-panel
 */

import { findArrangementNote, updateArrangementNote } from "./editor.js";
import { formatChord } from "./harmonic-analysis.js";
import { patchChordAtPosition, reviewedNote } from "./piano-utils.js";
import {
  arrangementConfidence,
  chordKey,
  confidenceClass,
  confidenceLabel,
  harmonyConfidence,
  hasReviewableContent,
  lowConfidenceChords,
  lowConfidenceNotes,
  nextLowConfidenceChord,
  nextLowConfidenceNote,
  reviewStatus,
} from "./review.js";

/**
 * @param {object} deps
 * @param {object} deps.state     shared app state: selectedNoteId,
 *   selectedChordKey, beatAtStart
 * @param {object} deps.elements  this panel's own DOM refs, plus the
 *   shared chunkSelect
 * @param {object} deps.doc       the document controller
 * @param {() => void} deps.afterArrangementChanged
 * @param {(options?: object) => void} deps.rebuildArrangement
 * @param {() => void} deps.updateUi
 * @param {() => void} deps.updateEditor
 * @param {() => void} deps.updateHarmonyUi
 * @param {() => void} deps.updateProgressUi
 * @param {() => void} deps.draw
 */
export function createReviewPanel(deps) {
  const {
    state,
    elements,
    doc,
    afterArrangementChanged,
    rebuildArrangement,
    updateUi,
    updateEditor,
    updateHarmonyUi,
    updateProgressUi,
    draw,
  } = deps;

  function selectedChord() {
    if (!state.selectedChordKey) {
      return null;
    }
    return (doc.harmony?.chords ?? []).find((chord) => chordKey(chord) === state.selectedChordKey) ?? null;
  }

  function patchEverywhere(chord, patch) {
    doc.patchChords((harmony) => patchChordAtPosition(harmony, chord, patch));
  }

  /** Jump the main timeline to the chunk a reviewed note/chord falls in. */
  function jumpToChunk(chunk) {
    if (!chunk) {
      return;
    }
    elements.chunkSelect.value = chunk.id;
    state.beatAtStart = chunk.startBeat;
  }

  function update() {
    // D7: review is a separate, optional scenario — a faithfully-imported
    // MIDI or demo song never carries a confidence value, so there is
    // nothing to ever review, and the panel should not sit there empty.
    elements.reviewSection.hidden = !hasReviewableContent(doc.arrangement, doc.harmony);
    if (elements.reviewSection.hidden) {
      return;
    }
    // Chords are estimated for every song, a MIDI file included; only a
    // transcription has notes the program was unsure about.
    const transcribed = hasReviewableContent(doc.arrangement, null);
    elements.reviewTitle.textContent = transcribed ? "Проверка распознавания" : "Аккорды";
    elements.reviewIntro.textContent = transcribed
      ? "Ноты сделаны из записи автоматически. Проверьте места, в которых программа не уверена."
      : "Аккорды определены по нотам автоматически. Если какой-то звучит иначе, поправьте его здесь.";
    elements.startReview.hidden = !transcribed;
    const doubtful = lowConfidenceNotes(doc.arrangement);
    const doubtfulChords = lowConfidenceChords(doc.harmony);
    const noteAverage = arrangementConfidence(doc.arrangement);
    const chordAverage = harmonyConfidence(doc.harmony);
    const status = reviewStatus(doc.arrangement, doc.harmony);
    const note = doc.arrangement && state.selectedNoteId ? findArrangementNote(doc.arrangement, state.selectedNoteId) : null;
    const chord = selectedChord();
    elements.lowConfidenceCount.textContent = String(doubtful.length);
    elements.lowChordCount.textContent = String(doubtfulChords.length);
    elements.noteConfidenceAvg.textContent = confidenceLabel(noteAverage);
    elements.noteConfidenceAvg.className = confidenceClass(noteAverage);
    elements.chordConfidenceAvg.textContent = confidenceLabel(chordAverage);
    elements.chordConfidenceAvg.className = confidenceClass(chordAverage);
    elements.reviewStatusValue.textContent = status.message;
    elements.reviewStatusValue.className = status.state === "complete" ? "high" : status.state === "needs_review" ? "medium" : "unknown";
    elements.selectedConfidence.textContent = confidenceLabel(note?.confidence);
    elements.selectedConfidence.className = confidenceClass(note?.confidence);
    elements.selectedChordConfidence.textContent = chord ? `${formatChord(chord)} · ${confidenceLabel(chord.confidence)}` : "—";
    elements.selectedChordConfidence.className = confidenceClass(chord?.confidence);
    elements.nextLowConfidence.disabled = doubtful.length === 0;
    elements.nextLowChord.disabled = doubtfulChords.length === 0;
    elements.acceptNote.disabled = !note;
    elements.acceptChord.disabled = !chord;
    elements.acceptAllNotes.disabled = doubtful.length === 0;
    elements.acceptAllChords.disabled = doubtfulChords.length === 0;
    elements.muteChord.disabled = !chord;
    elements.chordRootSelect.disabled = !chord;
    elements.chordQualitySelect.disabled = !chord;
    elements.applyChord.disabled = !chord;
    if (chord && chord.root !== "N") {
      elements.chordRootSelect.value = chord.root;
      elements.chordQualitySelect.value = chord.quality ?? "maj";
    }
  }

  function selectNextLowConfidence() {
    const note = nextLowConfidenceNote(doc.arrangement, state.selectedNoteId);
    if (!note) {
      return;
    }
    jumpToChunk(doc.arrangement.practiceChunks.find((chunk) => note.startBeat >= chunk.startBeat && note.startBeat < chunk.endBeat));
    state.selectedNoteId = note.id;
    updateEditor();
    updateHarmonyUi();
    updateProgressUi();
    draw();
  }

  function selectNextLowChord() {
    const chord = nextLowConfidenceChord(doc.harmony, state.selectedChordKey);
    if (!chord || !doc.arrangement) {
      return;
    }
    jumpToChunk(doc.arrangement.practiceChunks.find((chunk) => chord.startBeat < chunk.endBeat && chord.startBeat + chord.durationBeats > chunk.startBeat));
    state.selectedNoteId = null;
    state.selectedChordKey = chordKey(chord);
    updateEditor();
    updateHarmonyUi();
    updateProgressUi();
    draw();
  }

  function acceptSelectedNote() {
    const noteId = state.selectedNoteId;
    if (!noteId) {
      return;
    }
    const accepted = doc.edit((base) => updateArrangementNote(base, noteId, {
      confidence: 1,
      source: "manual",
    }));
    if (!accepted) {
      return;
    }
    afterArrangementChanged();
    updateUi();
    draw();
  }

  function acceptSelectedChord() {
    const chord = selectedChord();
    if (!chord || !doc.harmony) {
      return;
    }
    patchEverywhere(chord, { confidence: 1, source: "manual" });
    updateHarmonyUi();
    update();
  }

  function acceptAllNotes() {
    const doubtful = lowConfidenceNotes(doc.arrangement);
    if (doubtful.length === 0) {
      return;
    }
    const ids = new Set(doubtful.map((note) => note.id));
    const accepted = doc.edit((base) => ({
      ...base,
      rightHand: base.rightHand.map((note) => ids.has(note.id) ? reviewedNote(note) : note),
      leftHand: base.leftHand.map((note) => ids.has(note.id) ? reviewedNote(note) : note),
    }));
    if (!accepted) {
      return;
    }
    afterArrangementChanged();
    updateUi();
    draw();
  }

  function acceptAllChords() {
    const doubtful = lowConfidenceChords(doc.harmony);
    if (!doc.harmony || doubtful.length === 0) {
      return;
    }
    for (const chord of doubtful) {
      patchEverywhere(chord, { confidence: 1, source: "manual" });
    }
    state.selectedChordKey = null;
    updateHarmonyUi();
    update();
  }

  function muteSelectedChord() {
    const chord = selectedChord();
    if (!chord || !doc.harmony) {
      return;
    }
    patchEverywhere(chord, {
      root: "N",
      quality: "unknown",
      confidence: 1,
      source: "manual",
    });
    state.selectedChordKey = null;
    rebuildArrangement();
  }

  function applySelectedChordEdit() {
    const chord = selectedChord();
    if (!chord || !doc.harmony) {
      return;
    }
    const patch = {
      root: elements.chordRootSelect.value,
      quality: elements.chordQualitySelect.value,
      confidence: 1,
      source: "manual",
    };
    patchEverywhere(chord, patch);
    state.selectedChordKey = chordKey({ ...chord, ...patch });
    rebuildArrangement({ keepSelectedChord: true });
  }

  return {
    update,
    selectedChord,
    selectNextLowConfidence,
    selectNextLowChord,
    acceptSelectedNote,
    acceptSelectedChord,
    acceptAllNotes,
    acceptAllChords,
    muteSelectedChord,
    applySelectedChordEdit,
  };
}
