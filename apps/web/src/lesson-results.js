import {judgeControl} from "./studio/performance-goal.js";
import {evaluateTake} from "./studio/performance.js";
import {enqueueAttempt} from "./studio/diary.js";
import {learner} from "./studio/learner.js";
import {adaptivePulse,pulseSettings} from "./studio/pulse.js";
import { timingEvidence } from "./studio/teacher.js";
import { reviewAttempt } from "./studio/phrase-data.js";
import { technique } from "./studio/mentor.js";
import { loopStatus, shouldContinueLoop } from "./loop-practice.js";
import { attemptResultModel, weakSpotsFromMisses, snapTempo, silentAttemptModel, isLearned } from "./ux-format.js";
import { renderHistory, renderResultCard } from "./app-ui.js";
import { analyseAttempt, coachTempo } from "./studio/coach.js";
import { progressRange } from "./attempt-window.js";
import { sessionRecommendation } from "./progress-store.js";
import { recordSession, loadHistory } from "./practice-history.js";

export function createLessonResults({
  doc, state, elements, practice, motion, targetNotes, barIndexAtBeat, selectedChunk,
  updatePracticeOverlay, setTempoPercent, startPlayback, chunkDisplayName, updateSaveWarning,
  updateStats, announce, progressIdentity, updateUi, updateRecentProgress, drafts, syncLibrary, onFinish, onResult, onDismiss, onScore, gradeLesson, dayRecord, retryRecital, inputs,
}) {
  const pulse=adaptivePulse();
  elements.metronomeToggle.addEventListener("change",pulse.reset);

  /**
   * The speed an attempt counts for: the slowest one played.  The slider can
   * move until the last bar, so its final position proves nothing.
   */
  function playedTempo() {
    const slowest = state.attempt.minimumTempo;
    return Number.isFinite(slowest) ? slowest : Number(elements.tempoSlider.value);
  }

  /** An exercise of the course, or any step with a verdict of its own. */
  function inLesson() {
    if (typeof doc.song?.exerciseKind === "string" && doc.song.exerciseKind.startsWith("course-")) return true;
    const { startBeat, endBeat } = selectedChunk();
    const task = gradeLesson(barIndexAtBeat(startBeat), barIndexAtBeat(Math.max(startBeat, endBeat - 1e-6)),
      elements.modeSelect.value, elements.handModeSelect.value);
    return ["fixedEdition", "goalTempo", "passage", "recital", "week", "lesson", "duet", "memory"].some((key) => task[key]);
  }

  /**
   * A graded attempt in which not one key reached the app: most often the
   * piano is simply not connected, and "0 %" would blame the player.  A few
   * notes let pass are just missed.
   */
  function nothingHeard() {
    const { hits, misses, extras } = practice.stats;
    return elements.modeSelect.value === "practice" && hits + extras === 0 && misses >= 4 && !inLesson();
  }

  function silentAttempt() {
    const model = silentAttemptModel(inputs());
    elements.practiceSummary.textContent = model.title;
    announce(`${model.title}. ${model.help}`);
    return {
      silent: true, stars: 0, title: model.title, accuracyText: "", countsText: model.help, tempoChange: null,
      weakText: null, nextAction: "repeat", weakSpots: [], review: null, partial: true, segment: false,
      summary: { accuracy: 0, hits: 0, misses: 0, extras: 0 }, chunkId: selectedChunk().id, start: state.attempt.start,
    };
  }

  /** The whole piece, both hands, clean and at the written tempo. */
  function pieceLearned() {
    const { handMode, evaluationMode } = progressIdentity();
    return handMode === "both" && evaluationMode === "practice" &&
      isLearned(practice.progress, doc.arrangement?.practiceChunks ?? []);
  }

  /**
   * Played through as part of something longer, a fragment counts all the
   * same: a good run of the whole piece must not leave its fragments untouched.
   */
  function creditFragments(tempoPercent) {
    const own = selectedChunk().id;
    const passed = practice.passedChunks(targetNotes(), (doc.arrangement?.practiceChunks ?? []).filter((chunk) => chunk.id !== own));
    for (const { chunkId, expected, noteIds, hits, misses, extras } of passed) {
      practice.recordResult({
        chunkId,
        summary: { accuracy: Math.round((hits / expected) * 100), hits, misses, extras },
        tempoPercent,
        identity: progressIdentity(),
        within: noteIds,
      });
    }
  }

  function finishPractice() {
    onFinish();
    state.attempt.pause();
    // The next ▶ repeats this pass. A pause or a new tempo on the way has moved
    // the start to the place where it happened.
    state.beatAtStart = state.attempt.start;
    if (elements.modeSelect.value === "demo") {
      pulse.reset();
      updateStats();
      const msg = shouldContinueLoop(state.currentRepeat, state.repeatCount)
        ? `${loopStatus(state.currentRepeat, state.repeatCount)} · Просмотр завершён.`
        : "Просмотр завершён. Переключитесь в Практику, когда будете готовы сыграть.";
      elements.practiceSummary.textContent = msg;
      announce("Просмотр завершён.");
      return shouldContinueLoop(state.currentRepeat, state.repeatCount);
    }
    // Short notes at the end can finish before the miss window expires.
    // Close the evaluation before computing its totals and per-note detail.
    practice.missesAt(targetNotes(),Number.POSITIVE_INFINITY);
    if (nothingHeard()) {
      pulse.reset();
      updateStats();
      showAttemptResult(silentAttempt());
      return false;
    }
    const expected = targetNotes().length;
    const setting = Number(elements.tempoSlider.value);
    const tempo = playedTempo();
    const scored = practice.summarize(expected, tempo);
    const summary = state.attempt.shortened ? scored : assess(scored, tempo, setting);
    updateStats();
    const modeLabel = elements.modeSelect.value === "wait" ? "Разбор" : loopStatus(state.currentRepeat, state.repeatCount);
    elements.practiceSummary.textContent = `${modeLabel} · ${summary.accuracy}% · ${summary.message}`;
    // Announce practice result (only final, not every repeat iteration)
    if (state.attempt.shortened) {
      pulse.reset();
      if (expected > 0) recordHistory(summary, tempo, { partial: true });
      if (shouldContinueLoop(state.currentRepeat, state.repeatCount)) return true;
      const result = buildAttemptResult(summary, { partial: true, tempoPercent: tempo });
      result.title = expected ? "Участок пройден" : "Здесь нет нот";
      result.countsText = "Верно " + summary.hits + " из " + expected + " · Лишние " + summary.extras;
      result.segment = true;
      result.start = state.attempt.start;
      elements.practiceSummary.textContent = result.countsText;
      showAttemptResult(result);
      return false;
    }
    const again = shouldContinueLoop(state.currentRepeat, state.repeatCount);
    const result = again ? null : buildAttemptResult(summary, { partial: false, tempoPercent: tempo, setting });
    const learnedBefore = pieceLearned();
    if(!summary.insight?.passage?.short && summary.insight?.recital?.complete!==false) {
      practice.recordResult({
        chunkId: progressRange(selectedChunk()),
        summary,
        tempoPercent: tempo,
        identity: progressIdentity(),
      });
      creditFragments(tempo);
    }
    if (result) result.learned = !learnedBefore && pieceLearned();
    updateSaveWarning();
    recordHistory(summary, tempo,{partial:summary.insight?.recital?.complete===false});
    onScore(summary,tempo,result?.review);
    setTempoPercent(summary.nextTempoPercent);
    updateUi();
    updateRecentProgress();
    drafts.snapshot();
    syncLibrary();
    if (result) {
      announce(`Попытка завершена. Точность ${summary.accuracy} %. ${summary.message}`);
      showAttemptResult(result);
    }
    return again;
  }

  /** `tempo` is what was played, `setting` where the slider stands now. */
  function assess(summary, tempo, setting) {
    const insight = analyseAttempt(targetNotes(), practice.evaluation, barIndexAtBeat, elements.modeSelect.value, practice.extraBeats);
    const chunk = selectedChunk();
    const timing=insight.mode==="practice" ? timingEvidence(targetNotes(),practice.evaluation.timingErrorsByNote,
      barIndexAtBeat,b=>state.attempt.secondsAt(doc.timeMap,b)) : undefined;
    let guide = coachTempo(summary, insight, practice.progress.chunks[progressRange(chunk)]?.history, tempo);
    if (tempo !== setting && guide.next >= tempo && summary.accuracy >= 80) {
      // Sped up on the way and played well: keep the speed chosen by hand.
      guide = {next:setting,tip:insight.mode==="wait" ? guide.tip
        : `Темп менялся, засчитан самый медленный · ${tempo} %. Повторите в одном темпе.`};
    }
    const first = barIndexAtBeat(chunk.startBeat);
    const last = barIndexAtBeat(Math.max(chunk.startBeat,chunk.endBeat-1e-6));
    const hand=elements.handModeSelect.value;
    const lesson=gradeLesson(first,last,insight.mode,hand);
    const options=pulseSettings();
    if(options.enabled && elements.metronomeToggle.checked && insight.mode==="practice" &&
      !lesson.fixedEdition && !lesson.dailyControl && !lesson.paced && !lesson.recital && !lesson.week && !lesson.lesson && !lesson.passage && !lesson.memory && !lesson.duet &&
      !(typeof doc.song?.exerciseKind==="string" && doc.song.exerciseKind.startsWith("course-"))) {
      const signature=JSON.stringify([doc.documentId,doc.version,chunk.startBeat,chunk.endBeat,hand,setting,options.limit]);
      guide=pulse.decide({summary,insight,tempo:setting,signature,limit:options.limit,minimum:tempo});
    } else pulse.reset();
    if((typeof doc.song?.exerciseKind==="string" && doc.song.exerciseKind.startsWith("course-"))) guide={next:setting,tip:"Темп курса сохранён."};
    if(lesson.recital) {
      if(insight.flow==null)insight.rhythm=null;
      const info={...insight,hand,...lesson};
      const missing=targetNotes().filter(n=>practice.evaluation.missedNoteIds.has(n.id))
        .reduce((beat,n)=>Math.min(beat,n.startBeat),Infinity);
      lesson.recital=evaluateTake(summary,info,tempo,chunk.id==="__full__" && state.attempt.start<=chunk.startBeat+.001);
      const target=lesson.recital.goalSpec;
      delete lesson.recital.goalSpec;
      if(target){
        const review=reviewAttempt(doc,state,practice,insight.mode,hand,tempo);
        lesson.recital=judgeControl(lesson.recital,review,target);
      }
      if(Number.isFinite(missing) && summary.hits && !lesson.recital.qualified && lesson.recital.missedBar==null)
        lesson.recital.missedBar=barIndexAtBeat(missing);
    }
    return {...summary,insight:{...insight,timing,technique:technique(targetNotes(),practice.evaluation,insight.mode),first,last,hand,...lesson},
      nextTempoPercent:lesson.fixedEdition||lesson.recital||lesson.passage||lesson.dailyControl||lesson.paced||lesson.week?setting:guide.next,message:lesson.recital?.reason??(lesson.passage?"Темп сохранён.":guide.tip)};
  }

  function buildAttemptResult(summary, { partial, tempoPercent, setting = tempoPercent }) {
    const missedIds = practice.evaluation.missedNoteIds;
    const missedNotes = targetNotes().filter((note) => missedIds.has(note.id));
    const weakSpots = weakSpotsFromMisses(missedNotes, barIndexAtBeat);
    const model = attemptResultModel({ summary, tempoPercent: setting, partial, weakSpots });
    const review=reviewAttempt(doc,state,practice,elements.modeSelect.value,elements.handModeSelect.value,tempoPercent,partial);
    return { ...model, review, weakSpots, summary, chunkId: selectedChunk().id, segment: false, start: null, learned: false };
  }

  /** What was played before Stop, as an unfinished attempt. */
  function partialAttemptSummary(recital=false) {
    pulse.reset();
    if (elements.modeSelect.value === "demo") {
      pulse.reset();
      return null;
    }
    const { hits, misses, extras } = practice.stats;
    if (hits + misses + extras === 0) {
      return null;
    }
    if (!recital && nothingHeard()) {
      return silentAttempt();
    }
    const tempo = playedTempo();
    const summary = practice.summarize(hits + misses, tempo);
    recordHistory(summary, tempo, { partial: true,recital });
    if(recital) syncLibrary();
    return buildAttemptResult(summary, { partial: true, tempoPercent: tempo });
  }

  function showAttemptResult(result) {
    state.lastResult = result;
    const chunks = doc.arrangement?.practiceChunks ?? [];
    const index = chunks.findIndex((chunk) => chunk.id === result.chunkId);
    // Fragment by fragment, and from the last one to the piece they make.
    const last = index === chunks.length - 1;
    const hasNext = index >= 0 && chunks.length > 1;
    elements.resultNextButton.textContent = last ? "Сыграть целиком" : "Следующий фрагмент";
    if (result.learned) result.title = "Пьеса выучена!";
    const tip = result.learned ? "Целиком, чисто и в темпе оригинала." : result.segment ? "Оценён только сыгранный участок. Темп сохранён." : result.partial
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
    const accuracyLabel = elements.resultAccuracy.parentElement?.querySelector("small");
    if (accuracyLabel) accuracyLabel.textContent = result.accuracyText.includes(" из ") ? "нот найдено" : "точность";
    onResult(result.summary);
    const reviewButton=document.getElementById("resultReview");
    const take=result.summary.insight?.recital;
    const silent=!!take?.silent || !!result.silent;
    elements.resultAccuracy.parentElement.hidden=silent;
    elements.resultRetryButton.textContent=take?"Повторить":"Ещё раз";
    elements.resultSlowerButton.hidden=!!take || !!result.silent;
    elements.resultInputButton.hidden=!result.silent;
    if(result.silent) {
      elements.resultStars.hidden=true;
      elements.resultNextButton.hidden=true;
    }
    if(take) {
      elements.resultNextButton.hidden=true;
      elements.resultSlowerButton.classList.remove("primaryButton");
      elements.resultRetryButton.classList.add("primaryButton");
    }
    const guided=elements.resultCard.querySelector(".phraseCourse:not([hidden]) .pianoButtons button, .dayOutcome:not([hidden]) .dayNext,.pathRecap .fixMiss:not([hidden])");
    if(take && guided)elements.resultRetryButton.classList.remove("primaryButton");
    reviewButton.hidden=silent || !result.review;
    const expressive=document.getElementById("resultExpression");
    if(expressive) expressive.hidden=silent || !result.review?.expression;
    const metrics = document.getElementById("resultMetrics");
    const data = result.summary.insight;
    metrics.hidden = !!take || !data || (data.mode!=="wait" && data.rhythm==null && data.flow==null);
    if (data) {
      const value = v=>v == null ? "—" : v + "%";
      metrics.textContent = data.mode === "wait" ? "Разбор без оценки ритма" :
        "Ритм " + value(data.rhythm) + "  ·  Плавность " + value(data.flow);
    }
    const details = elements.resultCard.querySelector("details");
    details.hidden=silent;
    details.open = !silent && Boolean(result.weakText && innerHeight > 850 && innerWidth > 440);
    elements.resultCard.scrollTop = 0;
    const primary=elements.resultCard.querySelector(".dayOutcome:not([hidden]) button") ??
      elements.resultCard.querySelector(".lessonContinue:not([hidden]), .recallRecap:not([hidden]) .recallNext");
    (guided??primary??elements.resultRetryButton).focus({preventScroll:true});
    updatePracticeOverlay();
  }

  function hideResultCard() {
    const returnFocus = !elements.resultCard.hidden && elements.resultCard.contains(document.activeElement);
    elements.resultCard.hidden = true;
    onDismiss();
    if (returnFocus) (motion.enabled ? document.getElementById("play") : elements.play).focus({preventScroll:true});
  }

  function retryFromResult({ slower = false } = {}) {
    const daily = elements.resultCard.querySelector(".dayOutcome:not([hidden]) .dayNext");
    if (!elements.resultCard.hidden && daily) { daily.click(); return; }
    if(!slower && state.lastResult?.summary?.insight?.recital && retryRecital?.())return;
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
    hideResultCard();
    if (index < 0) {
      return;
    }
    elements.chunkSelect.value = chunks[index + 1]?.id ?? "__full__";
    elements.chunkSelect.dispatchEvent(new Event("change"));
    startPlayback();
  }

  // --- practice diary and recent songs -----------------------------------------

  function recordHistory(summary, tempo, { partial = false,recital=false } = {}) {
    if (!doc.song) {
      return;
    }
    const chunk = selectedChunk();
    const seconds = state.attempt.seconds;
    const rows=recordSession(localStorage, {
      attemptId:summary.insight?.recital?.id,
      dayGoal:learner().minutes,...dayRecord?.(summary,seconds,partial),
      title: doc.song.title,
      documentId: doc.documentId,
      localRecent:state.currentRecentId,
      ...(summary.insight ? {insight:summary.insight} : {}),
      accuracy: summary.accuracy,
      tempo,
      fragment: summary.insight?.recital?.label ? summary.insight.recital.label+" · Темп "+tempo+" %" : recital ? "Репетиция · незавершённое исполнение" : partial ? "Участок с такта " + (barIndexAtBeat(state.attempt.start) + 1) : chunk.id === "__full__" ? "Вся песня" : chunk.id === "__bars__" ? chunk.name : chunkDisplayName(chunk),
      seconds,
      ...(partial ? { partial: true } : {}),
    });
    const entry=rows.at(-1);
    if(entry)enqueueAttempt(entry);
    renderHistoryUi();
  }

  function renderHistoryUi() {
    updateSaveWarning();
    renderHistory({ summary: elements.historySummary, chart: elements.historyChart }, loadHistory(localStorage));
  }

  return {
    finishPractice, partialAttemptSummary, showAttemptResult, hideResultCard,
    retryFromResult, playNextFragment, renderHistoryUi,
  };
}
