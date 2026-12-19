import {clearVersions} from "./piano-history.js";
import { node, action } from "./elements.js";
import { cached, clearImports, fingerprint, rememberImport, scope, withSource } from "./import-cache.js";
import {
  prepareAudioImport, validateAudioImportInput, persistImportHandle, holdImportLock,
  forgetImportHandle, startAudioImport, watchAudioImportJob, cancelImportDurably,
  getAudioImportResult, friendlyImportError, audioImportStageLabel,
} from "../audio-import.js";

function waitForResult(jobId,capability,signal,progress) {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const stop=watchAudioImportJob(jobId,progress,msg=>reject(new Error(msg)),resolve,{capability});
    signal.addEventListener("abort",()=>{stop();reject(signal.reason);},{once:true});
  });
}

async function importOne(row,progress) {
  const {file,backend,owner,controller:{signal}}=row;
  const check=()=>{
    signal.throwIfAborted();
    if(owner!==scope()) throw new Error("Профиль изменился. Выберите файл заново.");
  };
  check();
  const key=await fingerprint(file,backend);
  const hit=await cached(key);
  check();
  if(hit) return withSource(hit,file,0,null,key);
  progress("Загружаем…");
  const {jobId,capability}=await prepareAudioImport({file,url:"",backend},{signal});
  const release=holdImportLock(jobId);
  let timer,terminal=false;
  const refresh=()=>persistImportHandle({jobId,capability,state:"started"});
  try {
    check();
    refresh();
    timer=setInterval(()=>{try {refresh();} catch { /* Lock still held. */ }},6000);
    await startAudioImport(jobId,{signal,capability});
    const status=await waitForResult(jobId,capability,signal,s=>{
      progress(audioImportStageLabel(s.stage)+" · "+Math.round(s.progress || 0)+"%");
    });
    terminal=true;
    if(status.status!=="completed") throw new Error(status.error || "Обработка прервана");
    check();
    const result=await getAudioImportResult(jobId,{signal,capability});
    if(result.jobId!==jobId || !result.timelineTrack?.notes?.length) throw new Error("Не удалось найти ноты");
    check();
    await rememberImport(key,result);
    check();
    return withSource(result,file,0,null,key);
  } finally {
    clearInterval(timer);
    try {
      if(terminal) forgetImportHandle(jobId);
      else await cancelImportDurably(jobId,{capability});
    } finally { release(); }
  }
}

export function createBatch(app) {
  const rows=[];
  let running=false;
  function update(row,status) {
    row.status=status;
    if(!row.line?.isConnected) return;
    const {message,button}=row;
    message.textContent=status;
    if(row.done) {
      button.disabled=false;
      button.textContent=row.result?"Открыть":"Убрать";
      button.onclick=()=>{
        if(row.result && row.owner===scope()) app.openResult(row.result);
        else {rows.splice(rows.indexOf(row),1);row.line.remove();}
      };
    }
  }
  async function process() {
    if(running) return;
    running=true;
    try {
      while(rows.some(x=>!x.done)) {
        const row=rows.find(x=>!x.done);
        update(row,"Проверяем кэш…");
        try {
          row.result=await importOne(row,s=>update(row,s));
          row.done=true;
          update(row,row.result.fromCache?"Из кэша":"Готово");
        } catch(err) {
          row.done=true;
          update(row,row.controller.signal.aborted?"Отменено":friendlyImportError(err.message));
        }
      }
    } finally {
      running=false;
      if(!rows.some(r=>r.line?.isConnected) && rows.some(r=>r.owner===scope() && r.result)) {
        app.notify("Очередь обработана",{action:{label:"Посмотреть",run:()=>app.open("batch")}});
      }
    }
  }
  function render(panel) {
    const wrap=node("section",panel,"","studioBlock");
    node("h3",wrap,"Очередь записей");
    node("p",wrap,"До 12 сольных записей. Обрабатываем по одной. Можно закрыть студию и продолжать занятие. Оставьте вкладку открытой до конца импорта.");
    const select=/** @type {HTMLSelectElement} */(node("select",wrap));
    select.setAttribute("aria-label","Модель для очереди");
    for(const [id,name] of Object.entries({piano_transcription:"Основная",transkun:"Transkun",compare:"Сравнить",ensemble:"Объединить"})){
      select.add(new Option(name,id));
    }
    const input=/** @type {HTMLInputElement} */(node("input",wrap));
    input.type="file";input.multiple=true;input.accept=".wav,.flac,.mp3,.m4a";
    input.setAttribute("aria-label","Файлы для очереди");
    const message=node("p",wrap);
    message.setAttribute("role","status");
    const buttons=node("div",wrap,"","labButtons");
    const list=node("div",wrap,"","batchList");
    function addLine(row) {
      row.line=node("div",list,"","studioLine");
      const data=node("div",row.line);
      node("strong",data,row.file.name);
      row.message=node("p",data);
      row.button=action(row.line,"Отменить",()=>{
        row.controller.abort();
        row.button.disabled=true;
        update(row,"Отменяем…");
      });
      update(row,row.status);
    }
    action(buttons,"Добавить в очередь",()=>{
      const files=Array.from(input.files);
      if(!files.length || rows.length+files.length>12) {
        message.textContent="Выберите файлы. В очереди должно быть от 1 до 12 записей.";
        return;
      }
      for(const file of files) {
        const error=file.size>100*1024*1024 ? "Файл больше 100 МиБ" : validateAudioImportInput({url:"",file});
        const row={file,owner:scope(),backend:select.value,controller:new AbortController(),done:!!error,status:error || "В очереди"};
        rows.push(row);addLine(row);
      }
      message.textContent="";input.value="";
      void process();
    },"primaryButton");
    action(buttons,"Убрать завершённые",()=>{
      for(let i=rows.length-1;i>=0;i--) if(rows[i].done && rows[i].owner===scope()) rows.splice(i,1);
      app.open("batch");
    });
    for(const row of rows) if(row.owner===scope()) addLine(row);
    node("p",wrap,"В браузере хранятся ноты для 8 последних импортов. Повтор с теми же настройками доступен из кэша 30 дней. Звук в кэш не попадает.");
    action(wrap,"Очистить кэш распознавания",async()=>{
      try {await clearImports();clearVersions();message.textContent="Кэш очищен.";}
      catch {message.textContent="Кэш недоступен.";}
    });
  }
  return {render};
}
