import { attachSource } from "./studio/source.js";
import {
  AUDIO_IMPORT_STAGES,
  audioImportStageLabel,
  cancelImportDurably,
  clipRange,
  friendlyImportError,
  forgetImportHandle,
  getAudioImportResult,
  getAudioImportStatus,
  holdImportLock,
  persistImportHandle,
  prepareAudioImport,
  readImportHandle,
  startAudioImport,
  watchAudioImportJob,
  validateAudioImportInput,
} from "./audio-import.js";

import { formatApproxDuration, formatClock } from "./ux-format.js";

export const START_ATTEMPTS = 3;
export const HANDLE_REFRESH_MS = 5000;
export const IDLE_BUTTON_TEXT = "Сделать ноты";

/**
 * How long an import usually takes, from the Mac mini measurements in
 * docs/MAC_MINI.md: about a third of the recording's length for the main
 * model, a bit less for the alternative one, plus roughly as long again when
 * the piano is first separated from a band.
 */
export function importEtaText({ runDemucs = false, backend = "piano_transcription", clip = null } = {}) {
  const known = clip && clip.start !== undefined && Number.isFinite(clip.end) ? clip.end - (clip.start || 0) : null;
  if (known) {
    const rate = backend === "compare" ? 0.57 : backend === "transkun" ? 0.25 : 0.32;
    const seconds = 15 + known * rate + (runDemucs ? known * 0.6 + 30 : 0);
    return `Обычно занимает ${formatApproxDuration(seconds)}.`;
  }
  return runDemucs
    ? "Обычно 3–6 минут на 4-минутную песню."
    : "Обычно 1–3 минуты на 4-минутную запись.";
}

/** A stage label in plain Russian; the server's English message only as a fallback. */
function stageText(status) {
  if (status.stage && AUDIO_IMPORT_STAGES[status.stage]) {
    return AUDIO_IMPORT_STAGES[status.stage];
  }
  if (status.message && /[а-яё]/i.test(status.message)) {
    return status.message;
  }
  return audioImportStageLabel(status.stage ?? status.status ?? "queued");
}

/**
 * Creates the audio import dialog controller.
 *
 * All external dependencies (state, elements, callbacks, and optionally the
 * API functions) are injected so the module stays testable and doesn't import
 * main.js.
 *
 * Creation follows the server's prepare → explicit start contract:
 *
 * 1. *prepare* stages the source and returns an expiring, non-executing
 *    reservation.  The request is owned by this import's AbortController and
 *    has a finite deadline; closing or replacing the import aborts it at
 *    once, freeing the browser connection.  If the server had already
 *    accepted it, the reservation simply expires — nothing runs.
 * 2. The returned recovery handle (job id + capability) is persisted
 *    *before* start.  If the browser refuses to store it, the job is not
 *    started and the reservation is cancelled.
 * 3. *start* (also owned and bounded) is idempotent: an uncertain outcome is
 *    resolved with an authorized status read and a retry of the same job.
 *
 * Every way an import ends without its result being used — Cancel, close,
 * Escape/backdrop/native close, a new import or a newer document — aborts
 * the in-flight transport and, once a job id is known, records a durable,
 * bounded cancellation via the persisted handle (retried on next page load
 * if the server is unreachable).  Every async continuation re-checks its
 * generation, job id and dialog state after each await, so late responses
 * never touch a newer import or document.
 *
 * The explicit Cancel button keeps the dialog open and reports only what is
 * known: before any start was sent, "request aborted, the job never ran";
 * once a start was sent (even if its reply is lost), "cancellation
 * requested" until authoritative status shows whether processing had begun
 * and has stopped.
 */
