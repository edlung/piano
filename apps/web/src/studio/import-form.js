import { YOUTUBE_LIST_TEXT,clipRange,validateAudioImportInput } from "../audio-import.js";

export function createImportForm({state,elements,abandon,setRunningUi,idleText}) {
  function resetAudioImportModal() {
    abandon();
    state.audioImportJobId = null;
    if(state.repeatFragment) clearFragment();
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
    elements.audioImportGenerate.textContent = idleText;
    setRunningUi(false);
    setAudioImportSource("youtube");
  }

  function setAudioImportSource(source) {
    if(state.repeatFragment && source!=="file") clearFragment();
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

  function clearFragment() {
    const previous=state.previousAudioModel && document.getElementById(state.previousAudioModel);
    if(previous instanceof HTMLInputElement && elements.audioModelMerge?.checked) previous.checked=true;
    state.previousAudioModel=null;
    state.repeatFragment=false;
    elements.audioClipStart.value="";
    elements.audioClipEnd.value="";
  }
  function setAudioImportFile(file) {
    if(state.repeatFragment && state.audioImportFile!==file) clearFragment();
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
    // A disabled button alone does not say what is wrong with a channel link.
    const list = error === YOUTUBE_LIST_TEXT;
    elements.youtubeUrlError.textContent = list ? error : "";
    elements.youtubeUrlError.hidden = !list;
    elements.youtubeUrlInput.ariaInvalid = String(list);
  }

  /** What is on the recording and which model to use, from the radio cards. */
  function importOptions() {
    const runDemucs = elements.audioKindBand
      ? Boolean(elements.audioKindBand.checked)
      : (elements.audioImportDemucsToggle?.checked ?? false);
    const backend = elements.audioModelMerge?.checked ? "ensemble" : elements.audioModelCompare?.checked ? "compare" : elements.audioModelAlt
      ? (elements.audioModelAlt.checked ? "transkun" : "piano_transcription")
      : (elements.audioImportModel?.value ?? "piano_transcription");
    const clip = elements.audioClipStart || elements.audioClipEnd
      ? clipRange(elements.audioClipStart?.value, elements.audioClipEnd?.value)
      : { start: null, end: null };
    return { runDemucs, backend, clip };
  }

  return {
    resetAudioImportModal,setAudioImportSource,handleAudioImportFile,handleAudioDropOver,
    handleAudioDrop,setAudioImportFile,updateAudioImportForm,importOptions,
  };
}
