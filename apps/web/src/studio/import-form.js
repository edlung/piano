import {bindVideo} from "./video-import.js";
import {bindAstra} from "./astra-form.js";
import {bindGoal} from "./import-goal.js";
import { estimateImport,estimateMessage,YOUTUBE_LIST_TEXT,clipRange,validateAudioImportInput } from "../audio-import.js";

export function createImportForm({state,elements,abandon,setRunningUi,idleText,loadAudioImportResult,running}) {
  const budget=elements.audioImportDialog?.querySelector?.("#importBudget");
  let generation=0,timer,controller;
  function showBudget() {
    if(!budget)return;
    const token=++generation;
    clearTimeout(timer);
    controller?.abort();
    budget.hidden=true;
    const file=state.audioImportSource==="file"?state.audioImportFile:null;
    const url=state.audioImportSource==="youtube"?elements.youtubeUrlInput.value.trim():"";
    const {clip,runDemucs}=importOptions();
    if(clip.error || validateAudioImportInput({file,url}))return;
    const short=budget.querySelector("#budgetShorter");
    const midi=budget.querySelector("#budgetMidi");
    const hint=budget.querySelector("p");
    budget.hidden=false;
    short.hidden=midi.hidden=true;
    hint.textContent="Проверяем место до отправки записи…";
    timer=setTimeout(async()=>{
      controller=new AbortController();
      try {
        const value=await estimateImport({file,runDemucs,clipStart:clip.start,clipEnd:clip.end},controller.signal);
        if(token!==generation)return;
        hint.textContent=estimateMessage(value)+(clip.end==null?" Без конца отрывка считаем запас на 10 минут.":"");
        midi.hidden=!!value.ready;
        if(value.shorterSeconds) {
          short.hidden=false;
          short.textContent="Взять "+value.shorterSeconds+" с";
          short.onclick=()=>{
            const end=(clip.start||0)+value.shorterSeconds;
            elements.audioClipEnd.value=Math.floor(end/60)+":"+String(end%60).padStart(2,"0");
            elements.audioClipEnd.closest("details").open=true;
            elements.audioClipEnd.dispatchEvent(new Event("input"));
            updateAudioImportForm();
          };
        }
      } catch (err) {
        if(token===generation){hint.textContent=estimateMessage(null);midi.hidden=false;}
      }
    },320);
  }
  bindGoal(elements,updateAudioImportForm);
  const astra=bindAstra(elements,updateAudioImportForm,loadAudioImportResult,running);
  const video=bindVideo(elements,updateAudioImportForm,importOptions,running);
  if(budget) {
    budget.querySelector("#budgetMidi").onclick=()=>{abandon();elements.audioImportDialog.close();elements.file.click();};
    elements.audioImportDialog.addEventListener("input",ev=>{
      if(ev.target.matches('#audioClipStart,#audioClipEnd,input[name="audioKind"]'))showBudget();
    });
    elements.audioImportDialog.addEventListener("close",()=>{generation++;clearTimeout(timer);controller?.abort();});
  }
  function resetAudioImportModal() {
    abandon();
    state.audioImportJobId = null;
    astra?.reset();
    video?.reset();
    if(state.repeatFragment) clearFragment();
    state.audioImportFile = null;
    state.audioImportSource = "youtube";
    elements.youtubeUrlInput.value = "";
    const consent=elements.audioImportDialog?.querySelector?.("#linkConsent");
    if(consent)consent.checked=false;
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
    astra?.clear();
    video?.reset();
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
    astra?.clear();
    if(state.repeatFragment && state.audioImportFile!==file) clearFragment();
    state.audioImportFile = file;
    elements.audioDropzoneText.textContent = file ? file.name : "Перетащите аудио сюда или выберите файл";
    updateAudioImportForm();
  }

  function updateAudioImportForm() {
    const url = state.audioImportSource === "youtube" ? elements.youtubeUrlInput.value.trim() : "";
    const file = state.audioImportSource === "file" ? state.audioImportFile : null;
    const error = validateAudioImportInput({ url, file });
    if(running?.()) return;
    astra?.sync();
    video?.sync();
    const validation=astra?.validate(importOptions().clip);
    elements.audioImportGenerate.disabled = Boolean(error || validation ||
      (astra?.code() && url && !elements.audioImportDialog.querySelector("#linkConsent").checked));
    elements.audioImportError.hidden = true;
    // A disabled button alone does not say what is wrong with a channel link.
    const list = error === YOUTUBE_LIST_TEXT;
    elements.youtubeUrlError.textContent = list ? error : "";
    elements.youtubeUrlError.hidden = !list;
    elements.youtubeUrlInput.ariaInvalid = String(list);
    if(!astra?.offline())showBudget();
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
    const code=astra?.code();
    return { runDemucs:code?code.endsWith("-parts"):runDemucs, backend:code||backend, clip };
  }

  return {
    astra,video,resetAudioImportModal,setAudioImportSource,handleAudioImportFile,handleAudioDropOver,
    handleAudioDrop,setAudioImportFile,updateAudioImportForm,importOptions,
  };
}
