/**
 * Owns the sidebar Tutor and Exercises panels (D1 followup — the other half
 * of main.js's un-owned panels, alongside review/import/project).
 *
 * tutor.js (and exercise-generator.js underneath it) already holds every
 * pure rule — which chunk to recommend, which exercises a chunk's error
 * pattern earns, what each one's recommended tempo/hand mode/loop count is.
 * This module is only the DOM glue: rendering the exercise list by hand (no
 * template engine in this app) and running what a button press means.
 *
 * It still shares the main chunk selector and beatAtStart with the rest of
 * the app (jumping to a recommended chunk is the main timeline's own idea
 * of "where we are", not the tutor's), and starting an exercise reaches
 * into tempo/hand-mode/loop/transport on purpose — "start this exercise"
 * legitimately spans more than this panel's own DOM.
 *
 * @module tutor-panel
 */

import { nextTutorChunk, tutorExercises, tutorMessage } from "./tutor.js";

/**
 * @param {object} deps
 * @param {object} deps.state     shared app state: beatAtStart
 * @param {object} deps.elements  this panel's own DOM refs, plus the
 *   shared chunkSelect/handModeSelect/modeSelect
 * @param {object} deps.doc       the document controller
 * @param {object} deps.practice  the practice session (reads .progress)
 * @param {() => object} deps.selectedChunk
 * @param {() => void} deps.updateHarmonyUi
 * @param {() => void} deps.updateProgressUi
 * @param {(percent: number) => void} deps.setTempoPercent
 * @param {(enabled: boolean) => void} deps.setLoopEnabled
 * @param {() => Promise<void>} deps.startPlayback
 * @param {() => void} deps.draw
 * @param {(chunk: object) => string} [deps.chunkDisplayName] how a fragment is named
 * @param {(beat: number) => string} [deps.placeOf] names a place in the music ("такт 3")
 * @param {(from: number, to: number) => void} [deps.selectBeats] selects the bars around a spot
 */
export function createTutorPanel(deps) {
  const {
    state,
    elements,
    doc,
    practice,
    selectedChunk,
    updateHarmonyUi,
    updateProgressUi,
    setTempoPercent,
    setLoopEnabled,
    startPlayback,
    draw,
  } = deps;

  function exerciseIcon(type) {
    if (type === "isolation") return "🎯";
    if (type === "rhythm") return "🥁";
    if (type === "hands_separate") return "🖐";
    if (type === "tempo_ramp") return "📈";
    return "🎵";
  }

  function updateExercises() {
    const chunk = selectedChunk();
    if (!chunk || !doc.arrangement || chunk.id === "__full__") {
      elements.exerciseList.hidden = true;
      return;
    }
    const exercises = tutorExercises(chunk.id, practice.progress, doc.arrangement, { placeOf: deps.placeOf });
    if (exercises.length === 0) {
      elements.exerciseList.hidden = true;
      return;
    }
    elements.exerciseList.hidden = false;
    elements.exerciseItems.innerHTML = "";

    for (const ex of exercises) {
      const item = document.createElement("div");
      item.className = "exerciseItem";

      const icon = document.createElement("span");
      icon.className = "exerciseIcon";
      icon.textContent = exerciseIcon(ex.type);
      icon.setAttribute("aria-hidden", "true");
      icon.setAttribute("role", "img");

      const info = document.createElement("div");
      info.className = "exerciseInfo";
      const label = document.createElement("div");
      label.className = "exerciseLabel";
      label.textContent = ex.label;
      const desc = document.createElement("div");
      desc.className = "exerciseDesc";
      desc.textContent = ex.description;
      info.append(label, desc);

      const startBtn = document.createElement("button");
      startBtn.textContent = "Старт";
      startBtn.type = "button";
      startBtn.className = "exerciseStartBtn";
      startBtn.title = `Начать упражнение: ${ex.label}`;
      startBtn.setAttribute("aria-label", `Начать упражнение: ${ex.label}`);
      startBtn.addEventListener("click", () => startExercise(ex));

      item.setAttribute("aria-label", `${ex.label}: ${ex.description}`);
      item.append(icon, info, startBtn);
      elements.exerciseItems.append(item);
    }
  }

  function startExercise(exercise) {
    if (!doc.arrangement) {
      return;
    }
    // If the exercise targets a specific chunk, select it.
    if (exercise.chunkId) {
      elements.chunkSelect.value = exercise.chunkId;
      state.beatAtStart = selectedChunk().startBeat;
    } else if (Number.isFinite(exercise.targetEndBeat)) {
      // Otherwise it is about one spot: just the bars around it.
      deps.selectBeats?.(exercise.targetStartBeat, exercise.targetEndBeat);
    }
    setTempoPercent(exercise.recommendedTempo);
    elements.handModeSelect.value = exercise.recommendedHandMode;
    // Progress is kept per hand: the change has to be heard, not only shown.
    elements.handModeSelect.dispatchEvent?.(new Event("change"));
    setLoopEnabled(Number(exercise.recommendedLoops || 1) > 1);
    elements.modeSelect.value = "practice";
    updateHarmonyUi();
    updateProgressUi();
    update();
    draw();
    startPlayback();
  }

  function update() {
    const chunks = doc.arrangement?.practiceChunks ?? [];
    const next = nextTutorChunk(chunks, practice.progress);
    elements.tutorMessage.textContent = tutorMessage(chunks, practice.progress, deps.chunkDisplayName ?? null);
    // Every fragment is there: what is left is the piece they make.
    const whole = !next && chunks.length > 1;
    elements.focusChunk.disabled = !next && !whole;
    elements.focusChunk.hidden = chunks.length > 0 && !next && !whole;
    elements.focusChunk.textContent = whole ? "Выбрать всю пьесу" : "Перейти к этому фрагменту";
    updateExercises();
  }

  function selectFocus() {
    const chunks = doc.arrangement?.practiceChunks ?? [];
    const next = nextTutorChunk(chunks, practice.progress);
    if (!next && chunks.length < 2) {
      return;
    }
    elements.chunkSelect.value = next?.chunkId ?? "__full__";
    state.beatAtStart = selectedChunk().startBeat;
    updateHarmonyUi();
    updateProgressUi();
    update();
    draw();
  }

  return { update, selectFocus, startExercise };
}
