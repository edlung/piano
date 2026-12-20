import {legacyProgress,sectionScore,sections} from "./keyboard-route.js";
import {bridges,duration,restorePart,shorter,phrases} from "./continuity.js";
import {fullRuns} from "./fragment-week.js";
import {variant} from "./fragment-events.js";
import {transitions} from "./fragment-joins.js";
import {achieved,tag,dayHere,forItem,makeEvent,mergeFragments,positionOf} from "./fragment-events.js";
import {pieceKey,reference} from "./programme-events.js";
import {addDays} from "./review-calendar.js";
import {durationText,left} from "./practice-clock.js";
import {action,hands,node,rangeName} from "./elements.js";
import {scope} from "./import-cache.js";
import {createTimeMap} from "../musical-time.js";
import {playable} from "./stage-keys.js";

const taskBudget=(app,task)=>app.clock.active()?left(app.clock.active()):task.minutes*60;
export async function prepareDay(state,owner){
  return state?legacyProgress(state,owner):null;
}
export function unfinished(state,app,date,budget){
  const choices=[],history=fullRuns(state);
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
      const runs=history.get(key)??[];
      const played=at=>runs.some(h=>h.run.at>at);
      const due=book?.when<=date&&!played(book.at);
      const target=item.score.tempo;
      const ready=parts.every(part=>achieved(rows,part,tempo).target);
      const joins=transitions(item.score,parts);
      const resume=restorePart(item.score,parts,joins,last);
      const done=position.target===parts.length;
      const recent=rows.findLast(e=>e.kind==="win"&&e.tempo===target);
      if(!conflicts.length&&!due&&!resume&&done&&recent&&played(recent.at))continue;
      const available=p=>p.ready||app.desk.kit.connected;
      const bridge=ready&&joins.find(j=>!achieved(rows,j,tempo).target&&available(j));
      const joint=ready&&bridges(item.score,joins,rows,tempo,runs).find(j=>!j.joint&&available(j.part));
      const canPlay=playable(item.score,app);
      const canFinish=canPlay&&duration(item.score)<=budget;
      const manual=resume&&available(resume);
      const offer=done&&ready&&!bridge&&recent&&!played(recent.at)&&(!book||book.at<recent.at);
      const roomForBoth=joint&&duration(sectionScore(item.score,joint.part,tempo))+duration(item.score)<=budget;
      const full=!conflicts.length&&!manual&&canFinish&&(due||offer&&!roomForBoth);
      if(!conflicts.length&&!resume&&!due&&!full&&!bridge&&done&&(!offer||!canPlay&&!joint)&&book?.when>date)continue;
      let part=manual?resume:bridge||joint?.part||parts[index];
      let reason=manual&&item.notice?item.notice:manual?"Последнее выбранное упражнение. Начнём с отсчёта.":resume?"Место сохранено для MIDI.":
        part===joint?.part?joint.reason:!canPlay&&done?"Для общей проверки подключите MIDI. Пока можно закрепить партию.":"";
      if(!full&&done&&!manual&&!bridge&&!joint&&!canPlay&&joins.length){
        const focus=joins.at(-1);
        part=phrases(item.score,focus,app).find(p=>p.last-p.first>1&&available(p)&&!achieved(rows,p,tempo).target)??focus;
      }
      const faster=!manual&&!done&&ready&&!position.hold&&!bridge&&!conflicts.length&&tempo<target;
      let score=full?item.score:sectionScore(item.score,part,faster?Math.min(target,tempo+5):tempo);
      if(!full&&(!playable(score,app)||duration(score)>budget||offer&&canPlay&&!canFinish)){
        const brief=shorter(item.score,[part,...joins,...parts],app,tempo,budget);
        if(!brief)continue;
        part=brief.part;score=brief.score;
        reason=duration(score)>budget?"Продолжите здесь завтра или сыграйте сверх времени.":"С отсчётом успеем сыграть короткий фрагмент.";
      }
      choices.push({p,item,key,rows,position,part,score,due,full,reason,canPlay,conflict:!!conflicts.length});
    }
  }
  return choices.sort((a,b)=>Number(!!b.due)-Number(!!a.due)||b.position.last.at-a.position.last.at);
}
export function launchPart(app,state,next,task){
  if(state.id!=="concert:"+scope())return;
  if(!app.clock.active())app.clock.begin(task.minutes);
  app.repairIntent={programId:next.p.programId,fragment:next.key,full:next.full,previous:state.programId,
    owner:scope(),exercise:tag(next.part),tempo:next.score.tempo,range:{first:next.part.first,last:next.part.last,hand:next.part.hand,mode:variant(next.part),anchor:next.part.anchor}};
  app.openProgram=true;app.open("repertoire");
}
export function showPart(area,app,state,next,task,actions,replace,local,refresh){
  const {p,item,position,part,score,full,conflict}=next;
  const name=full?"Сыграть "+item.title+" целиком":part.bridge?(part.first===position.last.first&&position.last.bridge?"Продолжить переход ":"Соединить такты ")+(part.first+1)+" → "+(part.last+1):
    part.mode==="flow"?"Играть дальше":part.mode==="chain"?"Сыграть фразу":"Продолжить с такта "+(part.first+1);
  const bpm=Math.round(createTimeMap(score).bpmAtBeat(score.start??0)*score.tempo/100);
  const mode=score.reading?"с нотами":"наизусть";
  node("small",area,full?"Сегодня · полный прогон":"Продолжить по частям","academyKicker");
  node("strong",area,item.title+" · "+(full?"целиком":rangeName(part.first,part.last).toLowerCase()));
  node("small",area,(full?"Обе руки":hands[part.hand])+" · "+mode+" · "+score.tempo+" % · цель "+item.score.tempo+" % · "+bpm+" уд/мин");
  node("small",area,p.name+" · "+durationText(Math.ceil(score.seconds+2.4))+" с отсчётом"+
    (p.dirty?" · ожидает отправки":""));
  if(next.reason&&!conflict&&!full)node("small",area,next.reason);
  if(conflict)node("small",area,"Устройства выбрали разные места. Выберите, откуда продолжить.");
  if(next.due&&!full&&!next.reason)node("small",area,"Сегодня назначена вся пьеса. Проверьте MIDI и время занятия.");
  const positionDay=dayHere();
  const start=action(area,conflict?"Выбрать место":duration(score)>taskBudget(app,task)?"Сыграть сверх времени":name,()=>{
    if(dayHere()!==positionDay){app.open("home");return;}
    start.disabled=true;
    launchPart(app,state,next,task);
  },"primaryButton dayStart");
  node("small",area,"Разобрано · "+position.done+" из "+position.marks.length+" · на цели "+position.target+
    (full?"":part.bridge?" · затем обеими руками":part.first?" · дальше проверим переход":" · дальше следующий фрагмент"),"reviewNext");
  actions(task);
  const box=node("div",area,"","reviewTools");
  if(!conflict&&!full&&next.canPlay)action(box,"Сразу целиком"+(duration(item.score)>taskBudget(app,task)?" · сверх времени":""),
    ()=>launchPart(app,state,{...next,full:true,score:item.score},task));
  action(box,"Заменить шаг",replace);
  const later=action(box,"Отложить",async()=>{
    later.disabled=true;
    try{
      await local.change(state.id,current=>{
        if(state.id!=="concert:"+scope()||current?.run)return;
        const change=program=>{
          if(program.programId!==p.programId)return program;
          const rows=mergeFragments(forItem(program.fragments,item),next.rows);
          const sectionAtCursor=full?sections(item.score)[position.index]:part;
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
