import {legacyProgress,sectionScore,sections} from "./keyboard-route.js";
import {transitions} from "./fragment-joins.js";
import {achieved,tag,dayHere,forItem,makeEvent,mergeFragments,positionOf} from "./fragment-events.js";
import {pieceKey,reference} from "./programme-events.js";
import {addDays} from "./review-calendar.js";
import {durationText} from "./practice-clock.js";
import {action,hands,node,rangeName} from "./elements.js";
import {scope} from "./import-cache.js";
import {createTimeMap} from "../musical-time.js";
import {playable} from "./stage-keys.js";

export async function prepareDay(state,owner){
  return state?legacyProgress(state,owner):null;
}
export function unfinished(state,app,date,budget){
  const choices=[];
  for(const p of [state,...(state.others??[])]){
    if(p.run||p.conflict||!p.fragments?.length)continue;
    for(const item of p.line){
      const rows=forItem(p.fragments,item);
      if(!rows.length)continue;
      const parts=sections(item.score),position=positionOf(rows,parts,item.score.tempo);
      const {index,tempo,last,conflicts}=position;
      if(!last||last.when>date||!parts[index])continue;
      const key=pieceKey(reference(item));
      const book=rows.filter(e=>e.kind==="book").at(-1);
      const played=at=>p.history.some(h=>h.at>at&&h.rows.some(r=>r.status==="full"&&pieceKey(r.ref)===key));
      const due=book?.when<=date&&!played(book.at);
      const target=item.score.tempo;
      const ready=parts.every(part=>achieved(rows,part,tempo).target);
      const joins=ready?transitions(item.score,parts):[];
      const bridge=joins.find(j=>!achieved(rows,j,tempo).target&&
        (j.ready||app.desk.kit.connected));
      const done=position.target===parts.length;
      const recent=rows.findLast(e=>e.kind==="win"&&e.tempo===target);
      const offer=done&&ready&&!bridge&&recent&&!played(recent.at)&&!book;
      const full=!conflicts.length&&(due||offer)&&playable(item.score,app)&&Math.ceil(item.score.seconds+2.4)<=budget;
      if(!full&&done&&!bridge&&!conflicts.length&&!due)continue;
      const part=!full&&!conflicts.length&&bridge?bridge:parts[index];
      const faster=ready&&!position.hold&&!bridge&&!conflicts.length&&tempo<target;
      const score=full?item.score:sectionScore(item.score,part,faster?Math.min(target,tempo+5):tempo);
      if(!playable(score,app)||Math.ceil(score.seconds+2.4)>budget)continue;
      choices.push({p,item,key,rows,position,part,score,due,full,conflict:!!conflicts.length});
    }
  }
  return choices.sort((a,b)=>Number(!!b.due)-Number(!!a.due)||b.position.last.at-a.position.last.at);
}
export function launchPart(app,state,next,task){
  if(state.id!=="concert:"+scope())return;
  if(!app.clock.active())app.clock.begin(task.minutes);
  app.repairIntent={programId:next.p.programId,fragment:next.key,full:next.full,previous:state.programId,
    owner:scope(),exercise:tag(next.part),tempo:next.score.tempo};
  app.openProgram=true;app.open("repertoire");
}
export function showPart(area,app,state,next,task,actions,replace,local,refresh){
  const {p,item,position,part,score,full,conflict}=next;
  const name=full?"Сыграть "+item.title+" целиком":part.bridge?"Соединить такты "+(part.first+1)+"–"+(part.last+1):"Продолжить с такта "+(part.first+1);
  const bpm=Math.round(createTimeMap(score).bpmAtBeat(score.start??0)*score.tempo/100);
  const mode=score.reading?"с нотами":"наизусть";
  node("small",area,full?"Сегодня · полный прогон":"Продолжить по частям","academyKicker");
  node("strong",area,item.title+" · "+(full?"целиком":rangeName(part.first,part.last).toLowerCase()));
  node("small",area,(full?"Обе руки":hands[part.hand])+" · "+mode+" · "+score.tempo+" % · цель "+item.score.tempo+" % · "+bpm+" уд/мин");
  node("small",area,p.name+" · "+durationText(Math.ceil(score.seconds+2.4))+" с отсчётом"+
    (p.dirty?" · ожидает отправки":""));
  if(conflict)node("small",area,"Устройства выбрали разные места. Выберите, откуда продолжить.");
  if(next.due&&!full)node("small",area,"Сегодня назначена вся пьеса. Проверьте MIDI и время занятия.");
  const positionDay=dayHere();
  const start=action(area,conflict?"Выбрать место":name,()=>{
    if(dayHere()!==positionDay){app.open("home");return;}
    start.disabled=true;
    launchPart(app,state,next,task);
  },"primaryButton dayStart");
  node("small",area,"Разобрано · "+position.done+" из "+position.marks.length+" · на цели "+position.target+
    (full?"":part.bridge?" · после переходов сыграйте пьесу целиком":part.first?" · дальше проверим переход":" · дальше следующий фрагмент"),"reviewNext");
  actions(task);
  const box=node("div",area,"","reviewTools");
  action(box,"Заменить шаг",replace);
  const later=action(box,"Отложить",async()=>{
    later.disabled=true;
    try{
      await local.change(state.id,current=>{
        if(state.id!=="concert:"+scope()||current?.run)return;
        const change=program=>{
          if(program.programId!==p.programId)return program;
          const rows=mergeFragments(forItem(program.fragments,item),next.rows);
          const sectionAtCursor=sections(item.score)[position.index];
          const e=makeEvent(item,rows,sectionAtCursor,"skip",position.index,position.tempo,position.hold,addDays(dayHere(),1));
          return {...program,fragments:mergeFragments(program.fragments,rows,[e]),dirty:program.linked||program.dirty};
        };
        return {...change(current),others:(current.others??[]).map(change)};
      });
      await refresh();
    }catch{app.notify("Перенос не сохранён. Проверьте память.");}
    finally{later.disabled=false;}
  });
  action(box,"Свободная игра",()=>app.prepare());
  return true;
}
