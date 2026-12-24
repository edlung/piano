import {readableTitle} from "../ux-format.js";
import {musicStand} from "./music-stand.js";
import {practiceClock} from "./practice-clock.js";
import {songJourney} from "./song-journey.js";
import {phraseCourse} from "./phrase-course.js";
import {renderPiano} from "./piano-view.js";
import {repairController} from "./repair.js";
import {daySession} from "./day-session.js";
import {renderBridge} from "./bridge.js";
import {connectQueue} from "./queue-draft.js";
import {connectDiary} from "./diary.js";
import {starterCourse} from "./course.js";
import {renderProfile} from "./hub.js";
import {renderMonth} from "./monthly.js";
import {renderDevice,backupText,diskText} from "./device.js";
import {renderTeacher} from "./teacher.js";
import {renderTechnique} from "./technique.js";
import {renderEar} from "./ear.js";
import {renderHome,deviceHealth} from "./home.js";
import { renderExpression } from "./expression-view.js";
import {workshop} from "./workshop.js";
import {renderRepertoire} from "./repertoire.js";
import { studyProgress } from "./study.js";
import { recallController } from "./recall.js";
import { renderMap } from "./mastery.js";
import { duetController } from "./duet.js";
import { guidedLesson } from "./guided.js";
import { drillController } from "./drill.js";
import { renderPhrase } from "./phrase.js";
import { renderMentor } from "./mentor.js";
import { studioTools } from "./tools.js";
import { createBatch } from "./batch.js";
import { node,action } from "./elements.js";
import { renderPlan } from "./plan.js";
import { createLibrary } from "./library.js";
import { renderRecording } from "./comparison.js";

async function server(panel,app) {
  const card=node("section",panel,"","studioBlock");
  node("h3",card,"Mac mini");
  const message=node("p",card,"Проверяем состояние…");
  deviceHealth(panel,app);
  try {
    const [ready,perf]=await Promise.all(["ready","performance"].map(async path=>{
      const response=await fetch("/api/"+path,{cache:"no-store",signal:AbortSignal.timeout(6000)});
      return response.json();
    }));
    message.textContent=ready.storage?.importReady===false || ready.storage?.fullImportReady===false?
      "Мало места для обработки и копии. Выберите отрывок, откройте MIDI или отложите импорт. Занятия и экспорт доступны.":ready.status==="ok"?"Можно загружать записи":"Обработка временно недоступна";
    const host=perf.host || {};
    const thermal=["Норма","Умеренный нагрев","Сильный нагрев","Критический нагрев"];
    const seconds=n=>n == null ? "—" : n+" с";
    for(const [name,value] of [
      ["Диск",diskText(ready.storage)],
      ["Резервные копии",backupText(ready.backup)],
      ["Обрабатываются",ready.local?.active ?? "—"],
      ["В очереди",ready.queue?.queued ?? "—"],
      ["Ожидание старейшего задания",seconds(ready.queue?.oldestSeconds)],
      ["Последняя обработка",seconds(perf.imports.lastSeconds)],
      ["Среднее за "+perf.imports.count+" заданий",seconds(perf.imports.meanSeconds)],
      ["Нагрузка за минуту / логические ядра",(perf.load1 ?? "—")+" / "+perf.cores],
      ["Доступно ОЗУ, оценка",host.totalMiB ? (host.availableMiB/1024).toFixed(1)+" из "+(host.totalMiB/1024).toFixed(1)+" ГиБ":"—"],
      ["Нагрев по оценке macOS",thermal[host.thermal] ?? "Нет данных"],
      [host.cpu?"Датчик процессора":"Датчик питания PMU",host.cpu || host.pmu ? (host.cpu??host.pmu)+" °C":"Нет данных"],
      ["Свободно на диске",ready.storage ? (ready.storage.freeMiB/1024).toFixed(1)+" ГиБ" : "—"],
    ]) {
      const line=node("div",card,"","studioLine");
      node("span",line,name);
      node("strong",line,value);
    }
    node("p",card,"Время включает всю обработку записи от начала задания до сохранения MIDI. Учитываются последние 20 завершённых импортов в этой среде.");
  } catch { message.textContent="Нет соединения с сервером. Проверьте Tailscale."; }
  action(card,"Обновить показатели",()=>app.open("host"));
}

