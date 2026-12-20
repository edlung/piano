import {satisfied} from "./performance-goal.js";
import {journeys,stepRange,stages} from "./journey-plan.js";
import {sessionCursor,diaryZone} from "./diary.js";
import {civilDay,addDays,statusFor,cadence,intervals} from "./review-calendar.js";
import {remaining} from "./daily-plan.js";
import {action,node,rangeName} from "./elements.js";
import {readRange,preferences,saveBook,setBook} from "./piano-book.js";

export const stepTitle={right:"Мелодия",left:"Бас",both:"Обе руки",memory:"Наизусть",done:"Урок пройден"};
export function nextDate(from=new Date()){
  return addDays(civilDay(from,diaryZone()),1);
}
export function assignments(book,count){
  if(!Array.isArray(book?.assignments))return [];
  return book.assignments.filter(t=>readRange(t,count)&&typeof t.id==="string"&&typeof t.key==="string"&&
    typeof t.title==="string"&&/^\d{4}-\d\d-\d\d$/.test(t.due)&&Object.hasOwn(stepTitle,t.step)&&
    [0,1,2].includes(t.level)&&typeof t.mode==="string"&&Number.isInteger(t.span)&&t.span>=5&&t.span<=12&&
    Number.isInteger(t.tempo)&&t.tempo>=40&&t.tempo<=120&&Array.isArray(t.notes)&&t.notes.length>0&&
    t.notes.length<=3072&&t.source===book.source).slice(0,64);
}
export function dueSummary(book){
  const rows=assignments(book,Infinity).sort((a,b)=>a.due.localeCompare(b.due));
  const first=rows[0];
  return first?{due:first.due,id:first.id,first:first.first,last:first.last,tempo:first.tempo}:null;
}
export function savedNotes(task,bars){
  const a=bars[task.first]?.a,b=bars[task.last]?.b;
  if(!(a<b))return [];
  const result=[];
  for(const row of task.notes){
    if(!Array.isArray(row)||row.length!==5||!row.every(Number.isFinite))return [];
    const [pitch,startBeat,durationBeats,velocity,side]=row;
    if(!Number.isInteger(pitch)||pitch<21||pitch>108||startBeat<a||startBeat>=b||durationBeats<=0||
       durationBeats>4096||velocity<1||velocity>127||![1,2].includes(side))return [];
    result.push({pitch,startBeat,durationBeats,velocity,hand:side===1?"right":"left",id:"assigned-"+result.length});
  }
  return result;
}
export function pinFor(book,plan,version,bars,title=""){
  const {first,last,key,step,tempo}=plan;
  const {source,mode,span,level,config}=book;
  const notes=version.notes.filter(n=>n.startBeat>=bars[first].a&&n.startBeat<bars[last].b);
  if(notes.length>3072||!notes.length)return null;
  const tag=book.tags?.find(x=>x.first===first&&x.last===last);
  return {source,mode,span,level,config,first,last,key,tempo,step,started:!!plan.started,title:tag?.title??title,
    notes:notes.map(n=>[n.pitch,n.startBeat,n.durationBeats,n.velocity??72,n.hand==="right"?1:2])};
}
export function schedulePin(book,pin,day,oldId=null){
  if(!pin)return null;
  const list=assignments(book,Infinity);
  const prior=list.find(t=>oldId?t.id===oldId:t.key===pin.key);
  if(list.length>=64&&!prior)return null;
  const item={...(prior?.key===pin.key?prior:{}),...pin,id:prior?.id??crypto.randomUUID(),due:day,manual:true};
  return {...book,tomorrow:null,assignments:[...list.filter(t=>t.id!==item.id&&t.key!==item.key),item]};
}
export function openIntent(app,request){
  app.pianoIntent=request;
  app.open("arrange");
}
export function useIntent(app,session,count,scores){
  const intent=app.pianoIntent;
  app.pianoIntent=null;
  const task=intent?.task??intent?.journey;
  if(task?.source===session.source&&readRange(task,count)&&Object.hasOwn(scores,task.mode)){
    const same=task.mode===session.mode&&task.level===session.level&&task.span===session.span;
    const config=intent.task&&same?session.config:preferences(task.config,count);
    Object.assign(session,{mode:task.mode,level:task.level,span:task.span,first:task.first,last:task.last,at:0,
      config:{...config,tempo:task.tempo}});
  }
  if(Number.isInteger(intent?.repair)&&intent.repair>=0&&intent.repair<count){
    Object.assign(session,{first:intent.repair,last:intent.repair,at:0});
  }
  return intent??{};
}
export function agenda(head,app,book,today){
  const {doc}=app;
  const count=doc.barCount();
  const tasks=assignments(book,count).sort((a,b)=>a.due.localeCompare(b.due));
  const date=civilDay(today,diaryZone());
  const container=node("section",head,"","repeatAgenda");
  function apply(changes){
    const latest=doc.provenance?.piano17;
    if(latest!==book){app.open("home");app.notify("План изменился на другом устройстве. Проверьте новые даты.");return;}
    setBook(doc,{...book,...changes});saveBook(app);app.open("home");
  }
  if(book.tomorrow){
    node("small",container,"Повтор из 1.7 · проверьте такты. Старое выделение могло измениться.");
    action(container,"Уточнить такты повтора",()=>openIntent(app,{legacy:true}));
    action(container,"Убрать старое напоминание",()=>apply({tomorrow:null}));
  }
  const upcoming=tasks.filter(t=>t.due>date);
  const tomorrow=nextDate(today);
  const later=node("details",container,"","futureReviews");
  later.hidden=!upcoming.length;
  const due=tasks.length-upcoming.length;
  const countLabel=node("small",container,"Фразы к повтору сегодня · "+due);
  container.prepend(countLabel);
  node("summary",later,(upcoming.every(t=>t.due===tomorrow)?"Завтра":"Запланировано")+" · "+upcoming.length);
  for(const t of tasks){
    const tile=node("div",t.due>date?later:container,"","assignmentTile");
    const when=t.due<=date?"Пора повторить":t.due===tomorrow?"Повтор на завтра":"Повтор "+t.due;
    action(tile,when+" · "+rangeName(t.first,t.last),()=>openIntent(app,{task:t}));
    const name=t.title?t.title+" · ":"";
    node("small",tile,(t.anchor?"Опора · ":"")+statusFor(t,date)+" · "+name+(t.step==="done"?"Повтор пройденного":stepTitle[t.step])+" · "+t.tempo+" %");
    if(t.finished===date)node("small",tile,"Сегодня выполнено · следующий повтор "+t.due);
    const edit=node("details",tile);
    node("summary",edit,"Перенести или убрать");
    const field=/** @type {HTMLInputElement} */(node("input",edit));
    field.type="date";field.value=t.due;
    field.setAttribute("aria-label","День повтора "+rangeName(t.first,t.last));
    action(edit,"Перенести",()=>{
      if(field.value)apply({assignments:tasks.map(x=>x.id===t.id?{...x,due:field.value,manual:true,working:false}:x)});
    });
    for(const n of [1,3,7])action(edit,"Через "+n+(n===1?" день":n===3?" дня":" дней"),()=>
      apply({assignments:tasks.map(x=>x.id===t.id?{...x,due:addDays(date,n),manual:true,working:false}:x)}));
    const label=node("label",edit,"Интервалы после успешной игры, в днях");
    const scheme=/** @type {HTMLSelectElement} */(node("select",label));
    for(const [id,days] of Object.entries(intervals))scheme.add(new Option(days.join(" → "),id));
    scheme.value=cadence(t);
    const summary=node("small",edit,"Текущая дата сохранится. Последний интервал повторяется.");
    summary.setAttribute("role","status");
    action(edit,"Применить интервалы",()=>{
      if(scheme.value===cadence(t)){summary.textContent="Эти интервалы уже выбраны.";return;}
      apply({assignments:tasks.map(x=>x.id===t.id?{...x,cadence:scheme.value}:x)});
    });
    action(edit,"Убрать из плана",()=>apply({assignments:tasks.filter(x=>x.id!==t.id)}));
  }
  container.append(later);
  if(!tasks.length&&!book.tomorrow)container.remove();
  const cursor=sessionCursor();
  const left=cursor&&!cursor.closed?remaining(cursor):Infinity;
  const routes=journeys(book,count).filter(t=>!satisfied(book,t,count)).sort((a,b)=>b.at-a.at);
  for(const journey of routes.slice(0,3)){
    const {first,last}=stepRange(journey,count);
    const seconds=i=>doc.timeMap.beatToSeconds(doc.beatAtBarIndex(i));
    const long=(seconds(last+1)-seconds(first))*100/journey.tempo>left;
    if(long)node("small",head,"Осталось "+Math.ceil(left/60)+" мин. Этот проход займёт больше времени.");
    action(head,(long?"Начать вручную · ":"Продолжить · ")+stages[journey.stage]+" · "+rangeName(first,last)+
      " · "+journey.tempo+" %",()=>openIntent(app,{journey}));
  }
  const name=book.courses?.length?"Продолжить урок":"Моя аранжировка";
  action(head,name+" · "+rangeName(book.first,book.last),()=>app.open("arrange"));
}

