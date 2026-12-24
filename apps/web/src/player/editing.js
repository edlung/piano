import { elements } from "./elements.js";
import { pitchName, beatToRollY, noteVisualHeight, playheadY } from "../piano-utils.js";
import { lanes } from "../motion/geometry.js";
import { addArrangementNote, deleteArrangementNote, findArrangementNote, placeNote } from "../editor.js";
import { recommendTranspose } from "../transpose.js";
import { lowConfidenceNotes } from "../review.js";

/** @param {import("./api.ts").Player} player */
export function createEditing(player) {
  const { doc, state, renderer, audio, motion, notify } = player;

  function handleTimelinePointerDown(event) {
    if (!doc.arrangement || event.button !== 0) {
      return;
    }
    event.preventDefault();
    const barIndex = player.barIndexFromTimelineX(event.clientX);
    state.barDrag = { source: "timeline", anchorBar: barIndex };
    player.selectBarRange(barIndex, barIndex);
    elements.timelineTrack.setPointerCapture?.(event.pointerId);
  }

  function handleTimelinePointerMove(event) {
    if (!state.barDrag || state.barDrag.source !== "timeline") {
      return;
    }
    player.selectBarRange(state.barDrag.anchorBar, player.barIndexFromTimelineX(event.clientX));
  }

  function handleRangePointerUp() {
    if (!state.barDrag) {
      return;
    }
    state.barDrag = null;
  }

  function handleRollWheel(event) {
    if (!doc.arrangement) {
      return;
    }
    event.preventDefault();
    const step = event.shiftKey ? 4 : 1;
    // Relative to the playhead, which during playback is not the attempt start.
    player.seekToBeat(player.currentBeat() + Math.sign(event.deltaY) * step, { selectFullSong: true });
  }

  // ---------------------------------------------------------------------------
  // Pointer gesture constants
  // ---------------------------------------------------------------------------

  const TAP_MOVE_THRESHOLD = 8;   // max pixels of movement to still count as a tap
  const LONG_PRESS_MS = 500;       // hold duration for long-press (beat selection)

  // ---------------------------------------------------------------------------
  // Scroll helper — translate vertical pointer movement into beat scroll
  // ---------------------------------------------------------------------------

  function applyScrollFromPointer(currentY) {
    const { pxPerBeat } = renderer.geometry(state.pitchWindow);
    // Finger moves down → positive dy → scroll toward later beats
    const dy = currentY - state.pointerStartY;
    const deltaBeats = dy / pxPerBeat;
    player.seekToBeat(state.pointerStartBeat - deltaBeats, { selectFullSong: true });
  }

  // ---------------------------------------------------------------------------
  // Pointer handlers — unified tap / scroll / long-press / bar-select
  // ---------------------------------------------------------------------------

  function pointerPos(event) {
    const rect = elements.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function handleRollPointerDown(event) {
    if (!doc.arrangement || event.button !== 0) return;

    const pos = pointerPos(event);
    const hit = hitTestNote(pos.x, pos.y);

    state.pointerStartX = pos.x;
    state.pointerStartY = pos.y;
    state.pointerStartTime = performance.now();
    state.pointerStartBeat = player.currentBeat();
    state.pointerGesture = hit ? 'note' : null;

    elements.canvas.setPointerCapture?.(event.pointerId);
  }

  function handleRollPointerMove(event) {
    if (!doc.arrangement || state.pointerStartTime === 0) return;

    const pos = pointerPos(event);
    const distX = Math.abs(pos.x - state.pointerStartX);
    const distY = Math.abs(pos.y - state.pointerStartY);

    // Already in a gesture — continue it
    if (state.pointerGesture === 'scroll') {
      event.preventDefault();
      applyScrollFromPointer(pos.y);
      return;
    }

    if (state.pointerGesture === 'bar-select') {
      event.preventDefault();
      player.selectBarRange(state.barDrag.anchorBar, barIndexFromRollY(pos.y), { seek: false });
      return;
    }

    // Not yet committed — decide based on movement direction
    if (distY >= TAP_MOVE_THRESHOLD && distY >= distX) {
      // Vertical swipe → scroll mode
      state.pointerGesture = 'scroll';
      state.barDrag = null;
      state.skipNextCanvasClick = true;
      event.preventDefault();
    } else if (distX >= TAP_MOVE_THRESHOLD && state.pointerGesture !== 'note') {
      // Horizontal drag on empty area → bar-select mode
      state.pointerGesture = 'bar-select';
      const barIndex = barIndexFromRollY(state.pointerStartY);
      state.barDrag = { source: "roll", anchorBar: barIndex };
      state.skipNextCanvasClick = true;
      player.selectBarRange(barIndex, barIndex, { seek: false });
      event.preventDefault();
    }
  }

  function handleRollPointerUp(event) {
    if (!doc.arrangement || state.pointerStartTime === 0) return;

    const duration = performance.now() - state.pointerStartTime;
    const pos = pointerPos(event);
    const distX = Math.abs(pos.x - state.pointerStartX);
    const distY = Math.abs(pos.y - state.pointerStartY);
    const moved = distX >= TAP_MOVE_THRESHOLD || distY >= TAP_MOVE_THRESHOLD;

    if (state.pointerGesture === 'scroll') {
      // Scroll already applied during pointermove — nothing extra
    } else if (state.pointerGesture === 'bar-select') {
      // Bar selection finalised during pointermove
      state.barDrag = null;
    } else if (!moved) {
      // Stationary press — distinguish tap vs long-press
      if (duration >= LONG_PRESS_MS) {
        // Long press → select beat/bar at the pressed position
        state.skipNextCanvasClick = true;
        const barIndex = barIndexFromRollY(state.pointerStartY);
        player.selectBarRange(barIndex, barIndex);
        try { navigator?.vibrate?.(15); } catch (_) { /* not supported */ }
      }
      // Short tap: let the `click` event fire → selectNoteAtPointer handles note selection
    }

    // Reset gesture state
    state.pointerStartTime = 0;
    state.pointerGesture = null;
  }

  // ---------------------------------------------------------------------------
  // Click handler — note selection on short tap (runs after pointerup)
  // ---------------------------------------------------------------------------

  function selectNoteAtPointer(event) {
    if (!doc.arrangement) return;
    if (state.skipNextCanvasClick) {
      state.skipNextCanvasClick = false;
      return;
    }
    const pos = pointerPos(event);
    if (state.addingNote) {
      addNoteAt(pos.x, pos.y);
      return;
    }
    const hit = hitTestNote(pos.x, pos.y);
    state.selectedNoteId = hit?.id ?? null;
    if (hit) {
      state.selectedChordKey = null;
      // Play the note sound and highlight the corresponding keyboard key
      audio.playNote(hit.pitch, hit.durationBeats * player.secondsPerBeat(), hit.velocity);
      player.flashKey(hit.pitch);
      elements.inputStatus.textContent = `Нота ${pitchName(hit.pitch)}`;
    }
    player.updateEditor();
    player.draw();
  }

  function hitTestNote(x, y) {
    const nowBeat = player.currentBeat();
    player.updateTimelineUi();
    // The hit test uses the geometry the frame was drawn with, so a tap lands on
    // the note the user is looking at.
    const { height, pxPerPitch, pxPerBeat, visibleBeats, playheadOffset } = renderer.geometry(state.pitchWindow);
    const candidates = [...player.visibleRollNotes(nowBeat, visibleBeats)].reverse();
    const layout = motion.enabled ? lanes(state.pitchWindow, elements.canvas.clientWidth) : null;

    return candidates.find((note) => {
      const noteY = beatToRollY(note.startBeat, nowBeat, pxPerBeat, height, playheadOffset);
      const noteHeight = noteVisualHeight(note, pxPerBeat);
      const lane = layout?.get(note.pitch);
      if (layout) {
        return lane && Math.abs(x - lane.x) <= lane.noteWidth / 2 && y >= noteY - noteHeight && y <= noteY;
      }
      const noteX = (note.pitch - state.pitchWindow.low) * pxPerPitch;
      return x >= noteX && x <= noteX + pxPerPitch && y >= noteY - noteHeight && y <= noteY;
    });
  }

  function barIndexFromRollY(y) {
    const nowBeat = player.currentBeat();
    const { height, pxPerBeat, playheadOffset } = renderer.geometry(state.pitchWindow);
    const beat = nowBeat + (playheadY(height, playheadOffset) - y) / pxPerBeat;
    return Math.max(0, Math.min(Math.max(0, player.songBarCount() - 1), player.barIndexAtBeat(beat)));
  }

  /** Closes "Нота удалена. Вернуть": it stands for the last correction only. */
  let forgetDeletion = null;

  function afterEdit() {
    forgetDeletion?.();
    forgetDeletion = null;
    player.afterArrangementChanged();
    player.updateUi();
    player.draw();
  }

  function editSelected(operation) {
    const noteId = state.selectedNoteId;
    if (!noteId || !doc.edit((base) => operation(base, noteId))) {
      return;
    }
    afterEdit();
  }

  function deleteSelected() {
    const noteId = state.selectedNoteId;
    const note = noteId ? findArrangementNote(doc.arrangement, noteId) : null;
    if (!note || !doc.edit((base) => deleteArrangementNote(base, noteId))) {
      return;
    }
    state.selectedNoteId = null;
    afterEdit();
    // The guide asks about the next note at once: its own words are enough.
    if (state.reviewGuideActive) return;
    const version = doc.version;
    forgetDeletion = notify(`Нота ${pitchName(note.pitch)} удалена.`, {
      action: {
        label: "Вернуть",
        // After another correction "undo" would take back that one instead.
        run: () => { if (doc.version === version) undoEdit(); },
      },
      timeout: 7000,
    });
  }

  /** The next press on the roll puts a note there. */
  function startAddingNote() {
    if (!doc.arrangement || state.addingNote) {
      return;
    }
    if (state.playing) {
      player.togglePause();
    }
    state.selectedNoteId = null;
    player.updateEditor();
    player.draw();
    document.body.classList.add("addingNote");
    state.addingNote = notify("Нажмите там, где не хватает ноты: по ширине — клавиша, по высоте — время.", {
      action: { label: "Отмена", run: stopAddingNote },
      timeout: 0,
    });
  }

  function stopAddingNote() {
    state.addingNote?.();
    state.addingNote = null;
    document.body.classList.remove("addingNote");
  }

  function addNoteAt(x, y) {
    const { width, height, pxPerPitch, pxPerBeat, playheadOffset } = renderer.geometry(state.pitchWindow);
    const beat = player.currentBeat() + (playheadY(height, playheadOffset) - y) / pxPerBeat;
    let pitch = state.pitchWindow.low + Math.floor(x / pxPerPitch);
    if (motion.enabled) {
      // The lanes are as wide as the keys under them, and the black ones overlap.
      let nearest = Infinity;
      for (const [candidate, lane] of lanes(state.pitchWindow, width)) {
        const distance = Math.abs(lane.x - x);
        if (distance < nearest) {
          nearest = distance;
          pitch = candidate;
        }
      }
    }
    if (beat < 0 || beat >= player.songEndBeat()) {
      notify("Здесь пьеса уже не звучит. Нажмите между её началом и концом.");
      return;
    }
    const id = `added-${Date.now().toString(36)}`;
    const note = placeNote(doc.allNotes(), { pitch, beat });
    stopAddingNote();
    if (!doc.edit((base) => addArrangementNote(base, { ...note, id, pitch: note.pitch - doc.transpose }))) return;
    state.selectedNoteId = id;
    afterEdit();
    audio.playNote(note.pitch, note.durationBeats * player.secondsPerBeat(), note.velocity);
    player.flashKey(note.pitch);
    player.announce(`Добавлена нота ${pitchName(note.pitch)}, ${player.barRangeText(note.startBeat)}.`);
  }

  function undoEdit() {
    if (!doc.undo()) {
      return;
    }
    if (state.selectedNoteId && !findArrangementNote(doc.baseArrangement, state.selectedNoteId)) {
      state.selectedNoteId = null;
    }
    afterEdit();
  }

  function downloadBlob(data, fileName, type) {
    const blob = new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  }

  function selectedTransposeSemitones() {
    if (elements.transposeSelect.value === "auto") {
      return recommendTranspose(doc.baseHarmony?.key);
    }
    return Number(elements.transposeSelect.value);
  }

  // --- note toolbar and guided review --------------------------------------------

  function clearNoteSelection() {
    state.selectedNoteId = null;
    player.updateEditor();
    player.draw();
  }

  /** Keep the note toolbar next to the selected note, inside the roll. */
  function positionNoteToolbar() {
    const note = doc.arrangement && state.selectedNoteId ? findArrangementNote(doc.arrangement, state.selectedNoteId) : null;
    if (!note) {
      return;
    }
    const { width, height, pxPerPitch, pxPerBeat, playheadOffset } = renderer.geometry(state.pitchWindow);
    const y = beatToRollY(note.startBeat, player.currentBeat(), pxPerBeat, height, playheadOffset);
    const top = y - noteVisualHeight(note, pxPerBeat);
    const lane = motion.enabled ? lanes(state.pitchWindow, width).get(note.pitch) : null;
    const x = lane?.x ?? (note.pitch - state.pitchWindow.low + .5) * pxPerPitch;
    const toolbar = elements.noteToolbar;
    const w = toolbar.offsetWidth || 360;
    const h = toolbar.offsetHeight || 44;
    const left = Math.max(8, Math.min(width - w - 8, x - w / 2));
    let toolbarTop = top - h - 10;
    if (toolbarTop < 8) {
      toolbarTop = y + 10;
    }
    toolbarTop = Math.max(8, Math.min(height - playheadOffset - h - 8, toolbarTop));
    toolbar.style.left = `${left}px`;
    toolbar.style.top = `${toolbarTop}px`;
  }

  function startReviewGuide() {
    if (!doc.arrangement || lowConfidenceNotes(doc.arrangement).length === 0) {
      notify("Сомнительных нот нет — всё распознано уверенно.", { type: "success" });
      return;
    }
    player.stopPlayback();
    state.reviewGuideActive = true;
    state.selectedNoteId = null;
    elements.reviewGuide.hidden = false;
    advanceReviewGuide();
  }

  function advanceReviewGuide() {
    if (!state.reviewGuideActive) {
      return;
    }
    const left = lowConfidenceNotes(doc.arrangement).length;
    if (left === 0) {
      endReviewGuide();
      notify("Проверка закончена — все сомнительные ноты просмотрены.", { type: "success" });
      return;
    }
    player.selectNextLowConfidence();
    const note = state.selectedNoteId ? findArrangementNote(doc.arrangement, state.selectedNoteId) : null;
    if (!note) {
      endReviewGuide();
      return;
    }
    // Bring the note into view, a beat above the hit line.
    state.beatAtStart = Math.max(player.selectedChunk().startBeat, note.startBeat - 1);
    state.waitBeat = state.beatAtStart;
    const confidence = Number.isFinite(note.confidence) ? ` Программа уверена на ${Math.round(note.confidence * 100)} %.` : "";
    elements.reviewGuideText.textContent =
      `Осталось проверить: ${left}. Нота ${pitchName(note.pitch)}, ${note.hand === "left" ? "левая" : "правая"} рука, ${player.barRangeText(note.startBeat)}.${confidence} Похоже на правду?`;
    player.updateEditor();
    player.draw();
    listenToSelectedNote();
  }

  /** Play the selected note with a beat of music around it. */
  function listenToSelectedNote() {
    const note = doc.arrangement && state.selectedNoteId ? findArrangementNote(doc.arrangement, state.selectedNoteId) : null;
    if (!note) {
      return;
    }
    audio.resume().catch(() => {});
    const from = Math.max(0, note.startBeat - 1);
    const spb = player.secondsPerBeat(note.startBeat);
    for (const other of doc.notesIn(from, note.startBeat + 1, "both")) {
      if (other.startBeat < from) {
        continue;
      }
      const delay = (other.startBeat - from) * spb * 1000;
      setTimeout(() => {
        audio.playNote(other.pitch, Math.min(1.2, other.durationBeats * spb), other.id === note.id ? 110 : 60);
        if (other.id === note.id) {
          player.flashKey(other.pitch);
        }
      }, delay);
    }
  }

  function endReviewGuide() {
    state.reviewGuideActive = false;
    elements.reviewGuide.hidden = true;
  }

  return {
    selectedTransposeSemitones, downloadBlob, positionNoteToolbar, undoEdit,
    clearNoteSelection, editSelected, deleteSelected, startAddingNote, stopAddingNote, startReviewGuide,
    listenToSelectedNote, advanceReviewGuide, endReviewGuide, handleTimelinePointerDown,
    handleTimelinePointerMove, handleRangePointerUp, selectNoteAtPointer, handleRollPointerDown,
    handleRollPointerMove, handleRollPointerUp, handleRollWheel,
  };
}
