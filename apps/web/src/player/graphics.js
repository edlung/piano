import { elements } from "./elements.js";
import { renderHud, renderFragmentList } from "../app-ui.js";
import { plural, WORDS, chordPrompt } from "../ux-format.js";
import { findArrangementNote } from "../editor.js";
import { pitchName } from "../piano-utils.js";
import { confidenceLabel } from "../review.js";
import { summarizeProgress, chunkProgressMeta } from "../progress-store.js";
import { progressRange } from "../attempt-window.js";
import { formatChord } from "../harmonic-analysis.js";
import { hasPendingHistory } from "../practice-history.js";
import { expectedNotesAtBeat } from "../wait-mode.js";
import { chordWindow } from "../motion/chord-window.js";

/** @param {import("./api.ts").Player} player */
export function createGraphics(player) {
  const { state, motion, doc, practice, showRenderProfile, transport, renderer, EMPTY_ROLL_TEXT, audio } = player;

  function toggleSidebar() {
    const collapsed = elements.shell.classList.toggle("sidebarCollapsed");
    elements.toggleSidebar.setAttribute("aria-expanded", String(!collapsed));
    const icon = elements.toggleSidebar.querySelector(".sidebarToggleIcon");
    if (icon) {
      icon.textContent = collapsed ? "☰" : "✕";
    }
    if (collapsed) {
      elements.toggleSidebar.title = "Прогресс, настройки и файлы";
      elements.toggleSidebar.setAttribute("aria-label", "Открыть панель прогресса и настроек");
    } else {
      elements.toggleSidebar.title = "Закрыть панель";
      elements.toggleSidebar.setAttribute("aria-label", "Закрыть панель");
    }
    scheduleDraw();
  }

  function scheduleDraw() {
    if (state.pendingDraw !== null) {
      return;
    }
    state.pendingDraw = requestAnimationFrame(() => {
      state.pendingDraw = null;
      draw();
    });
  }

  /**
   * Compose the frame the renderer draws.  The scene is the only thing the
   * renderer sees of the application: the clock, the document's notes and the
   * selection, read once per frame (D1).
   *
   * @returns {import('../renderer.js').RenderScene}
   */
  function renderScene() {
    const nowBeat = player.currentBeat();
    return {
      waiting: state.playing && elements.modeSelect.value === "wait",
      nowBeat,
      pitchWindow: state.pitchWindow,
      notes: (view) => player.visibleRollNotes(nowBeat, view.visibleBeats),
      traces: state.playing && !motion.reduced ? player.studio?.tools.feedback.traces.events : undefined,
      cueOpacity: player.studio?.memory.active()?player.studio.memory.opacity:null,
      barsInRange: (from, to) => doc.timeMap.barsInRange(from, to),
      barSelection: state.barSelection,
      selectedNoteId: state.selectedNoteId,
      judged: elements.modeSelect.value === "demo"
        ? null
        : { hit: practice.judgedNotes, missed: practice.evaluation.missedNoteIds },
      countIn: countInBeatsRemaining(),
      overlay: showRenderProfile ? profileOverlayText : null,
    };
  }

  /** Beats left in the count-in, or null when none is running. */
  function countInBeatsRemaining() {
    if (!state.playing || !transport.isCountingIn(player.audioNow())) {
      return null;
    }
    return transport.countInRemainingBeats(player.clockTime());
  }

  function draw() {
    if (!doc.arrangement) {
      renderer.drawEmpty(EMPTY_ROLL_TEXT);
      return;
    }
    renderer.drawScene(renderScene());
    player.studio?.tools.display.tick(player.currentBeat());
    if (!elements.noteToolbar.hidden) {
      player.positionNoteToolbar();
    }
  }

  /** Dev readout for `?profile=1`: render percentiles and the sample budget. */
  function profileOverlayText() {
    const render = renderer.summary();
    const cache = audio.cacheStats();

    // Also publish the numbers on the DOM, so a tool driving the page can read
    // the measurement instead of inferring it from the UI.
    if (render.frames % 30 === 0) {
      document.body.dataset.pianoDiagnostics = JSON.stringify(
        /** @type {any} */ (window).pianoDiagnostics(),
      );
    }
    return `p50 ${render.p50.toFixed(1)} · p95 ${render.p95.toFixed(1)} / ${render.budgetMs} ms`
      + ` · ${render.window} кадров · сэмплы ${(cache.bytes / (1024 * 1024)).toFixed(1)}/`
      + `${(cache.limitBytes / (1024 * 1024)).toFixed(0)} MiB`;
  }

  function updateKeyboard() {
    for (const key of elements.keyboard.children) {
      const element = /** @type {HTMLElement} */ (key);
      const pitch = Number(element.dataset.pitch);
      const result = state.keyResults.get(pitch);
      element.classList.toggle("active", state.activePitches.has(pitch) && !result);
      element.classList.toggle("correct", result === "correct");
      element.classList.toggle("wrong", result === "wrong");
    }
  }

  function updateStats() {
    const expected = player.targetNotes().length;
    const summary = practice.summarize(expected, Number(elements.tempoSlider.value));
    const { hits, misses, extras } = practice.stats;
    elements.lastAttempt.classList.toggle("noAttempt", hits + misses + extras === 0);
    elements.hitCount.textContent = String(hits);
    elements.missCount.textContent = String(misses);
    elements.extraCount.textContent = String(extras);
    elements.accuracyValue.textContent = `${summary.accuracy} %`;
    renderHud(
      {
        hudAccuracy: elements.hudAccuracy,
        hudStreak: elements.hudStreak,
        hudHits: elements.hudHits,
        hudMisses: elements.hudMisses,
        hudExtras: elements.hudExtras,
      },
      { ...practice.stats, streak: state.streak },
    );
  }

  function updateModeHelp() {
    const mode = elements.modeSelect.value;
    const texts = {
      demo: "Просмотр без оценки.",
      practice: "Играйте вместе, ошибки считаются.",
      wait: "Песня ждёт правильные ноты.",
    };
    elements.modeHelp.textContent = texts[mode] || "";
    player.syncPracticeControls();
    updatePracticeOverlay();
    // Announce mode change to screen readers
    const modeLabels = { demo: "Режим Просмотр", practice: "Режим Практика", wait: "Режим Разбор" };
    if (modeLabels[mode]) {
      player.announce(modeLabels[mode]);
    }
  }

  function handleFirstLoad() {
    if (state._firstLoadHandled || !doc.arrangement) {
      return;
    }
    state._firstLoadHandled = true;

    // Announce song loaded
    if (doc.song) {
      player.announce(`Открыта песня ${doc.song.title}: ${plural(doc.arrangement.practiceChunks.length, WORDS.fragment)}.`);
    }
  }

  function updateEditor() {
    const note = doc.arrangement && state.selectedNoteId ? findArrangementNote(doc.arrangement, state.selectedNoteId) : null;
    const hasNote = Boolean(note);
    for (const button of [
      elements.pitchDown,
      elements.pitchUp,
      elements.timeBack,
      elements.timeForward,
      elements.shorter,
      elements.longer,
      elements.switchHand,
      elements.deleteNote,
    ]) {
      button.disabled = !hasNote;
    }
    elements.undo.disabled = !doc.canUndo;
    elements.editorStatus.textContent = note
      ? `${note.hand === "left" ? "Левая" : "Правая"} рука · ${pitchName(note.pitch)} · ${player.barRangeText(note.startBeat)} · уверенность ${confidenceLabel(note.confidence)}`
      : "Нажмите на ноту — рядом появится панель правки.";
    elements.noteToolbar.hidden = !note || state.playing;
    if (note) {
      elements.noteToolbarLabel.textContent = `${pitchName(note.pitch)} · ${note.hand === "left" ? "левая" : "правая"}`;
      const other = note.hand === "left" ? "правой" : "левой";
      elements.switchHand.textContent = `К ${other}`;
      elements.switchHand.title = `Отдать ноту ${other} руке (C)`;
      elements.switchHand.dataset.hand = note.hand === "left" ? "right" : "left";
      player.positionNoteToolbar();
    }
    player.updateReviewUi();
    player.view?.desk.selection();
  }

  function updateProgressUi() {
    const chunks = doc.arrangement?.practiceChunks ?? [];
    const summary = summarizeProgress(practice.progress, chunks);
    const selected = player.selectedChunk();
    const selectedProgress = practice.progress.chunks[progressRange(selected)];
    elements.masteredCount.textContent = `${summary.mastered} из ${summary.total}`;
    elements.attemptCount.textContent = String(summary.attempts);
    elements.bestChunkValue.textContent = selectedProgress ? `${selectedProgress.bestAccuracy ?? 0} %` : "—";
    elements.lastTempoValue.textContent = selectedProgress ? `${selectedProgress.lastAttempt?.tempoPercent ?? 0} %` : "—";
    elements.resetProgress.disabled = !practice.progressKey || summary.attempts === 0;
    renderFragmentList(
      elements.fragmentList,
      fragments(),
      (id) => {
        elements.chunkSelect.value = id;
        elements.chunkSelect.dispatchEvent(new Event("change"));
        updateProgressUi();
      },
    );
    player.syncPracticeControls();
  }

  /** Every fragment of the piece with its best result: the list and the line under the wave. */
  function fragments() {
    const selected = player.selectedChunk();
    return (doc.arrangement?.practiceChunks ?? []).map((chunk) => {
      const record = practice.progress.chunks?.[chunk.id];
      return {
        id: chunk.id,
        name: player.chunkDisplayName(chunk),
        startBeat: chunk.startBeat,
        endBeat: chunk.endBeat,
        state: chunkProgressMeta(practice.progress, chunk.id, chunk.name).state,
        best: record?.attempts ? (record.bestAccuracy ?? 0) : null,
        current: chunk.id === selected.id,
      };
    });
  }

  function updateHarmonyUi() {
    const harmony = doc.harmony;
    if (!harmony) {
      elements.keyValue.textContent = "—";
      elements.chunkChordValue.textContent = "—";
      elements.chordStrip.textContent = "Аккорды появятся, когда вы откроете песню.";
      return;
    }
    const key = harmony.key;
    const chunk = player.selectedChunk();
    const isFull = chunk.id === "__full__";
    const chunkChords = isFull
      ? harmony.chords
      : harmony.chords.filter((chord) => chord.startBeat < chunk.endBeat && chord.startBeat + chord.durationBeats > chunk.startBeat);
    elements.keyValue.textContent = key ? `${key.tonic} ${key.mode === "minor" ? "минор" : key.mode === "major" ? "мажор" : key.mode}` : "—";
    elements.chunkChordValue.textContent = chunkChords.length > 0 ? formatChord(chunkChords[0]) : "—";
    elements.chordStrip.textContent = chunkChords.slice(0, 16).map(formatChord).join("  ·  ") || "Аккордов не найдено";
  }

  /**
   * The developer-facing "job JSON" status panel is gone from the UI; the
   * source recording of an imported song is still offered on the Song tab.
   */
  function updateAudioJobUi() {
    player.updateAudioPreview();
  }

  function updateSaveWarning() {
    document.getElementById("saveWarning").hidden = !practice.unsaved && !hasPendingHistory(localStorage);
  }

  function resetProgress() {
    if (!practice.clearProgress()) {
      return;
    }
    updateSaveWarning();
    player.drafts.snapshot();
    player.updateUi();
  }

  // --- what the player sees while playing --------------------------------------

  function updatePracticeOverlay() {
    const mode = elements.modeSelect.value;
    const active = state.playing || state.paused;
    elements.practiceHud.hidden = !(active && mode !== "demo");
    elements.handLegend.hidden = !doc.arrangement;
    if (!(active && mode === "wait")) {
      elements.waitPrompt.hidden = true;
    }
    if (state.playing) {
      elements.noteToolbar.hidden = true;
    }
  }

  function clearExpectedKeys() {
    state.expectedKeySignature = "";
    for (const key of elements.keyboard.children) {
      key.classList.remove("expected", "expectedLeft", "waitTarget");
      player.aids.label(key,null);
    }
    elements.waitPrompt.hidden = true;
  }

  /**
   * Light up the keys to press next in the hand's colour; in Разбор also say
   * which notes the song is waiting for.  Runs on the transport tick, and only
   * touches the DOM when the set of keys changes.
   */
  function fitWaitChord(force = false) {
    if (!motion.enabled || !doc.arrangement || elements.modeSelect.value !== "wait" || state.activePitches.size > 0) return;
    const chord = expectedNotesAtBeat(player.visibleNotes(), state.waitBeat);
    player.aids.move(chordWindow(state.pitchWindow, chord, elements.keyboard.clientWidth, force),{chord:true});
  }

  function updateExpectedKeys(beat) {
    const mode = elements.modeSelect.value;
    if (!state.playing || mode === "demo" || !doc.arrangement || transport.isCountingIn(player.clockTime())) {
      if (state.expectedKeySignature) {
        clearExpectedKeys();
      }
      return;
    }
    const chunk = player.selectedChunk();
    const judged = practice.judgedNotes;
    let pending;
    if (mode === "wait") {
      fitWaitChord();
      pending = expectedNotesAtBeat(player.visibleNotes(), state.waitBeat).filter((note) => !judged.has(note.id));
    } else {
      pending = doc.notesIn(Math.max(chunk.startBeat, beat - 0.15), Math.min(chunk.endBeat, beat + 0.5), elements.handModeSelect.value)
        .filter((note) => note.startBeat >= beat - 0.15 && !judged.has(note.id));
    }
    pending=player.studio?.workshop.concealed()?[]:player.studio?.memory.filter(pending)??pending;
    const resting = mode === "wait" && state.waitRest && !player.studio?.workshop.concealed() && !player.studio?.memory.active?.();
    const signature = resting ? "rest:"+state.waitRest.toBeat : pending.map((note) => `${note.pitch}${note.hand === "left" ? "L" : "R"}`).sort().join(",");
    if (signature === state.expectedKeySignature) {
      return;
    }
    state.expectedKeySignature = signature;
    const left = new Set(pending.filter((note) => note.hand === "left").map((note) => note.pitch));
    const all = new Set(pending.map((note) => note.pitch));
    const byPitch=new Map(pending.map(n=>[n.pitch,n]));
    for (const key of elements.keyboard.children) {
      const pitch = Number(/** @type {HTMLElement} */ (key).dataset.pitch);
      key.classList.toggle("expected", all.has(pitch));
      key.classList.toggle("expectedLeft", left.has(pitch));
      key.classList.toggle("waitTarget", mode === "wait" && all.has(pitch));
      player.aids.label(key,byPitch.get(pitch));
    }
    if (resting) {
      elements.waitPrompt.textContent = "Пауза · " + Number(state.waitRest.restBeats.toFixed(1)) + " доли";
      elements.waitPrompt.hidden = false;
    } else if (mode === "wait" && pending.length > 0) {
      const first = doc.song?.exerciseKind?.startsWith("course-") && pending.length===1 &&
        pending[0].pitch===60 && player.targetNotes().length===1;
      elements.waitPrompt.textContent = first ? "Нажмите C4 · до · большой палец" :
        `Нажмите ${chordPrompt(pending.map((note) => note.pitch), pitchName)}`;
      elements.waitPrompt.title=elements.keyboard.clientWidth<660?
        (state.pitchWindow.span<24?"Показать две октавы":"Увеличить клавиши"):"Показать аккорд";
      elements.waitPrompt.hidden = false;
    } else {
      elements.waitPrompt.hidden = true;
    }
  }

  function flashKeyResult(pitch, result) {
    state.keyResults.set(pitch, result);
    updateKeyboard();
    setTimeout(() => {
      if (state.keyResults.get(pitch) === result) {
        state.keyResults.delete(pitch);
        updateKeyboard();
      }
    }, 260);
  }

  function flashHud(kind) {
    const className = kind === "bad" ? "flashBad" : "flashGood";
    elements.practiceHud.classList.add(className);
    setTimeout(() => elements.practiceHud.classList.remove(className), 260);
  }

  return {
    updateAudioJobUi, draw, scheduleDraw, updateHarmonyUi,
    updateStats, updateEditor, updateProgressUi, fragments, updateModeHelp,
    handleFirstLoad, updatePracticeOverlay, clearExpectedKeys, updateKeyboard,
    updateExpectedKeys, flashHud, flashKeyResult, updateSaveWarning,
    toggleSidebar, resetProgress, fitWaitChord,
  };
}
