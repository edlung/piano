import {node,action} from "./elements.js";
import {dayHere,forItem} from "./fragment-events.js";
import {reference,pieceKey} from "./programme-events.js";
import {civilDay} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {playable} from "./stage-keys.js";
import {durationText} from "./practice-clock.js";

export function retentionStats(all,now){
  const closed=all.filter(r=>!r.reading&&r.deadline<now);
  const checked=closed.filter(r=>r.run&&!r.disputed);
  return {total:closed.length,checked:checked.length,clean:checked.filter(r=>r.independent).length,
    uncertain:closed.filter(r=>r.disputed).length};
}
export function retentionPanel(parent,state,all,app,tools,budget){
  const now=Date.now(),zone=diaryZone();
  const time=new Intl.DateTimeFormat("ru-RU",{timeZone:zone||undefined,day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
  const card=node("section",parent,"","recallWindow");
  const pendingCount=all.filter(r=>r.waiting).length;
  node("strong",card,pendingCount?"На следующем занятии":"Проверка через сутки");
  if(pendingCount)node("small",card,"Сыграйте пьесу через сутки после повтора, в течение семи дней с момента тренировки.");
  else{
    const confirmed=all.filter(r=>r.independent).length;
    node("small",card,confirmed?"Самостоятельно · "+confirmed+" из "+all.length:"Итоги доступны в списке переходов.");
  }
  const stats=retentionStats(all,now);
  if(stats.total){
    node("small",card,"Закреплено наизусть · "+stats.clean+" из "+stats.total);
    node("small",card,"Проверено · "+stats.checked+" из "+stats.total+(stats.checked?" · самостоятельно "+stats.clean+" из "+stats.checked:"")+
      " · спорных "+stats.uncertain);
  }
  const list=node("details",card);
  node("summary",list,"Все переходы · "+all.length);
  const pending=new Map();
  for(const goal of all){
    const item=[state,...(state.others??[])].flatMap(p=>p.line).find(i=>pieceKey(reference(i))===goal.key);
    const verdict=goal.disputed?"нужно уточнить":goal.waiting?"ожидает":!goal.run?"пропущен срок":
      !goal.clear?"ошибка":goal.helped?"с помощью":goal.reading?"с нотами":"самостоятельно";
    node("small",list,(item?.title??"Пьеса")+" · "+goal.last+" → "+(goal.last+1)+" · "+verdict+
      " · с "+time.format(goal.dueAt)+" до "+time.format(goal.deadline));
    if(goal.waiting&&item&&state.line.includes(item)){
      const group=pending.get(goal.key)??{item,goals:[]};
      group.goals.push(goal);pending.set(goal.key,group);
    }
  }
  for(const {item,goals} of pending.values()){
    const first=goals.sort((a,b)=>a.deadline-b.deadline)[0];
    const ready=playable(item.score,app),seconds=Math.ceil(item.score.seconds+2.4);
    const at=forItem(state.fragments,item).findLast(e=>e.kind==="book"&&e.at>=first.at);
    const label=node("div",card,"","wholeItem");
    node("b",label,item.title+" · "+goals.map(g=>g.last+" → "+(g.last+1)).join(", "));
    node("small",label,"Ближайшая проверка с "+time.format(first.dueAt)+" до "+time.format(first.deadline)+
      " · "+durationText(seconds)+" с отсчётом"+(ready?"":" · нужен MIDI")+(seconds>budget?" · сверх времени":""));
    const start=action(label,now<first.dueAt?"Репетировать сейчас":"Проверить целиком",()=>tools.whole(item,"parts"));
    start.disabled=!ready;
    const date=/** @type {HTMLInputElement} */(node("input",node("label",label,"День проверки","wholeDate")));
    date.type="date";date.min=[dayHere(),civilDay(new Date(first.dueAt),zone)].sort().at(-1);
    date.max=civilDay(new Date(first.deadline),zone);
    date.value=at?.when>=date.min&&at.when<=date.max?at.when:date.min;
    if(at)node("small",label,"В «Моём дне» · "+at.when);
    const save=action(label,at?"Перенести проверку":"Назначить проверку",async()=>{
      if(!date.value||!date.reportValidity())return;
      save.disabled=true;
      try{await tools.schedule(item,date.value);}finally{save.disabled=false;}
    });
  }
}