export function createStudio(api) {
  const dialog=/** @type {HTMLDialogElement} */(node("dialog",document.body,"","studioDialog"));
  dialog.setAttribute("aria-labelledby","studioTitle");
  const head=node("div",dialog,"","studioHead");
  const top=node("div",head,"","studioLine");
  const title=node("h2",top);
  title.id="studioTitle";
  const dismiss=action(top,"×",close,"studioClose");
  dismiss.setAttribute("aria-label","Закрыть студию");
  const tabs=node("div",head,"","studioTabs");
  const body=node("div",dialog,"","studioContent");
  const {doc,state,elements}=api;
  const cleanup=[];
  function disposeWithPanel(fn) {
    cleanup.push(fn);
    return ()=>{const i=cleanup.indexOf(fn);if(i>=0) cleanup.splice(i,1);};
  }
  function release() {for(const f of cleanup.splice(0)) f();}
  dialog.addEventListener("close",()=>{
    if(dialog.open) return;
    release();
    inspection=null;
    body.replaceChildren();
  });
  const app={...api,desk:undefined,clock:undefined,pianoIntent:null,journey:null,phraseCourse:null,day:null,course:null,midiProbe:null,midiRelease:null,earInput:null,close,open,run,listen,review,filter,prepare,disposeWithPanel,tools:null,drill:null,guide:null,duet:null,memory:null,checkpoints:null,library:null,workshop:null,openReview};
  const course=app.course=starterCourse(app);
  const checkpoints=app.checkpoints=studyProgress(app);
  const drill=app.drill=drillController(app);
  const guide=app.guide=guidedLesson(app);
  const duet=app.duet=duetController(app);
  const memory=app.memory=recallController(app);
  let inspection=null;
  app.clock=practiceClock(app);
  app.desk=musicStand(app);
  function openReview(row=state.lastResult?.review) {
    if(!row) return;
    inspection=row;
    open("phrase");
  }
  document.getElementById("resultReview").addEventListener("click",()=>openReview());
  const expression=action(elements.resultCard.querySelector(".resultStudy"),"Выразительность",()=>open("expression"));
  expression.id="resultExpression";expression.hidden=true;
  const tools=app.tools=studioTools(app);
  const batch=createBatch(app);
  const library=app.library=createLibrary(app);
  const training=app.workshop=workshop(app);
  const day=app.day=daySession(app);
  const repair=repairController(app);
  const phrase=app.phraseCourse=phraseCourse(app);
  const journey=app.journey=songJourney(app);
  connectDiary();
  connectQueue();
  const labels={plan:"Занятие",tools:"Игра",compare:"Запись",shelf:"Мои пьесы",host:"Сервер"};
  const pages={arrange:renderPiano,bridge:renderBridge,change:day.change,course:course.render,profile:renderProfile,device:renderDevice,month:renderMonth,home:renderHome,teacher:renderTeacher,week:panel=>renderTeacher(panel,app,true),technique:renderTechnique,ear:renderEar,passages:training.render,repertoire:renderRepertoire,expression:panel=>renderExpression(panel,app,inspection??state.lastResult?.review),mastery:renderMap,memory:memory.render,duet:duet.render,phrase:panel=>renderPhrase(panel,app,inspection),tools:tools.render,acoustic:tools.mic.render,mentor:renderMentor,takes:tools.recorder.render,batch:batch.render,plan:renderPlan,compare:renderRecording,shelf:library.render,host:server};
  for (const [id,name] of Object.entries(labels)) action(tabs,name,()=>open(id)).dataset.page=id;
  function close() {release(); dialog.close();}
  dialog.addEventListener("cancel",event=>{
    if(!event.defaultPrevented){event.preventDefault();close();}
  });
  function open(id="plan") {
    if (!Object.hasOwn(pages,id)) return;
    duet.cancelNext();
    if (state.playing) api.togglePause();
    if(doc.hidePracticePart()){
      if(state.paused)api.stopPlayback();
      api.afterArrangementChanged();api.updateUi();api.draw();
    }
    if(id!=="phrase" && id!=="expression") inspection=null;
    title.textContent=({profile:"Профиль",course:"Мой курс",month:"Итоги месяца",device:"Устройство"})[id] || (id==="phrase" ? inspection?.title : doc.song?.title && readableTitle(doc.song.title)) || "Моя студия";
    const previous=tabs.querySelector("[aria-pressed=true]");
    for(const t of tabs.querySelectorAll("button")) t.setAttribute("aria-pressed",String(t.dataset.page===(id==="arrange"?"compare":["mentor","takes","batch","phrase","duet","expression"].includes(id)?"tools":(["profile","month","course","device","memory","mastery","repertoire","passages","home","teacher","week","technique","ear"].includes(id)?"plan":id))));
    release();
    body.replaceChildren();
    const panel=node("div",body,"","studioPanel");
    const current=tabs.querySelector("[aria-pressed=true]");
    if(previous && current && (previous.compareDocumentPosition(current)&Node.DOCUMENT_POSITION_PRECEDING)) {
      panel.style.setProperty("--travel","-8px");
    }
    panel.dataset.section=id;
    pages[id](panel,app);
    if (!dialog.open) dialog.showModal();
    body.scrollTop=0;
    if(id==="phrase") dismiss.focus({preventScroll:true});
  }
  function resetLesson({keepDuet=false}={}) {
    phrase.clear();journey.clear();
    course.clear();
    day.clear();
    repair.clear();
    if(!keepDuet) duet.clear();
    memory.clear();
    training.clear();
    drill.clear();
    guide.clear();
  }
  function prepare() {
    resetLesson();
    close();
    api.hideResultCard();
    if (!elements.shell.classList.contains("sidebarCollapsed") && api.motion.enabled) api.toggleSidebar();
    if (state.playing || state.paused) api.stopPlayback();
    api.resetBarSelection();
    api.setLoopEnabled(false);
    elements.chunkSelect.value="__full__";
  }
  function run(task) {
    prepare();
    api.setPracticeMode(task.mode);
    api.setHandMode(task.hand);
    api.selectBarRange(task.first,task.last);
    api.setLoopEnabled(Boolean(task.repeat));
    api.setTempoPercent(task.tempo);
    elements.chunkSelect.dispatchEvent(new Event("change"));
    guide.start(task);
    task.beforePlay?.();
    api.startPlayback({leadIn:task.leadIn});
    if(task.week) void app.library.schedule();
  }
  function listen(beat) {
    prepare();
    api.setHandMode("both");
    api.setPracticeMode("demo");
    api.seekToBeat(beat);
    api.startPlayback();
  }
  function review(note) {
    prepare();
    api.seekToBeat(note.startBeat);
    state.selectedNoteId=note.id;
    api.updateEditor();
    api.draw();
  }
  function filter(suspects) {
    prepare();
    if (!doc.edit(base=>({...base,
        leftHand:base.leftHand.filter(n=>!suspects.has(n.id)),
        rightHand:base.rightHand.filter(n=>!suspects.has(n.id)),
    }))) return;
    api.afterArrangementChanged();
    api.updateUi();
    api.draw();
    api.notify("Предполагаемые обертоны убраны",{action:{label:"Отменить",run:api.undoEdit}});
  }
  document.addEventListener("click",event=>{
    const opener=/** @type {HTMLElement} */ (event.target).closest("[data-studio]");
    if(opener instanceof HTMLElement) {
      opener.focus({preventScroll:true});
      open(opener.getAttribute("data-studio"));
    }
  });
  dialog.addEventListener("click",event=>{
    if(event.target!==dialog) return;
    const b=dialog.getBoundingClientRect();
    if(event.clientX<b.left || event.clientX>b.right || event.clientY<b.top || event.clientY>b.bottom) close();
  });
  function score(result,tempo,review) {
    course.score(result);
    checkpoints.scoreWeek(result);
    drill.score(result,tempo);
    duet.score(result,tempo);
    training.score(result,tempo);
    day.score(result,tempo);
    repair.score(result,tempo);
    phrase.score(result,tempo,review);
    journey.score(result,tempo,review);
    if(result.insight?.mode==="practice") {
      checkpoints.finish({...memory.afterPass(result),...duet.afterPass(result)});
    }
  }
  function earPitch(pitch) {
    if(!dialog.open || !app.earInput) return false;
    app.earInput(pitch);return true;
  }
  function probe(pitch,velocity) {
    if(!dialog.open || !app.midiProbe) return false;
    app.midiProbe(pitch,velocity);return true;
  }
  return {releaseProbe:pitch=>app.midiRelease?.(pitch),desk:app.desk,clock:app.clock,repeatTransition:result=>journey.retry(result),pauseEdition:()=>{journey.pause();phrase.pause();},playingEdition:()=>phrase.active()||journey.active(),dismissPhrase:()=>{phrase.dismiss();journey.dismiss();},probe,day,repair,course,earPitch,open,close,library,tools,drill,guide,duet,memory,workshop:training,score,resetLesson};
}