export function pinControls(parent,app,intent,session,bars,listen,commit,start){
  const block=node("section",parent,"","pinActions");
  const buttons=node("div",block,"","pianoButtons");
  const note=node("small",block);note.setAttribute("role","status");
  const task=intent.task;
  const old=task?savedNotes(task,bars):[];
  let plan,v;
  const add=action(buttons,"На завтра",()=>{
    if(!commit())return;
    const book=app.doc.provenance.piano17;
    const pin=pinFor(book,plan,v,bars);
    const replace=task?.first===plan.first&&task?.last===plan.last;
    const next=schedulePin(book,pin,intent.legacy&&book.tomorrow?book.tomorrow:nextDate(),replace?task.id:null);
    if(!next){note.textContent="Выберите короче фразу или освободите место в плане.";return;}
    setBook(app.doc,next);saveBook(app);app.open("home");
  });
  const anchor=action(buttons,"Опора наизусть",()=>{
    if(!commit())return;
    const b=app.doc.provenance.piano17;
    const pin=pinFor(b,plan,v,bars);
    const next=pin&&schedulePin(b,{...pin,step:"memory",anchor:true,started:true},nextDate());
    if(!next){note.hidden=false;note.textContent="Выберите короткий отрывок с нотами и проверьте место в плане.";return;}
    setBook(app.doc,next);saveBook(app);app.open("home");
  });
  anchor.title="Завтра начать с выбранного места без показа нот";
  const hear=action(buttons,"Послушать прежнюю",()=>listen.phrase(hear,old,task.first,task.last,task.tempo/100));
  hear.setAttribute("aria-pressed","false");
  const launch=action(buttons,"Заниматься по прежней",()=>start(task,old));
  return (data,version,locked)=>{
    plan=data;v=version;
    const same=task&&task.first===plan.first&&task.last===plan.last;
    const changed=same&&task.key!==data.key;
    hear.hidden=launch.hidden=!changed||!old.length;
    anchor.disabled=add.disabled=launch.disabled=hear.disabled=locked;
    add.textContent=intent.legacy?"Подтвердить такты повтора":changed?"Заменить задание новой версией":"На завтра";
    note.textContent=intent.legacy?"Проверьте выделение из 1.7 и подтвердите такты.":changed?
      "В этой фразе изменились ноты. Сравните с заданием. Кнопка «Послушать» играет текущую версию.":"";
    note.hidden=!note.textContent;
  };
}
