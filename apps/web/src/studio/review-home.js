import {isAuthenticated,authFetchJson} from "../auth-client.js";
import {exchange} from "./programme-sync.js";
import {combine,order,pieceKey,reference,stepsOf} from "./programme-events.js";
import {table} from "./storage.js";
import {scope} from "./import-cache.js";
import {reviewQueue} from "./concert-review.js";
import {phaseFor} from "./review-progress.js";
import {playable} from "./stage-keys.js";
import {plannedEdition} from "./today-studio.js";
import {left,durationText} from "./practice-clock.js";
import {diaryZone} from "./diary.js";
import {addDays,civilDay} from "./review-calendar.js";
import {action,node,rangeName} from "./elements.js";
import {programmes,pendingWholes} from "./recital-week.js";

import {prepareDay,unfinished,showPart,launchPart} from "./fragment-home.js";
const local=table("concert-21");
const today=()=>civilDay(new Date(),diaryZone());
export async function loadReview(area,accept,ready=()=>{}){
  const owner=scope();
  try{
    const original=await local.get("concert:"+owner);
    const state=await prepareDay(original,owner);
    if(area.isConnected&&scope()===owner&&state&&!state.run&&programmes(state).some(p=>p.history?.length||p.fragments?.length))accept(state);
    ready();
    const valid=()=>area.isConnected&&scope()===owner;
    if(!valid()||state?.run||!state)return;
    const offline=()=>{if(valid()&&programmes(state).some(p=>p.history?.length||p.fragments?.length))accept(state);};
    if(!programmes(state).some(p=>p.linked)||!isAuthenticated()||!navigator.onLine){offline();return;}
    const pending=programmes(state).find(p=>p.linked&&p.dirty&&!p.conflict&&p.line.length&&p.line.every(r=>r.remote));
    const fallback=setTimeout(offline,1500);
    const reply=await exchange(authFetchJson,state,pending,valid).catch(()=>null).finally(()=>clearTimeout(fallback));
    if(!reply){offline();return;}
    const {items,conflict}=reply;
    if(!valid())return;
    let updated;
    await local.change(state.id,current=>{
      if(!valid()||JSON.stringify(current)!==JSON.stringify(original))return;
      const update=p=>{
        const item=items.find(x=>x.id===p.programId);
        if(!item||!p.linked||p.dirty&&pending!==p)return p;
        const clash=!!(conflict&&pending===p)||order(item.refs)!==order(p.line.map(reference))||item.name!==p.name;
        return {...combine(p,item),revision:item.revision,conflict:clash,dirty:p.dirty&&clash,synced:clash?p.synced:Date.now()};
      };
      updated={...update(state),others:(state.others??[]).map(update),catalogue:items};
      return updated;
    });
    if(updated&&valid())accept(updated);
  }catch{ready(); /* Keep offline work available. */ }
}