export function createAudioImportUI(deps) {
  const { state, elements, loadAudioImportResult } = deps;
  // Optional hooks for the background mode: the header pill and the toast
  // that offers a finished result.  Tests and older callers may omit them.
  const onBackground = deps.onBackground ?? (() => {});
  const notify = deps.notify ?? null;
  const api = {
    cancelImportDurably,
    forgetImportHandle,
    getAudioImportResult,
    getAudioImportStatus,
    holdImportLock,
    persistImportHandle,
    prepareAudioImport,
    readImportHandle,
    startAudioImport,
    watchAudioImportJob,
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (id) => clearInterval(id),
    ...(deps.api ?? {}),
  };
  let generation = 0;
  // The import owned by the current generation.
  let active = null;
  let resultRequest = null;
  let _unwatchJob = null;
  // The dialog was closed with "Свернуть": the import keeps running and its
  // result is offered, never applied on its own.
  let minimized = false;
  let lastStatus = null;
  let elapsedTimer = null;

  function dialogOpen() {
    return elements.audioImportDialog.open !== false || minimized;
  }

  function running() {
    return Boolean(active && !active.abandoned && !active.terminal);
  }

  function setRunningUi(isRunning) {
    if (elements.audioImportMinimize) {
      elements.audioImportMinimize.hidden = !isRunning;
    }
    if (elements.audioImportCancel) {
      elements.audioImportCancel.textContent = isRunning ? "Остановить" : "Отмена";
    }
    if (!isRunning) {
      stopElapsed();
    }
  }

  function startElapsed(owner, eta) {
    stopElapsed();
    owner.startedAt = Date.now();
    const tick = () => {
      const seconds = Math.round((Date.now() - owner.startedAt) / 1000);
      if (elements.audioImportElapsed) {
        elements.audioImportElapsed.textContent = `Прошло ${formatClock(seconds)}. ${eta}`;
      }
      if (minimized) {
        onBackground({ ...(lastStatus ?? {}), elapsedSeconds: seconds });
      }
    };
    tick();
    // A display clock only — kept apart from api.setInterval, which owns the
    // recovery-handle refresh and is what the lifecycle tests count.
    elapsedTimer = setInterval(tick, 1000);
    /** @type {any} */ (elapsedTimer).unref?.();
  }

  function stopElapsed() {
    if (elapsedTimer !== null) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
  }

  /** Close the dialog and keep the import running; the header shows a pill. */
  function minimizeAudioImport() {
    if (!running()) {
      closeAudioImportDialog();
      return;
    }
    minimized = true;
    if (elements.audioImportDialog.open) {
      elements.audioImportDialog.close();
    }
    onBackground(lastStatus ?? { stage: "queued", progress: 0 });
  }

  /** Leave the background mode, if in it. */
  function restoreFromBackground() {
    if (!minimized) {
      return false;
    }
    minimized = false;
    onBackground(null);
    return true;
  }

  /** Something went wrong while nobody was looking at the dialog. */
  function reportInBackground(message) {
    if (!minimized) {
      return false;
    }
    restoreFromBackground();
    notify?.({ type: "error", message });
    return true;
  }

  function isCurrent(token, jobId) {
    return (
      token === generation &&
      active?.token === token &&
      !active.abandoned &&
      (jobId === undefined || (active.jobId === jobId && state.audioImportJobId === jobId)) &&
      dialogOpen()
    );
  }

  function stopHandleRefresh(owner) {
    if (owner?.refreshTimer != null) {
      api.clearInterval(owner.refreshTimer);
      owner.refreshTimer = null;
    }
  }

  /** This page no longer owns the import (recovery may act on its handle). */
  function releaseOwnership(owner) {
    stopHandleRefresh(owner);
    if (owner?.releaseLock) {
      owner.releaseLock();
      owner.releaseLock = null;
    }
  }

  /** Keep the handle marked alive so a reload in another tab leaves it alone. */
  function startHandleRefresh(owner) {
    stopHandleRefresh(owner);
    owner.refreshTimer = api.setInterval(() => {
      const handle = api.readImportHandle(owner.jobId);
      if (handle && handle.state !== "cancel_pending") {
        try {
          api.persistImportHandle(handle);
        } catch {
          // best effort; a stale handle is only cancelled by a later load
        }
      }
    }, HANDLE_REFRESH_MS);
  }

  /**
   * End the current import without using its result; idempotent.
   * Aborts transport immediately; cancels the server job if one is known.
   */
  function abandon() {
    generation += 1;
    stopAudioImportPolling();
    if (resultRequest) {
      resultRequest.abort();
      resultRequest = null;
    }
    const previous = active;
    active = null;
    setRunningUi(false);
    restoreFromBackground();
    if (!previous || previous.abandoned) {
      return;
    }
    previous.abandoned = true;
    previous.controller.abort();
    stopHandleRefresh(previous);
    if (previous.jobId && !previous.terminal) {
      requestServerCancel(previous).finally(() => releaseOwnership(previous));
    } else {
      releaseOwnership(previous);
    }
    // No job id yet: the prepare request was aborted; if the server had
    // accepted it, the non-executing reservation expires on its own.
  }

  function requestServerCancel(owner) {
    return Promise.resolve()
      .then(() => api.cancelImportDurably(owner.jobId, { capability: owner.capability }))
      .catch(() => false);
  }

  function openAudioImportDialog() {
    if (running()) {
      // Coming back to an import that runs in the background.
      restoreFromBackground();
      if (!elements.audioImportDialog.open) {
        elements.audioImportDialog.showModal();
      }
      return;
    }
    restoreFromBackground();
    resetAudioImportModal();
    elements.audioImportDialog.showModal();
    elements.youtubeUrlInput.focus();
  }

  function closeAudioImportDialog() {
    abandon();
    if (elements.audioImportDialog.open) {
      elements.audioImportDialog.close();
    }
  }

  /** Native dialog close (Escape, backdrop, form method=dialog, script). */
  function handleDialogClosed() {
    if (active && !minimized) {
      abandon();
    }
  }

  /**
   * A newer document (project, MIDI, arrangement) took over the workspace.
   * A background import survives it: its result is only ever offered, so it
   * cannot replace the document the user switched to.
   */
  function invalidateForNewDocument() {
    if (active && !minimized) {
      abandon();
    }
  }

  /**
   * Explicit Cancel.  Before any start request was sent: abort the request
   * and cancel any reservation — the job provably never ran.  Once a start
   * was sent (accepted or not, its reply possibly lost): stop waiting for
   * the reply, request cooperative cancellation and keep watching the job;
   * authoritative status decides what to report.  With nothing running:
   * close the dialog.
   */
  async function cancelAudioImport() {
    const owner = active;
    if (!owner || owner.terminal) {
      closeAudioImportDialog();
      return;
    }
    if (!owner.startSent) {
      abandon();
      showAudioImportError("Запрос прерван. Задание не запускалось.");
      enableRetry();
      return;
    }
    if (owner.cancelRequested) {
      return;
    }
    owner.cancelRequested = true;
    if (!owner.started) {
      owner.controller.abort(); // the start's outcome is resolved by status below
    }
    elements.audioImportError.hidden = true;
    elements.audioImportProgress.hidden = false;
    elements.audioImportStatus.textContent = "Отмена запрошена — ожидаем подтверждения сервера…";
    elements.audioImportGenerate.disabled = true;
    await requestServerCancel(owner);
    if (isCurrent(owner.token, owner.jobId) && !owner.watching) {
      watchJob(owner.jobId, owner.token);
    }
  }

  function resetAudioImportModal() {
    abandon();
    state.audioImportJobId = null;
    state.audioImportFile = null;
    state.audioImportSource = "youtube";
    elements.youtubeUrlInput.value = "";
    elements.audioUploadInput.value = "";
    elements.audioDropzoneText.textContent = "Перетащите аудио сюда или выберите файл";
    elements.audioImportProgress.hidden = true;
    elements.audioImportError.hidden = true;
    elements.audioImportSuccess.hidden = true;
    elements.audioImportProgressBar.style.width = "0%";
    elements.audioImportStatus.textContent = "В очереди";
    if (elements.audioImportElapsed) {
      elements.audioImportElapsed.textContent = "";
    }
    elements.audioImportGenerate.disabled = true;
    elements.audioImportGenerate.textContent = IDLE_BUTTON_TEXT;
    setRunningUi(false);
    setAudioImportSource("youtube");
  }

  function setAudioImportSource(source) {
    state.audioImportSource = source;
    const isYoutube = source === "youtube";
    elements.audioImportYoutubeTab.classList.toggle("active", isYoutube);
    elements.audioImportFileTab.classList.toggle("active", !isYoutube);
    elements.audioImportYoutubeTab.ariaSelected = String(isYoutube);
    elements.audioImportFileTab.ariaSelected = String(!isYoutube);
    elements.youtubeImportPanel.hidden = !isYoutube;
    elements.audioDropzone.hidden = isYoutube;
    if (isYoutube) {
      state.audioImportFile = null;
      elements.audioUploadInput.value = "";
      elements.audioDropzoneText.textContent = "Перетащите аудио сюда или выберите файл";
    } else {
      elements.youtubeUrlInput.value = "";
    }
    updateAudioImportForm();
  }

  function handleAudioImportFile(event) {
    const file = event.target.files?.[0] ?? null;
    setAudioImportFile(file);
  }

  function handleAudioDropOver(event) {
    event.preventDefault();
  }

  function handleAudioDrop(event) {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0] ?? null;
    if (file) {
      setAudioImportSource("file");
      setAudioImportFile(file);
    }
  }

  function setAudioImportFile(file) {
    state.audioImportFile = file;
    elements.audioDropzoneText.textContent = file ? file.name : "Перетащите аудио сюда или выберите файл";
    updateAudioImportForm();
  }

  function updateAudioImportForm() {
    const url = state.audioImportSource === "youtube" ? elements.youtubeUrlInput.value.trim() : "";
    const file = state.audioImportSource === "file" ? state.audioImportFile : null;
    const error = validateAudioImportInput({ url, file });
    elements.audioImportGenerate.disabled = Boolean(error);
    elements.audioImportError.hidden = true;
  }

  function failOwner(owner, message) {
    owner.terminal = true;
    releaseOwnership(owner);
    setRunningUi(false);
    showAudioImportError(message);
    enableRetry();
  }

  /** What is on the recording and which model to use, from the radio cards. */
  function importOptions() {
    const runDemucs = elements.audioKindBand
      ? Boolean(elements.audioKindBand.checked)
      : (elements.audioImportDemucsToggle?.checked ?? false);
    const backend = elements.audioModelCompare?.checked ? "compare" : elements.audioModelAlt
      ? (elements.audioModelAlt.checked ? "transkun" : "piano_transcription")
      : (elements.audioImportModel?.value ?? "piano_transcription");
    const clip = elements.audioClipStart || elements.audioClipEnd
      ? clipRange(elements.audioClipStart?.value, elements.audioClipEnd?.value)
      : { start: null, end: null };
    return { runDemucs, backend, clip };
  }

  async function generateAudioImport() {
    const url = state.audioImportSource === "youtube" ? elements.youtubeUrlInput.value.trim() : "";
    const file = state.audioImportSource === "file" ? state.audioImportFile : null;
    const { runDemucs, backend, clip } = importOptions();
    const error = validateAudioImportInput({ url, file }) ?? clip.error ?? null;
    if (error) {
      showAudioImportError(error);
      return;
    }

    abandon(); // a previous import (if any) is superseded
    const token = generation;
    const owner = {
      sourceFile:file, sourceStart:clip.start ?? 0, sourceEnd:clip.end ?? null,
      token,
      controller: new AbortController(),
      jobId: null,
      capability: null,
      startSent: false,
      started: false,
      watching: false,
      terminal: false,
      abandoned: false,
      cancelRequested: false,
      refreshTimer: null,
      releaseLock: null,
    };
    active = owner;
    state.audioImportJobId = null;
    elements.audioImportGenerate.disabled = true;
    elements.audioImportGenerate.textContent = "Распознаём…";
    setAudioImportProgress({ stage: "receiving", progress: 0 });
    setRunningUi(true);
    startElapsed(owner, importEtaText({ runDemucs, backend, clip }));
    elements.audioImportProgress.hidden = false;
    elements.audioImportSuccess.hidden = true;
    elements.audioImportError.hidden = true;

    // 1. Prepare (owned, bounded; nothing runs on the server yet).
    let prepared;
    try {
      prepared = await api.prepareAudioImport(
        { url, file, runDemucs, backend, clipStart: clip.start ?? null, clipEnd: clip.end ?? null },
        { signal: owner.controller.signal },
      );
    } catch (err) {
      if (isCurrent(token)) {
        failOwner(owner, friendlyImportError(err.message || "Не удалось подготовить импорт."));
      }
      return;
    }
    owner.jobId = prepared.jobId;
    owner.capability = prepared.capability ?? null;
    if (!isCurrent(token)) {
      // Abandoned while the response was in flight: cancel the reservation.
      if (!owner.terminal) {
        requestServerCancel(owner);
      }
      return;
    }

    // 2. Persist the recovery handle before anything can run.
    try {
      api.persistImportHandle({
        jobId: prepared.jobId,
        capability: prepared.capability ?? null,
        expiresAt: prepared.expiresAt ?? null,
        state: "prepared",
      });
    } catch {
      requestServerCancel(owner);
      failOwner(owner, "Браузер не позволил сохранить данные задания (localStorage). Импорт не запущен.");
      return;
    }
    owner.releaseLock = api.holdImportLock(prepared.jobId);
    startHandleRefresh(owner);
    state.audioImportJobId = prepared.jobId;

    // 3. Explicit, idempotent start; uncertain outcomes resolved by status.
    let status = null;
    for (let attempt = 0; attempt < START_ATTEMPTS && status === null; attempt += 1) {
      if (!isCurrent(token, prepared.jobId) || owner.cancelRequested) {
        return; // abandon() / Cancel already took over via the persisted handle
      }
      owner.startSent = true;
      try {
        status = await api.startAudioImport(prepared.jobId, {
          signal: owner.controller.signal,
          capability: owner.capability,
        });
      } catch (err) {
        if (!isCurrent(token, prepared.jobId) || owner.cancelRequested) {
          return;
        }
        if (err?.status === 409 || err?.status === 503) {
          requestServerCancel(owner);
          failOwner(
            owner,
            err.status === 503
              ? "Сервер занят другими заданиями. Попробуйте через минуту."
              : "Подготовленное задание истекло или отменено. Запустите импорт заново.",
          );
          return;
        }
        // Uncertain (timeout/network/5xx): did the start take effect?
        try {
          const current = await api.getAudioImportStatus(prepared.jobId, {
            signal: owner.controller.signal,
            capability: owner.capability,
          });
          if (!isCurrent(token, prepared.jobId) || owner.cancelRequested) {
            return;
          }
          if (current.status !== "prepared") {
            status = current;
          }
        } catch {
          if (!isCurrent(token, prepared.jobId) || owner.cancelRequested) {
            return;
          }
        }
      }
    }
    if (owner.cancelRequested) {
      return; // Cancel watches the job for the authoritative outcome
    }
    if (status === null) {
      requestServerCancel(owner);
      failOwner(owner, "Не удалось запустить импорт: сервер не ответил. Попробуйте снова.");
      return;
    }
    owner.started = true;
    try {
      api.persistImportHandle({ ...(api.readImportHandle(prepared.jobId) ?? {}), jobId: prepared.jobId, state: "started" });
    } catch {
      // The prepared handle still identifies the job for cancellation.
    }
    setAudioImportProgress(status);
    watchJob(prepared.jobId, token);
  }

  function enableRetry() {
    elements.audioImportGenerate.disabled = false;
    elements.audioImportGenerate.textContent = IDLE_BUTTON_TEXT;
  }

  function finishOwner(owner, jobId) {
    owner.terminal = true;
    setRunningUi(false);
    releaseOwnership(owner);
    api.forgetImportHandle(jobId);
  }

  function watchJob(jobId, token = generation) {
    stopAudioImportPolling();
    if (active?.jobId === jobId) {
      active.watching = true;
    }
    _unwatchJob = api.watchAudioImportJob(
      jobId,
      // onUpdate
      (status) => {
        if (isCurrent(token, jobId)) {
          setAudioImportProgress(status);
        }
      },
      // onError — unrecoverable watch failure; the user may retry
      (err) => {
        if (!isCurrent(token, jobId)) {
          return;
        }
        const message = friendlyImportError(err?.message ?? err);
        setRunningUi(false);
        if (!reportInBackground(message)) {
          showAudioImportError(message);
        }
        enableRetry();
      },
      // onComplete — branch on the terminal state
      async (status) => {
        if (!isCurrent(token, jobId)) {
          return;
        }
        const owner = active;
        if (status.status === "completed") {
          owner.terminal = true;
          releaseOwnership(owner);
          setRunningUi(false);
          const controller = new AbortController();
          resultRequest = controller;
          try {
            const result = await api.getAudioImportResult(jobId, {
              signal: controller.signal,
              capability: owner.capability,
            });
            if (!isCurrent(token, jobId)) {
              return; // dismissed, superseded or replaced meanwhile
            }
            if (result && result.jobId === jobId) {
              resultRequest = null;
              api.forgetImportHandle(jobId);
              if (owner.sourceFile?.name && result.timelineTrack?.name==="Generated MIDI") {
                const title=owner.sourceFile.name.replace(/\.[^.]+$/,"").trim();
                if (title) result.timelineTrack.name=title;
              }
              attachSource(result,owner.sourceFile,owner.sourceStart,owner.sourceEnd);
              if (minimized && notify) {
                // In the background the user may be playing something else:
                // offer the result instead of swapping the song under them.
                restoreFromBackground();
                active = null;
                enableRetry();
                notify({ type: "ready", result, open: () => loadAudioImportResult(result) });
                return;
              }
              restoreFromBackground();
              loadAudioImportResult(result);
              elements.audioImportSuccess.hidden = false;
              enableRetry();
              closeAudioImportDialog();
              return;
            }
            throw new Error("Пустой результат транскрипции.");
          } catch (err) {
            if (!isCurrent(token, jobId)) {
              return;
            }
            const message = friendlyImportError(err.message || "Не удалось загрузить результат.");
            if (!reportInBackground(message)) {
              showAudioImportError(message);
            }
          } finally {
            if (resultRequest === controller) {
              resultRequest = null;
            }
          }
          api.forgetImportHandle(jobId);
        } else if (status.status === "cancelled") {
          finishOwner(owner, jobId);
          let message = "Импорт отменён.";
          if (owner.cancelRequested) {
            message =
              Number(status.attempts) > 0
                ? "Импорт отменён: обработка остановлена."
                : "Запрос прерван. Задание не запускалось.";
          }
          if (!reportInBackground(message)) {
            showAudioImportError(message);
          }
        } else if (status.status === "interrupted") {
          finishOwner(owner, jobId);
          const message = "Обработка прервалась на сервере. Попробуйте снова.";
          if (!reportInBackground(message)) {
            showAudioImportError(message);
          }
        } else {
          finishOwner(owner, jobId);
          const message = friendlyImportError(status.error || status.message || "Распознавание не удалось. Попробуйте снова.");
          if (!reportInBackground(message)) {
            showAudioImportError(message);
          }
        }
        enableRetry();
      },
      { capability: active?.jobId === jobId ? active.capability : null },
    );
  }

  function stopAudioImportPolling() {
    if (_unwatchJob) {
      _unwatchJob();
      _unwatchJob = null;
    }
    if (state.audioImportPollTimer) {
      clearInterval(state.audioImportPollTimer);
      state.audioImportPollTimer = null;
    }
  }

  function setAudioImportProgress(status) {
    const progress = Math.max(0, Math.min(100, Number(status.progress) || 0));
    lastStatus = { stage: status.stage, progress, text: stageText(status) };
    elements.audioImportProgress.hidden = false;
    elements.audioImportProgressBar.style.width = `${progress}%`;
    elements.audioImportStatus.textContent = status.cancelRequested
      ? "Отмена запрошена — ожидаем остановки обработки…"
      : lastStatus.text;
    if (minimized) {
      onBackground(lastStatus);
    }
  }

  function showAudioImportError(message) {
    elements.audioImportError.textContent = message;
    elements.audioImportError.hidden = false;
    elements.audioImportProgress.hidden = true;
  }

  return {
    openAudioImportDialog,
    closeAudioImportDialog,
    minimizeAudioImport,
    isRunning: running,
    isMinimized: () => minimized,
    handleDialogClosed,
    invalidateForNewDocument,
    cancelAudioImport,
    resetAudioImportModal,
    setAudioImportSource,
    handleAudioImportFile,
    handleAudioDropOver,
    handleAudioDrop,
    setAudioImportFile,
    updateAudioImportForm,
    generateAudioImport,
    watchJob,
    stopAudioImportPolling,
    setAudioImportProgress,
    showAudioImportError,
  };
}
