import {levels} from "./piano-score.js";

const imports=new WeakMap();
const windows=new WeakMap();
export function passWindow(piano,elements){
  const dialog=elements.audioImportDialog;
  const before=windows.get(dialog);
  if(before&&piano&&(before.file?before.file===piano.file:before.url===piano.url)&&
    !(piano.clip.start||piano.clip.end)){piano.window=before.window;windows.delete(dialog);}
}

export const purpose=song=>imports.get(song);
export function handover(song,result) {
  if(imports.has(result))imports.set(song,imports.get(result));
}
export function rememberPurpose(result,owner){
  if(owner.piano)imports.set(result,{...owner.piano,job:owner.jobId,capability:owner.capability});
}

export function goal(elements,url,file,backend,band,clip){
  const get=id=>elements.audioImportDialog?.querySelector?.("#"+id);
  if(!["piano","astra"].includes(get("importGoal")?.value))return null;
  const level=Number(get("importLevel").value);
  return {url,file,level,backend,band,mix:get("audioKindMix").checked,clip,permitted:!url||get("linkConsent").checked};
}
export function bindGoal(elements,refresh){
  const get=id=>elements.audioImportDialog?.querySelector?.("#"+id);
  const dropdown=get("importGoal");
  if(!dropdown)return;
  const trial=(seconds)=>{
    elements.audioClipStart.value=seconds?"0:00":"";
    elements.audioClipEnd.value=seconds?"0:"+seconds:"";
    get("clipDetails").open=!!seconds;
    updateTrial();
    refresh();
  };
  function updateTrial(){
    const start=elements.audioClipStart.value.trim()||"0:00",end=elements.audioClipEnd.value.trim();
    get("importTry").setAttribute("aria-pressed",String(start==="0:00"&&end==="0:25"));
    get("importAll").setAttribute("aria-pressed",String(start==="0:00"&&!end));
    get("importFragment").textContent=start==="0:00"&&!end?"Обработка всей записи":"Отрывок "+start+" – "+(end||"конец");
  }
  for(const field of [elements.audioClipStart,elements.audioClipEnd])field.addEventListener("input",updateTrial);
  get("importTry").onclick=()=>trial(25);
  get("importAll").onclick=()=>trial(null);
  dropdown.onchange=()=>{
    const arrange=dropdown.value!=="score";
    for(const field of ["importLevelField","importTry","importAll","linkPermission","importFragment","audioMixField"])get(field).hidden=!arrange;
    get("modelOptions").open=!arrange;
    if(arrange) {
      get("audioKindMix").checked=true;
      elements.audioModelMerge.checked=true;
      if(!elements.audioClipEnd.value&&!elements.audioClipStart.value)trial(25);
    }else{
      get("audioKindSolo").checked=true;
      get("audioModelMain").checked=true;
      if(elements.audioClipStart.value==="0:00"&&elements.audioClipEnd.value==="0:25")trial(null);
    }
    updateTrial();refresh();
  };
  get("youtubeUrlInput").addEventListener("input",()=>{get("linkConsent").checked=false;});
}
export function wholeSong(app,info,level,window=null){
  const {audioImport,elements}=app;
  if(audioImport.isRunning())return app.notify("Дождитесь текущей обработки.");
  app.close();
  audioImport.openAudioImportDialog();
  if(window){
    windows.set(elements.audioImportDialog,{window,file:info.file,url:info.url});
    elements.audioImportDialog.addEventListener("close",()=>windows.delete(elements.audioImportDialog),{once:true});
  }
  const select=id=>elements.audioImportDialog.querySelector("#"+id);
  select("importGoal").value="piano";
  select("importGoal").dispatchEvent(new Event("change"));
  select("importLevel").value=String(level);
  select("importAll").click();
  select(info.band?"audioKindBand":info.mix?"audioKindMix":"audioKindSolo").checked=true;
  if(info.backend.startsWith("astra-")){
    audioImport.resumeAstra(info.backend);
    select("importAll").click();
    select("importLevel").value=String(level);
  } else elements.audioImportDialog.querySelector('input[name="audioModel"][value="'+info.backend+'"]').checked=true;
  audioImport.setAudioImportSource(info.file?"file":"youtube");
  if(info.file)audioImport.setAudioImportFile(info.file);
  else {
    elements.youtubeUrlInput.value=info.url;
    select("linkConsent").checked=false;
  }
  audioImport.updateAudioImportForm();
  app.notify("Вся запись · "+levels[level]+". Проверьте настройки и запустите импорт.");
}