export function dailyQueue(state,budget,date){
  const candidates=programmes(state).flatMap(program=>program.run||program.conflict?[]:
    reviewQueue(program,budget,date).map(t=>({...t,program,place:pieceKey(t.row.ref)+"/"+t.issue.bar})));
  const seen=new Set(),deferred=new Set(candidates.filter(t=>t.work.defer>date).map(t=>t.place));
  return candidates.sort((a,b)=>b.rank-a.rank||a.when.localeCompare(b.when)).filter(t=>{
    if(t.later||deferred.has(t.place)||seen.has(t.place))return false;
    if(t.score)seen.add(t.place);
    return true;
  });
}
export function showReview(area,app,state,task,others,actions,replace,refresh){
  if(!state||state.id!=="concert:"+scope()||state.run)return false;
  const date=today(),clock=app.clock.active();
  const budget=clock?left(clock):task.minutes*60;
  const plan=app.doc.song&&plannedEdition(app.doc,date,task.minutes,app.elements.countInToggle.checked,budget);
  if(plan?.request?.task?.manual||plan?.working||task.route?.cause==="manual"||
    plan?.request?.task||task.block==="week"||others.some(t=>t.due<=date&&(t.local||navigator.onLine)))return false;
  const options=dailyQueue(state,budget,date);
  const duration=o=>Math.ceil(o.score.seconds*o.score.tempo/(o.work.pace||o.score.tempo)+2.4);
  const booked=pendingWholes(state,date);
  const whole=booked.find(t=>playable(t.piece.score,app)&&Math.ceil(t.piece.score.seconds+2.4)<=budget);
  const item=options.find(o=>o.score?.notes.length&&playable(o.score,app)&&duration(o)<=budget);
  const part=unfinished(state,app,date,budget)[0];
  if(!whole&&part&&(!item||part.retry||part.won||part.part.mode==="flow"||part.due))return showPart(area,app,state,part,task,actions,replace,local,()=>loadReview(area,refresh));
  if(!whole&&!item){
    if(state.catalogue?.some(p=>p.fragments?.length&&!programmes(state).some(x=>x.programId===p.id)))
      node("small",area,"Подготовьте программу в репертуаре, чтобы продолжить фрагмент.");
    if(state.conflict)node("small",area,"Проверьте порядок пьес в репертуаре.");
    if(options.length||booked.length)node("small",area,options.some(o=>!o.score)?"Подготовьте сохранённую пьесу в репертуаре.":
      booked.length||options.some(o=>playable(o.score,app))?"Для повтора потребуется больше времени или MIDI.":"Для повтора нужны другие клавиши или MIDI.");
    return false;
  }
  if(options.some(o=>!o.score))node("small",area,"Другую пьесу нужно подготовить в репертуаре.");
  const {program,piece}=whole??item;
  const name=whole?"Сыграть "+piece.title+" целиком":"Сыграть "+rangeName(item.score.first,item.score.last).toLowerCase();
  node("small",area,whole?"Сегодня · полный прогон":item.work.due?(item.work.assisted?"Сегодня · с подсказкой":"Проверка без помощи"):
    item.work.wins?"Продолжите с прошлого раза":"После репетиции","academyKicker");
  node("strong",area,whole?piece.title+" · "+piece.score.tempo+" %":
    item.row.title+" · такт "+(item.issue.bar+1)+" · "+(item.work.pace||item.score.tempo)+" %");
  const launch=action(area,name,()=>{
    if(state.id!=="concert:"+scope()||today()!==date){app.open("home");return;}
    launch.disabled=true;
    app.clock.begin(task.minutes);
    app.repairIntent={programId:program.programId,code:whole?null:item.code,whole:whole?.task.id,
      owner:scope(),previous:state.programId};
    app.openProgram=true;
    app.open("repertoire");
  },"primaryButton dayStart");
  node("small",area,(whole?"Проверьте вступление в пьесе. ":item.work.due?"Вспомните вступление. ":"Повторите трудное место. ")+
    durationText(whole?Math.ceil(piece.score.seconds+2.4):duration(item))+" с отсчётом."+(program.dirty?" Ожидает синхронизации.":""),"reviewNext");
  if(state.others?.length)node("small",area,"Программа · "+program.name);
  const other=options.find(t=>t!==item&&t.score&&playable(t.score,app)&&duration(t)+(whole?piece.score.seconds+2.4:duration(item))<=budget);
  const next=other?other.row.title+" · такт "+(other.issue.bar+1):piece.docId!==app.doc.documentId?app.doc.song?.title:null;
  if(part){
    const until=whole?civilDay(new Date(whole.task.deadline),diaryZone()):item.work.due;
    if(until)node("small",area,(whole?"Проверка до ":"Проверка назначена на ")+until);
    const title=part.conflict?"Выбрать место":part.full?"Сыграть целиком":"bridge" in part.part?"Соединить такты":
      "Продолжить с такта "+(part.part.first+1);
    action(area,part.item.title+" · "+title,()=>launchPart(app,state,part,task));
  }else if(next)node("small",area,"Дальше · "+next);
  actions(task);
  const tools=node("div",area,"","reviewTools");
  action(tools,"Заменить шаг",replace);
  const later=action(tools,"Отложить",async()=>{
    later.disabled=true;
    try{
      await local.change(state.id,current=>{
        if(current.programId!==state.programId||current.run||state.id!=="concert:"+scope())return;
        const update=p=>{
          if(p.programId!==program.programId)return p;
          if(whole)return {...p,bookings:{...p.bookings,[whole.task.id]:addDays(date,1)},dirty:p.linked||p.dirty};
          const {run,slot,score,work,issue}=item;
          const step={attempt:crypto.randomUUID(),at:Date.now(),result:"defer",id:run.id,slot,bar:issue.bar,day:date,
            proof:{parent:work.parent,phase:phaseFor(work),due:work.due||null,first:score.first,last:score.last,
              hand:"both",tempo:score.tempo,target:piece.score.tempo,assisted:work.assisted,reading:score.reading}};
          return {...p,steps:stepsOf(p.steps,[step]),dirty:!!p.linked||p.dirty};
        };
        return {...update(current),others:(current.others??[]).map(update)};
      });
      await loadReview(area,refresh);
    }catch{app.notify("Перенос не сохранён. Проверьте память браузера.");}
    finally{later.disabled=false;}
  });
  action(tools,"Свободная игра",()=>app.prepare());
  return true;
}
