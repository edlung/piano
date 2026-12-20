import {retentionPanel} from "./retention.js";
import {fragmentChecks,fragmentStats,jointChecks,fullRuns,weekLength,oneDay} from "./fragment-week.js";
import {historyOf,pieceKey,refAt,reference,stepsOf} from "./programme-events.js";
import {progress} from "./review-progress.js";
import {civilDay} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {durationText} from "./practice-clock.js";
import {action,node} from "./elements.js";
import {playable} from "./stage-keys.js";

const week=weekLength;
export const programmes=state=>[state,...(state.others??[])];
const keyOf=(id,slot,bar)=>id+"/"+slot+"/"+bar;
export function stepIndex(steps){
  const groups=new Map();
  for(const e of steps??[]){
    const key=keyOf(e.id,e.slot,e.bar);
    const group=groups.get(key)??[];
    group.push(e);groups.set(key,group);
  }
  return groups;
}

// A full recital can belong to another programme, but must have the same
// edition, target speed and reading mode. Never count a rehearsal fragment.
export function followUp(state,now=Date.now()){
  const local=programmes(state);
  const lists=[...local,...(state.catalogue??[])];
  const history=historyOf(...lists.map(s=>s.history));
  const index=stepIndex(stepsOf(...lists.map(s=>s.steps)));
  const byKey=fullRuns(state),places=new Map(),hints=new Map();
  for(const run of history)for(const [slot,row] of run.rows.entries()){
    const ref=refAt(run,slot),key=pieceKey(ref);
    if(!key)continue;
    for(const {bar} of row.issues??[]){
      const id=keyOf(run.id,slot,bar),events=index.get(id);
      if(!events?.length)continue;
      const place=key+"/"+bar;
      const help=hints.get(place)??[];
      for(const e of events)if(e.result==="hint"||e.proof?.assisted)help.push(e.at);
      hints.set(place,help);
      const work=progress(events,run.id,slot,bar);
      if(!work.trainedAt)continue;
      const tasks=places.get(place)??[];
      tasks.push({id,bar,ref,key,title:row.title??ref.title,at:work.trainedAt,work});
      places.set(place,tasks);
    }
  }
  fragmentChecks(lists,places,hints);
  const results=[];
  let checked=0,clean=0,unverified=0,independent=0,recalls=0,expired=0;
  for(const [place,tasks] of places){
    let previousEnd=-Infinity;
    tasks.sort((a,b)=>a.at-b.at);
    let previous=null;
    for(const [i,task] of tasks.entries()){
      const {key,at,bar,work,ref}=task;
      if(at<=previousEnd)continue;
      const all=byKey.get(key)??[];
      // A late recital following another qualifying practice belongs to
      // the new cycle. Never attach it to two cycles of the same bar.
      const next=tasks.slice(i+1).find(t=>t.at>at+week);
      const candidates=all.filter(x=>x.run.at>at&&(!next||x.run.at<next.at));
      const helpTimes=hints.get(place)??[];
      const counts=new Map();
      for(const {run} of candidates)counts.set(run.at,(counts.get(run.at)??0)+1);
      const simultaneous=t=>helpTimes.includes(t)||counts.get(t)>1;
      const first=candidates.findLast(x=>!simultaneous(x.run.at))??candidates.at(-1);
      const deadline=at+week,late=!!first&&first.run.at>deadline;
      previousEnd=Math.min(deadline,first?.run.at??Infinity);
      const ambiguity=first?simultaneous(first.run.at):all.some(x=>x.run.at===at);
      const helped=(hints.get(place)??[]).some(t=>t>=at&&t<=(first?.run.at??now));
      const uncertain=ambiguity||work.conflict||work.legacy||
        !!first&&(hints.get(place)??[]).some(t=>t===first.run.at);
      const clear=!!first&&!first.row.issues?.some(e=>e.bar===bar);
      const memory=ref.reading===false&&!uncertain;
      const waiting=!first&&now<=deadline;
      if(first&&!late){
        checked++;if(clear)clean++;
        if(memory){recalls++;if(clear&&!helped)independent++;}
      }else if(!waiting)expired++;
      if(uncertain)unverified++;
      const label=waiting?"Ещё есть время":!first?"Срок прошёл":(late?"Сыграно позже · ":"")+
        (uncertain?"Нужна новая проверка":helped?"С подсказкой":!clear?"Ошибка вернулась":memory?"Самостоятельно":"Получилось с нотами");
      if(previous)previous.past=true;
      previous={...task,label,run:first?.run.id,clear,helped,memory,deadline,waiting,late,uncertain,past:false};
      results.push(previous);
    }
  }
  return {retention:jointChecks(lists,byKey,hints,now,oneDay),joints:jointChecks(lists,byKey,hints,now),trained:results.length,checked,clean,results,unverified,independent,recalls,expired};
}

