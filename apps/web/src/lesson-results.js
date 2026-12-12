import { attemptResultModel, weakSpotsFromMisses, snapTempo } from "./ux-format.js";
import { renderHistory, renderResultCard } from "./app-ui.js";
import { sessionRecommendation } from "./progress-store.js";
import { recordSession, loadHistory } from "./practice-history.js";

export function createLessonResults({
  doc, state, elements, practice, motion, targetNotes, barIndexAtBeat, selectedChunk,
  currentBeat, updatePracticeOverlay, setTempoPercent, startPlayback, chunkDisplayName, updateSaveWarning,
}) {
  function buildAttemptResult(summary, { partial, tempoPercent }) {
    const missedIds = practice.evaluation.missedNoteIds;
    const missedNotes = targetNotes().filter((note) => missedIds.has(note.id));
    const weakSpots = weakSpotsFromMisses(missedNotes, barIndexAtBeat);
    const model = attemptResultModel({ summary, tempoPercent, partial, weakSpots });
    return { ...model, weakSpots, summary, chunkId: selectedChunk().id, segment: false, start: null };
  }

  /** What was played before Stop, as an unfinished attempt. */
  function partialAttemptSummary() {
    if (elements.modeSelect.value === "demo") {
      return null;
    }
    const { hits, misses, extras } = practice.stats;
    if (hits + misses + extras === 0) {
      return null;
    }
    const beat = currentBeat();
    const expected = targetNotes().filter((note) => note.startBeat < beat).length;
    const tempo = Number(elements.tempoSlider.value);
    const summary = practice.summarize(Math.max(expected, hits + misses), tempo);
    recordHistory(summary, tempo, { partial: true });
    return buildAttemptResult(summary, { partial: true, tempoPercent: tempo });
  }

  function showAttemptResult(result) {
    state.lastResult = result;
    const chunks = doc.arrangement?.practiceChunks ?? [];
    const index = chunks.findIndex((chunk) => chunk.id === result.chunkId);
    const hasNext = index >= 0 && index < chunks.length - 1;
    const tip = result.segment ? "Оценён только сыгранный участок. Темп сохранён." : result.partial
      ? "Попытка не закончена, поэтому в прогресс не записана."
      : result.summary.message ?? sessionRecommendation(result.summary, "").text;
    renderResultCard(
      {
        resultCard: elements.resultCard,
        resultStars: elements.resultStars,
        resultTitle: elements.resultTitle,
        resultAccuracy: elements.resultAccuracy,
        resultCounts: elements.resultCounts,
        resultTempo: elements.resultTempo,
        resultTempoText: elements.resultTempoText,
        resultWeak: elements.resultWeak,
        resultWeakText: elements.resultWeakText,
        resultTip: elements.resultTip,
        resultNextButton: elements.resultNextButton,
        resultSlowerButton: elements.resultSlowerButton,
        resultRetryButton: elements.resultRetryButton,
      },
      result,
      { tip, hasNext },
    );
    const details = elements.resultCard.querySelector("details");
    details.open = Boolean(result.weakText && innerHeight > 650 && innerWidth > 370);
    elements.resultCard.scrollTop = 0;
    elements.resultRetryButton.focus({preventScroll:true});
    updatePracticeOverlay();
  }

  function hideResultCard() {
    const returnFocus = !elements.resultCard.hidden && elements.resultCard.contains(document.activeElement);
    elements.resultCard.hidden = true;
    if (returnFocus) (motion.enabled ? document.getElementById("play") : elements.play).focus({preventScroll:true});
  }

  function retryFromResult({ slower = false } = {}) {
    state.beatAtStart = state.lastResult?.start ?? selectedChunk().startBeat;
    hideResultCard();
    if (slower) {
      setTempoPercent(snapTempo(state.tempoPercent - 10));
    }
    startPlayback();
  }

  function playNextFragment() {
    const chunks = doc.arrangement?.practiceChunks ?? [];
    const index = chunks.findIndex((chunk) => chunk.id === state.lastResult?.chunkId);
    const next = chunks[index + 1];
    hideResultCard();
    if (!next) {
      return;
    }
    elements.chunkSelect.value = next.id;
    elements.chunkSelect.dispatchEvent(new Event("change"));
    startPlayback();
  }

  // --- practice diary and recent songs -----------------------------------------

  function recordHistory(summary, tempo, { partial = false } = {}) {
    if (!doc.song) {
      return;
    }
    const chunk = selectedChunk();
    const seconds = state.attempt.seconds;
    recordSession(localStorage, {
      title: doc.song.title,
      accuracy: summary.accuracy,
      tempo,
      fragment: partial ? "Участок с такта " + (barIndexAtBeat(state.attempt.start) + 1) : chunk.id === "__full__" ? "Вся песня" : chunk.id === "__bars__" ? chunk.name : chunkDisplayName(chunk),
      seconds,
      ...(partial ? { partial: true } : {}),
    });
    renderHistoryUi();
  }

  function renderHistoryUi() {
    updateSaveWarning();
    renderHistory({ summary: elements.historySummary, chart: elements.historyChart }, loadHistory(localStorage));
  }

  return {
    buildAttemptResult, partialAttemptSummary, showAttemptResult, hideResultCard,
    retryFromResult, playNextFragment, recordHistory, renderHistoryUi,
  };
}
