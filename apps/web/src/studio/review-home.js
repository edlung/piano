import {isAuthenticated,authFetchJson} from "../auth-client.js";
import {exchange} from "./programme-sync.js";
import {combine,order,reference,stepsOf} from "./programme-events.js";
import {table} from "./storage.js";
import {scope} from "./import-cache.js";
import {reviewQueue} from "./concert-review.js";
import {phaseFor} from "./review-progress.js";
import {playable} from "./stage-keys.js";
import {plannedEdition} from "./today-studio.js";
import {left,durationText} from "./practice-clock.js";
import {diaryZone} from "./diary.js";
import {civilDay} from "./review-calendar.js";
import {action,node,rangeName} from "./elements.js";

const local=table("concert-21");
const today=()=>civilDay(new Date(),diaryZone());
export async function loadReview(area,accept){
  const owner=scope();
  try{
    const state=await local.get("concert:"+owner);
    const valid=()=>area.isConnected&&scope()===owner;
    if(!valid()||state?.run||!state)return;
    if(state.history?.length)accept(state);
    if(!state.linked||!isAuthenticated()||!navigator.onLine||state.conflict)return;
    const pending=state.dirty&&state.line.length&&state.line.every(r=>r.remote)?state:null;
    const {items,conflict}=await exchange(authFetchJson,state,pending,valid);
    const item=items.find(x=>x.id===state.programId);
    if(!item||!valid()||(!pending&&JSON.stringify(state.catalogue)===JSON.stringify(items)))return;
    let updated;
    await local.change(state.id,current=>{
      if(!valid()||JSON.stringify(current)!==JSON.stringify(state))return;
      const clash=conflict||order(item.refs)!==order(state.line.map(reference))||item.name!==state.name;
      updated={...combine(state,item),catalogue:items,revision:item.revision,conflict:clash,
        dirty:state.dirty&&(!pending||clash),synced:clash?state.synced:Date.now()};
      return updated;
    });
    if(updated&&valid())accept(updated);
  }catch{ /* The regular lesson remains available with storage disabled. */ }
}
export function showReview(area,app,state,task,others,actions,replace,refresh){
  if(!state||state.id!=="concert:"+scope())return false;
  const date=today(),clock=app.clock.active();
  if(state.conflict){node("small",area,"Проверьте порядок пьес в репертуаре.");return false;}
  const budget=clock?left(clock):task.minutes*60;
  const plan=app.doc.song&&plannedEdition(app.doc,date,task.minutes,app.elements.countInToggle.checked,budget);
  if(plan?.request?.task?.manual||plan?.working||task.route?.cause==="manual")return false;
  const options=reviewQueue(state,budget,date).filter(t=>!t.later);
  if(!options.length)return false;
  const duration=o=>Math.ceil(o.score.seconds*o.score.tempo/(o.work.pace||o.score.tempo)+2.4);
  const item=options.find(o=>o.score?.notes.length&&playable(o.score,app)&&duration(o)<=budget);
  if(!item){
    node("small",area,options.some(o=>!o.score)?"Подготовьте сохранённую пьесу в репертуаре.":
      options.some(o=>playable(o.score,app))?"Для повтора потребуется больше времени.":"Для повтора нужны другие клавиши или MIDI.");
    return false;
  }
  const {score,work,run,row,issue,slot,code,piece}=item;
  if(!work.due&&!work.wins&&(plan?.request?.task||others.some(t=>t.due<=date&&(t.local||navigator.onLine))||task.block==="week"))return false;
  node("small",area,work.due?(work.assisted?"Сегодня · с подсказкой":"Проверка без помощи"):
    work.wins?"Продолжите с прошлого раза":"После репетиции","academyKicker");
  node("strong",area,row.title+" · такт "+(issue.bar+1)+" · "+(work.pace||score.tempo)+" %");
  const launch=action(area,"Сыграть "+rangeName(score.first,score.last).toLowerCase(),()=>{
    if(state.id!=="concert:"+scope()||today()!==date){app.open("home");return;}
    launch.disabled=true;
    app.clock.begin(task.minutes);
    app.repairIntent={programId:state.programId,code,owner:scope()};
    app.openProgram=true;
    app.open("repertoire");
  },"primaryButton dayStart");
  node("small",area,(work.due?"Вспомните вступление. ":"Повторите трудное место. ")+
    durationText(duration(item))+" с отсчётом."+(state.dirty?" Ожидает синхронизации.":""),"reviewNext");
  const other=options.find(t=>t!==item&&t.score&&playable(t.score,app)&&duration(t)+duration(item)<=budget);
  const next=other?other.row.title+" · такт "+(other.issue.bar+1):
    piece.docId!==app.doc.documentId?app.doc.song?.title:null;
  if(next)node("small",area,"Дальше · "+next);
  actions(task);
  const tools=node("div",area,"","reviewTools");
  action(tools,"Заменить шаг",replace);
  const later=action(tools,"Отложить",async()=>{
    later.disabled=true;
    try{
      await local.change(state.id,current=>{
        if(current.programId!==state.programId||current.run||state.id!=="concert:"+scope())return current;
        const step={attempt:crypto.randomUUID(),at:Date.now(),result:"defer",id:run.id,slot,bar:issue.bar,day:date,
          proof:{parent:work.parent,phase:phaseFor(work),due:work.due||null,first:score.first,last:score.last,
            hand:"both",tempo:score.tempo,target:piece.score.tempo,assisted:work.assisted,reading:score.reading}};
        return {...current,steps:stepsOf(current.steps,[step]),dirty:!!current.linked||current.dirty};
      });
      await loadReview(area,refresh);
    }catch{app.notify("Перенос не сохранён. Проверьте память браузера.");}
    finally{later.disabled=false;}
  });
  action(tools,"Свободная игра",()=>app.prepare());
  return true;
}