export function pendingWholes(state,day){
  const tasks=followUp(state).results;
  const pending=[];
  for(const p of programmes(state)){
    if(p.run||p.conflict)continue;
    for(const t of tasks){
      const date=p.bookings?.[t.id];
      if(!date||date>day||t.past||t.run||pending.some(x=>x.task.key===t.key))continue;
      const piece=[...p.line,...(p.frozen??[])].find(a=>pieceKey(reference(a))===t.key);
      if(piece)pending.push({piece,task:t,program:p});
    }
  }
  return pending.sort((a,b)=>a.task.deadline-b.task.deadline);
}

export function weekPanel(parent,state,week,app,tools,budget){
  if(!week.trained&&!week.joints.length)return;
  const box=node("section",parent,"","wholeWeek");
  node("strong",box,"Проверка в пьесе · 7 дней");
  const latest=week.results.filter(t=>!t.past);
  if(latest.length)node("small",box,"Проверено в срок · "+latest.filter(t=>t.run&&!t.late).length+" из "+latest.length);
  const past=week.results.filter(t=>t.past);
  if(past.length)node("small",box,"Предыдущие проверки · "+past.filter(t=>t.run&&!t.late).length+" из "+past.length);
  if(week.recalls)node("small",box,"Самостоятельно наизусть · "+week.independent+" из "+week.recalls);
  if(week.expired)node("small",box,"Пропущен срок · "+week.expired);
  const parts=fragmentStats(latest.filter(t=>t.fromParts),state,app);
  if(parts.total){
    node("small",box,"После разбора по частям · проверено "+parts.checked+" из "+parts.total+
      (parts.memory?" · самостоятельно "+parts.independent+" из "+parts.memory:""));
    if(parts.count)node("small",box,"Переходы в целевом темпе без полного прогона · "+parts.joined+" из "+parts.count);
    if(parts.midi)node("small",box,"Для полной проверки нужен MIDI · "+parts.midi);
  }
  if(week.joints.length){
    retentionPanel(box,state,week.retention,app,tools,budget);
    const joints=node("details",box,"","jointWeek");
    joints.open=false;
    const checked=week.joints.filter(t=>t.run&&!t.disputed);
    const success=checked.filter(t=>t.independent);
    const memory=checked.filter(t=>!t.reading);
    node("summary",joints,"Вместе → в пьесе · проверено "+checked.length+" из "+week.joints.length);
    node("small",joints,"Первый полный прогон, включая репетицию сразу после упражнения.");
    if(memory.length)node("small",joints,"Самостоятельно наизусть · "+success.length+" из "+memory.length);
    const pending=week.joints.filter(t=>t.waiting&&!t.disputed);
    const disputed=week.joints.filter(t=>t.disputed);
    if(pending.length)node("small",joints,"Ждут полного прогона · "+pending.length);
    if(disputed.length)node("small",joints,"Нужна повторная проверка · "+disputed.length);
    const deadline=new Intl.DateTimeFormat("ru-RU",{timeZone:diaryZone()||undefined,day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
    for(const goal of week.joints){
      const piece=programmes(state).flatMap(p=>p.line??[]).find(a=>pieceKey(reference(a))===goal.key);
      const verdict=goal.disputed?"недостаточно данных":goal.waiting?"ожидает":!goal.run?"срок прошёл":
        !goal.clear?"ошибка":goal.helped?"с помощью":goal.reading?"с нотами":"самостоятельно";
      node("small",joints,(piece?piece.title+" · ":"")+goal.last+" → "+(goal.last+1)+" · "+verdict+" · до "+deadline.format(goal.deadline));
    }
    const closed=week.joints.filter(t=>t.deadline<Date.now()&&!t.reading&&!t.disputed);
    if(closed.length)node("small",joints,"Завершённые проверки наизусть · самостоятельно "+closed.filter(t=>t.independent).length+
      " из "+closed.length+" · дошли до прогона "+closed.filter(t=>t.run).length+" из "+closed.length);
  }
  if(!week.results.length)return;
  const closed=week.results.filter(t=>t.deadline<Date.now());
  if(closed.length){
    const onTime=closed.filter(t=>t.run&&!t.late);
    const fromMemory=onTime.filter(t=>t.memory);
    node("small",box,"За завершённые недели · проверено "+onTime.length+" из "+closed.length+
      (fromMemory.length?" · без помощи наизусть "+fromMemory.filter(t=>t.clear&&!t.helped).length+" из "+fromMemory.length:""));
  }
  if(week.unverified)node("small",box,"Нужно уточнить результат · "+week.unverified);
  const zone=diaryZone(),today=civilDay(new Date(),zone);
  const fmt=new Intl.DateTimeFormat("ru-RU",{timeZone:zone||undefined,day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
  const list=week.results.slice().sort((a,b)=>Number(b.waiting)-Number(a.waiting)||b.at-a.at);
  const other=node("details",box);
  node("summary",other,"Все места · "+list.length);
  const seen=new Set();
  let main=false;
  for(const t of list){
    const piece=[...state.line,...(state.frozen??[])].find(a=>pieceKey(reference(a))===t.key);
    const active=piece&&!t.past&&(!t.run||t.late||t.uncertain)&&!seen.has(t.key);
    const pane=node("div",active&&!main?box:other,"","wholeItem");
    node("small",pane,t.title+" · такт "+(t.bar+1)+" · "+t.label);
    node("small",pane,"Начало · "+fmt.format(t.at)+(t.waiting?"":" · срок до "+fmt.format(t.deadline)));
    if(t.waiting)node("small",pane,"До "+fmt.format(t.deadline)+" · нужен полный прогон");
    if(t.late)node("small",pane,"Результат после срока сохранён отдельно. Проверьте ещё раз на следующем занятии.");
    if(!active)continue;
    main=true;seen.add(t.key);
    const seconds=Math.ceil(piece.score.seconds+2.4);
    const available=playable(piece.score,app);
    const button=action(pane,"Сыграть "+piece.title+" целиком",()=>tools.whole(piece,t.id),"primaryButton wholeStart");
    button.disabled=!available;
    if(tools.wholeIntent===t.id)queueMicrotask(()=>{if(button.isConnected)button.click();});
    node("small",pane,durationText(seconds)+" с отсчётом · "+piece.score.tempo+" %"+
      (piece.score.reading?" · с нотами":" · наизусть")+(available?(seconds>budget?" · вне занятия":""):" · требуется MIDI"));
    if(t.run||t.fromParts)continue;
    const label=node("label",pane,"Назначить полный прогон","wholeDate");
    const date=/** @type {HTMLInputElement} */(node("input",label));
    date.type="date";date.min=today;
    if(t.waiting)date.max=civilDay(new Date(t.deadline),zone);
    date.value=state.bookings?.[t.id]||today;
    if(state.bookings?.[t.id])node("small",pane,"В «Моём дне» · "+date.value);
    action(pane,state.bookings?.[t.id]?"Перенести прогон":"Запланировать прогон",()=>{
      if(date.value&&date.reportValidity())tools.book(t.id,date.value);
    });
  }
  if(!main)other.open=true;
  else if(other.children.length<=1)other.remove();
  else {other.querySelector("summary").textContent="Остальные места · "+(other.children.length-1);box.append(other);}
}
