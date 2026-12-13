import { zoomPitchWindow, fitPitchWindow, keyMetrics } from "../pitch-window.js";
import { neededPitchRange } from "../sample-cache.js";
import { elements } from "./elements.js";
import { isBlackPitch, pitchName, barSelectionLabel, formatSemitones, clampBeat, timelineStep } from "../piano-utils.js";
import { songSummaryLine, plural, WORDS, fragmentOptionLabel, difficultyLabel, formatClock } from "../ux-format.js";
import { MAX_VISIBLE_BEATS } from "../piano-roll-view.js";

/** @param {import("./api.ts").Player} player */
export function createViewport(player) {
  const { state, doc, practice, transport, motion, notify } = player;

  /**
   * D7: the roll and the keys share one pitch window.  Changing it rebuilds the
   * keys, drops the cached grid layer and redraws.
   */
  function setPitchWindow(next) {
    if (!next || (next.low === state.pitchWindow.low && next.high === state.pitchWindow.high)) {
      return;
    }
    state.pitchWindow = next;
    player.buildKeyboard();
    updateZoomUi();
    player.scheduleDraw();
  }

  function zoomPitch(factor) {
    setPitchWindow(zoomPitchWindow(state.pitchWindow, factor, { center: state.focusedKeyPitch }));
  }

  function fitPitchWindowToSong() {
    const range = doc.arrangement
      ? neededPitchRange([...doc.arrangement.rightHand, ...doc.arrangement.leftHand], { pad: 0 })
      : null;
    setPitchWindow(fitPitchWindow(range));
  }

  /** Say how wide the window is, and whether the keys are big enough to play. */
  function updateZoomUi() {
    if (!elements.zoomValue) {
      return;
    }
    const metrics = keyMetrics(state.pitchWindow, elements.keyboard.clientWidth || 390, isBlackPitch);
    const octaves = (state.pitchWindow.span / 12).toFixed(1).replace(/\.0$/, "");
    elements.zoomValue.textContent = `${pitchName(state.pitchWindow.low)}–${pitchName(state.pitchWindow.high)} · ${octaves} окт.`;
    elements.zoomValue.title = metrics.playable
      ? `Клавиша ${Math.round(metrics.whiteKeyPx)} px`
      : `Клавиша ${Math.round(metrics.whiteKeyPx)} px — для игры лучше сузить диапазон`;
    elements.keyboard.classList.toggle("tooNarrow", !metrics.playable);
  }

  /** The interval index for the hand mode in force. */
  function handNoteIndex(handMode = elements.handModeSelect.value) {
    return doc.noteIndexFor(handMode);
  }

  function resetBarSelection() {
    const restoreChunk = state.previousChunkSelection;
    state.barSelection = null;
    state.barDrag = null;
    state.previousChunkSelection = null;
    elements.timelineSelection?.classList.remove("active");
    const barOption = elements.chunkSelect.querySelector('option[value="__bars__"]');
    barOption?.remove();
    if (elements.chunkSelect.value === "__bars__") {
      const restoreOption = /** @type {HTMLOptionElement|null} */ (
        restoreChunk ? elements.chunkSelect.querySelector(`option[value="${restoreChunk}"]`) : null
      );
      const nextValue =
        restoreOption?.value ??
        /** @type {HTMLOptionElement|null} */ (
          elements.chunkSelect.querySelector('option[value="__full__"]')
        )?.value ??
        /** @type {HTMLOptionElement|null} */ (
          elements.chunkSelect.querySelector('option[value^="chunk-"]')
        )?.value ??
        "";
      if (nextValue) {
        elements.chunkSelect.value = nextValue;
      }
    }
    if (elements.timelineBars) {
      elements.timelineBars.dataset.barCount = "";
      elements.timelineBars.dataset.endBeat = "";
    }
  }

  function updateUi() {
    const song = doc.song;
    const arrangement = doc.arrangement;
    elements.songTitle.textContent = song.title;
    elements.songMeta.textContent = songSummaryLine({
      seconds: doc.timeMap.beatToSeconds(songEndBeat()),
      bars: songBarCount(),
      difficulty: arrangement.summary?.estimatedDifficulty ?? null,
    });
    document.title = `${song.title} — Piano Trainer`;
    elements.startScreen.hidden = true;
    document.body.classList.remove("noDocument");
    elements.play.disabled = false;
    elements.stop.disabled = false;
    elements.chunkSelect.disabled = false;
    elements.exportMidi.disabled = false;
    elements.openNeothesia.disabled = false;
    elements.exportJson.disabled = false;
    elements.exportReport.disabled = false;
    elements.saveProject.disabled = false;
    updateTimelineUi();
    const currentChunkId = elements.chunkSelect.value;
    elements.chunkSelect.innerHTML = "";
    // "Full song" option
    const fullOption = document.createElement("option");
    fullOption.value = "__full__";
    fullOption.textContent = `Вся песня · ${plural(songBarCount(), WORDS.bar)}`;
    elements.chunkSelect.append(fullOption);
    if (state.barSelection) {
      const barOption = document.createElement("option");
      barOption.value = "__bars__";
      barOption.textContent = barSelectionLabel(state.barSelection, songBeatsPerBar());
      elements.chunkSelect.append(barOption);
    }
    for (const chunk of arrangement.practiceChunks) {
      const option = document.createElement("option");
      option.value = chunk.id;
      option.textContent = fragmentOptionLabel(player.chunkDisplayName(chunk), practice.progress.chunks?.[chunk.id]);
      elements.chunkSelect.append(option);
    }
    if (currentChunkId && (
      currentChunkId === "__full__" ||
      currentChunkId === "__bars__" && state.barSelection ||
      arrangement.practiceChunks.some((chunk) => chunk.id === currentChunkId)
    )) {
      elements.chunkSelect.value = currentChunkId;
    } else if (state.barSelection) {
      elements.chunkSelect.value = "__bars__";
    }
    elements.rightCount.textContent = String(arrangement.rightHand.length);
    elements.leftCount.textContent = String(arrangement.leftHand.length);
    elements.chunkCount.textContent = String(arrangement.practiceChunks.length);
    const difficulty = difficultyLabel(arrangement.summary?.estimatedDifficulty);
    elements.difficultyScore.textContent = difficulty ? `${"★".repeat(difficulty.stars)}${"☆".repeat(3 - difficulty.stars)} ${difficulty.text}` : "—";
    elements.difficultyHint.textContent = difficulty?.description ?? "";
    elements.transposeValue.textContent = formatSemitones(arrangement.summary?.transposeSemitones ?? 0);
    player.updateHarmonyUi();
    player.updateStats();
    player.updateEditor();
    player.updateProgressUi();
    player.updateReviewUi();
    player.updateTutorUi();
    player.updateAudioPreview();
    player.updateModeHelp();
    player.handleFirstLoad();
    player.view?.songChanged();
  }

  function disableSongControls() {
    elements.play.disabled = true;
    elements.stop.disabled = true;
    elements.chunkSelect.disabled = true;
    elements.exportMidi.disabled = true;
    elements.openNeothesia.disabled = true;
    elements.exportJson.disabled = true;
    elements.exportReport.disabled = true;
    elements.saveProject.disabled = true;
    elements.timelineSlider.disabled = true;
    elements.timelineSlider.value = "0";
    elements.timelineSlider.max = "0";
    elements.timelinePlayhead.style.display = "none";
    elements.timelineValue.textContent = "0:00 / 0:00";
    elements.timelineTrack.classList.add("disabled");
    if (elements.timelineChunks) elements.timelineChunks.innerHTML = "";
    elements.timelineBars.innerHTML = "";
    elements.timelineSelection.classList.remove("active");
    elements.rightCount.textContent = "0";
    elements.leftCount.textContent = "0";
    elements.chunkCount.textContent = "0";
    elements.difficultyScore.textContent = "—";
  }

  function selectedChunk() {
    if (elements.chunkSelect.value === "__bars__" && state.barSelection) {
      const chunk=player.studio?.workshop.windowFor(state.barSelection)??state.barSelection;
      return player.studio?.repair.windowFor(chunk)??chunk;
    }
    if (elements.chunkSelect.value === "__full__") {
      const dur = songEndBeat() || 16;
      return { id: "__full__", name: "Вся песня", startBeat: 0, endBeat: dur };
    }
    const chunks = doc.arrangement?.practiceChunks
      ?? [{ id: "__full__", name: "Вся песня", startBeat: 0, endBeat: 16 }];
    return chunks.find((chunk) => chunk.id === elements.chunkSelect.value) ?? chunks[0];
  }

  function selectBarRange(startBar, endBar, { seek = true } = {}) {
    player.studio?.resetLesson();
    if (!doc.arrangement) {
      return;
    }
    if (elements.chunkSelect.value !== "__bars__") {
      state.previousChunkSelection = elements.chunkSelect.value;
    }
    const maxBar = Math.max(0, songBarCount() - 1);
    const firstBar = Math.max(0, Math.min(maxBar, Math.min(startBar, endBar)));
    const lastBar = Math.max(0, Math.min(maxBar, Math.max(startBar, endBar)));
    const startBeat = beatAtBarIndex(firstBar);
    const endBeat = Math.min(songEndBeat(), beatAtBarIndex(lastBar + 1));
    state.barSelection = {
      id: "__bars__",
      name: barSelectionLabel({ startBeat, endBeat, startBar: firstBar, endBar: lastBar }),
      startBeat,
      endBeat,
      startBar: firstBar,
      endBar: lastBar,
    };
    if (seek) {
      // Timeline click/drag — navigate the view to the selection start.
      state.beatAtStart = startBeat;
      state.waitBeat = startBeat;
    }
    state.selectedNoteId = null;
    ensureBarOption();
    elements.chunkSelect.value = "__bars__";
    if ((state.playing || state.paused) && seek) {
      if (state.paused) state.pausedBeat = startBeat;
      transport.setNotes(visibleNotes());
      state.audioGeneration = transport.seek(startBeat, player.audioNow());
      player.releaseScheduledAudio();
      resetActiveAttempt(startBeat);
      state.lastMetronomeBeat = null;
      state.waitRest = null;
    }
    player.updateHarmonyUi();
    player.updateProgressUi();
    updateTimelineUi();
    player.updateEditor();
    player.scheduleDraw();
  }

  function ensureBarOption() {
    if (!state.barSelection || elements.chunkSelect.querySelector('option[value="__bars__"]')) {
      const option = elements.chunkSelect.querySelector('option[value="__bars__"]');
      if (option) {
        option.textContent = barSelectionLabel(state.barSelection, songBeatsPerBar());
      }
      return;
    }
    const option = document.createElement("option");
    option.value = "__bars__";
    option.textContent = barSelectionLabel(state.barSelection, songBeatsPerBar());
    const firstChunk = elements.chunkSelect.querySelector('option[value^="chunk-"]');
    elements.chunkSelect.insertBefore(option, firstChunk);
  }

  /** Bar length in beats at `beat` — 4 in 4/4, 3 in 6/8, 1.5 in 3/8 (D2). */
  function songBeatsPerBar(beat = 0) {
    return doc.beatsPerBar(beat);
  }

  function songBarCount() {
    return doc.barCount();
  }

  function barIndexAtBeat(beat) {
    return doc.barIndexAtBeat(beat);
  }

  function beatAtBarIndex(bar) {
    return doc.beatAtBarIndex(bar);
  }

  function barIndexFromTimelineX(clientX) {
    const rect = elements.timelineTrack.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const barCount = songBarCount();
    return Math.min(barCount - 1, Math.floor(ratio * barCount));
  }

  function songEndBeat() {
    return doc.endBeat();
  }

  function updateTimelineUi(beatOverride = null) {
    if (!doc.arrangement) {
      elements.timelineSlider.disabled = true;
      elements.timelineSlider.max = "0";
      elements.timelineSlider.value = "0";
      elements.timelineSlider.removeAttribute("aria-valuetext");
      elements.timelinePlayhead.style.display = "none";
      elements.timelineValue.textContent = "0:00 / 0:00";
      return;
    }
    const endBeat = songEndBeat();
    const beat = clampBeat(beatOverride ?? player.currentBeat(), endBeat);
    const pct = endBeat > 0 ? (beat / endBeat) * 100 : 0;
    elements.timelineSlider.disabled = false;
    elements.timelineTrack.classList.remove("disabled");
    elements.timelineSlider.max = String(Math.max(0, endBeat));
    elements.timelineSlider.step = String(timelineStep(endBeat));
    elements.timelineSlider.value = String(beat);
    // P13: human-readable value for screen readers
    const scale = player.tempoScale();
    const nowText = formatClock(doc.timeMap.beatToSeconds(beat) / scale);
    const totalText = formatClock(doc.timeMap.beatToSeconds(endBeat) / scale);
    const barText = `такт ${Math.min(songBarCount(), barIndexAtBeat(beat) + 1)} из ${songBarCount()}`;
    elements.timelineSlider.setAttribute("aria-valuetext", `${nowText} из ${totalText}, ${barText}`);
    // Custom playhead — left percentage is relative to parent width
    elements.timelinePlayhead.style.display = "";
    elements.timelinePlayhead.style.left = `${pct}%`;
    elements.timelineValue.textContent = `${nowText} / ${totalText} · ${barText}`;
    if (motion.enabled) {
      player.view?.position(beat, endBeat, nowText, totalText);
    } else {
      player.renderClassicTimeline();
    }
  }

  function resetActiveAttempt(beat) {
    // A seek or change of hands starts a new scoring interval. Keep its
    // reference separate from a take that the user was already recording.
    if(player.studio?.tools.recorder.active()) {
      player.studio.tools.recorder.finish(true);
      notify("Запись остановлена при смене фрагмента. Сыгранные ноты доступны в дублях.");
    }
    practice.beginAttempt();
    state.streak = 0;
    state.attempt.begin(visibleNotes(), selectedChunk(), beat, state.paused);
    player.studio?.tools.feedback.clear();
    player.studio?.tools.midi.begin();
    state.attempt.tempo(doc.timeMap,beat,state.tempoPercent);
    player.updateStats();
  }

  function targetNotes() {
    return state.attempt.notes ?? visibleNotes();
  }

  function visibleNotes() {
    const chunk = selectedChunk();
    return doc.onsetsIn(chunk.startBeat, chunk.endBeat, elements.handModeSelect.value);
  }

  function visibleRollNotes(nowBeat = player.currentBeat(), visibleBeats = MAX_VISIBLE_BEATS) {
    const fromBeat = Math.max(0, nowBeat - 1);
    const toBeat = nowBeat + visibleBeats + 1;
    const chunk = selectedChunk();
    // For bar selections ("__bars__") the chunk boundaries are the loop region —
    // still show the full visible window for musical context.  Practice chunks
    // intentionally clamp to keep the player focused on the current section.
    const clampToChunk = chunk.id !== "__bars__";
    const rangeStart = clampToChunk ? Math.max(fromBeat, chunk.startBeat) : fromBeat;
    const rangeEnd = clampToChunk ? Math.min(toBeat, chunk.endBeat) : toBeat;
    if (rangeEnd <= rangeStart) {
      return [];
    }
    // Interval intersection, so a long hold that started before the window is
    // still drawn (D3), in O(log n + visible) instead of a scan of the song.
    const notes=doc.notesIn(rangeStart, rangeEnd, elements.handModeSelect.value);
    return player.studio?.workshop.blind()?[]:player.studio?.memory.filter(notes)??notes;
  }

  return {
    visibleNotes, updateUi, resetBarSelection, setPitchWindow,
    updateTimelineUi, selectedChunk, targetNotes, songEndBeat,
    resetActiveAttempt, barIndexFromTimelineX, selectBarRange, visibleRollNotes,
    songBarCount, barIndexAtBeat, beatAtBarIndex, updateZoomUi,
    zoomPitch, fitPitchWindowToSong,
  };
}
