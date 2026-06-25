import {
  audioImportStageLabel,
  cancelAudioImportJob,
  createAudioImportJob,
  getAudioImportResult,
  getAudioImportStatus,
  watchAudioImportJob,
  validateAudioImportInput,
} from "./audio-import.js";

/**
 * Creates the audio import dialog controller.
 *
 * All external dependencies (state, elements, callbacks) are injected so the
 * module stays testable and doesn't import main.js.
 */
export function createAudioImportUI(deps) {
  const { state, elements, loadAudioImportResult } = deps;

  function openAudioImportDialog() {
    resetAudioImportModal();
    elements.audioImportDialog.showModal();
    elements.youtubeUrlInput.focus();
  }

  function closeAudioImportDialog() {
    stopAudioImportPolling();
    elements.audioImportDialog.close();
  }

  async function cancelAudioImport() {
    if (state.audioImportJobId) {
      try {
        await cancelAudioImportJob(state.audioImportJobId);
      } catch {
        // The job may already be complete or the backend may be unavailable.
      }
    }
    closeAudioImportDialog();
  }

  function resetAudioImportModal() {
    stopAudioImportPolling();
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
    elements.audioImportStatus.textContent = "Ожидание ввода";
    elements.audioImportGenerate.disabled = true;
    elements.audioImportGenerate.textContent = "Сгенерировать MIDI";
    setAudioImportSource("youtube");
  }

  function setAudioImportSource(source) {
    state.audioImportSource = source;
    const isYoutube = source === "youtube";
    elements.audioImportYoutubeTab.classList.toggle("active", isYoutube);
    elements.audioImportFileTab.classList.toggle("active", !isYoutube);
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

  async function generateAudioImport() {
    const url = state.audioImportSource === "youtube" ? elements.youtubeUrlInput.value.trim() : "";
    const file = state.audioImportSource === "file" ? state.audioImportFile : null;
    const runDemucs = elements.audioImportDemucsToggle?.checked ?? false;
    const error = validateAudioImportInput({ url, file });
    if (error) {
      showAudioImportError(error);
      return;
    }

    elements.audioImportGenerate.disabled = true;
    elements.audioImportGenerate.textContent = runDemucs ? "Генерация (Demucs)..." : "Генерация...";
    setAudioImportProgress({ stage: "queued", progress: 0, message: "Ожидание ввода" });
    elements.audioImportProgress.hidden = false;
    elements.audioImportSuccess.hidden = true;
    elements.audioImportError.hidden = true;
    try {
      const created = await createAudioImportJob({ url, file, runDemucs });
      state.audioImportJobId = created.jobId;
      watchJob(created.jobId);
    } catch (err) {
      showAudioImportError(err.message);
      elements.audioImportGenerate.textContent = "Сгенерировать MIDI";
      updateAudioImportForm();
    }
  }

  let _unwatchJob = null;

  function watchJob(jobId) {
    stopAudioImportPolling();
    _unwatchJob = watchAudioImportJob(
      jobId,
      // onUpdate
      (status) => setAudioImportProgress(status),
      // onError
      (err) => {
        showAudioImportError(err);
        elements.audioImportGenerate.textContent = "Сгенерировать MIDI";
        updateAudioImportForm();
      },
      // onComplete — load result if successful
      async () => {
        try {
          const status = await getAudioImportResult(jobId);
          if (status && status.jobId) {
            loadAudioImportResult(status);
            elements.audioImportSuccess.hidden = false;
            elements.audioImportGenerate.textContent = "Сгенерировать MIDI";
            elements.audioImportDialog.close();
          }
        } catch {
          // Result might not be ready — check via status
          const s = await getAudioImportResult(jobId).catch(() => null);
          if (s) {
            loadAudioImportResult(s);
            elements.audioImportSuccess.hidden = false;
            elements.audioImportDialog.close();
          }
        }
      }
    );
  }

  async function checkAudioImportJob(jobId) {
    try {
      const status = await getAudioImportStatus(jobId);
      setAudioImportProgress(status);
      if (status.status === "completed") {
        stopAudioImportPolling();
        const result = await getAudioImportResult(jobId);
        loadAudioImportResult(result);
        elements.audioImportSuccess.hidden = false;
        elements.audioImportGenerate.textContent = "Сгенерировать MIDI";
        elements.audioImportDialog.close();
      } else if (status.status === "failed" || status.status === "cancelled") {
        stopAudioImportPolling();
        showAudioImportError(status.error || status.message || "Ошибка транскрипции.");
        elements.audioImportGenerate.textContent = "Сгенерировать MIDI";
        updateAudioImportForm();
      }
    } catch (err) {
      stopAudioImportPolling();
      showAudioImportError(err.message || "Таймаут сервера.");
      elements.audioImportGenerate.textContent = "Сгенерировать MIDI";
      updateAudioImportForm();
    }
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
    elements.audioImportProgress.hidden = false;
    elements.audioImportProgressBar.style.width = `${progress}%`;
    elements.audioImportStatus.textContent = status.message || audioImportStageLabel(status.stage);
  }

  function showAudioImportError(message) {
    elements.audioImportError.textContent = message;
    elements.audioImportError.hidden = false;
    elements.audioImportProgress.hidden = true;
  }

  return {
    openAudioImportDialog,
    closeAudioImportDialog,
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
