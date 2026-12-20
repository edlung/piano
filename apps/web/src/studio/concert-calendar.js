import {civilDay,addDays} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {duration} from "./daily-plan.js";
import {left,durationText} from "./practice-clock.js";
import {action,node} from "./elements.js";
import {recentGoal} from "./performance-goal.js";
import {entryTask} from "./entry-focus.js";
import {openIntent} from "./study-agenda.js";

export function scheduleFor(plan,today,seconds,budget,blocked=false){
  const date=plan?.goal?.date;
  const days=(Date.parse(date+"T12:00:00Z")-Date.parse(today+"T12:00:00Z"))/86400000;
  if(!Number.isInteger(days)||days>3000000)return null;
  const progress=recentGoal(plan),short=seconds>budget;
  const name=days===0?"Выступление сегодня":days===1?
    "Выступление завтра":"До выступления · "+days+" дн.";
  if(days<0)return {days,name:"Дата выступления прошла",items:[],kind:"later"};
  const first=progress.wins.at(-1);
  const same=first&&first.day===today;
  function goal(d){
    const n=days-d;
    if(n===0)return ["stage","Лёгкая разминка и выступление"];
    if(!d&&blocked)return ["entry","Восстановить трудный вход"];
    if(n===1)return ["stage","Генеральная репетиция"];
    if(!d&&same&&!progress.confirmed)return ["short","Лёгкий повтор · подтверждение в другой день"];
    if(!d&&first&&!same&&!progress.confirmed)return ["whole","Подтвердить целиком"];
    if(n<=3||!d&&progress.confirmed)return ["whole","Проверка целиком"];
    return d%2?["whole","Проверить в пьесе"]:["short","Соединить части"];
  }
  const items=[...new Set([0,1,2,days-2,days-1,days].filter(i=>i>=0&&i<=days))].sort((a,b)=>a-b)
    .map(d=>{
      const [kind,text]=goal(d);
      return {date:addDays(today,d),kind,text};
    });
  return {name,days,items,short,kind:short?"short":items[0].kind};
}
export function concertCalendar(box,app,book){
  const plan=book.practice20;
  if(!plan?.goal?.date||!plan.control)return;
  const {doc}=app;
  const count=doc.barCount(),clock=app.clock.active();
  const budget=clock?left(clock):(app.day.minutes()||10)*60;
  const seconds=duration(doc,{first:0,last:count-1,tempo:book.config.tempo,lead:true});
  const day=civilDay(new Date(),diaryZone());
  const focus=entryTask(book,count,day);
  const schedule=scheduleFor(plan,day,seconds,budget,!!focus);
  if(!schedule)return;
  const pane=node("details",box,"","concert21 prepDates");
  node("summary",pane,schedule.name);
  if(schedule.days<0){node("p",pane,"Задайте новую дату или оставьте цель без срока.");return;}
  const progress=recentGoal(plan);
  node("p",pane,"Полный проход · "+durationText(seconds)+" · в занятии "+durationText(budget));
  if(!progress.confirmed)node("small",pane,progress.wins.length?"Нужно подтверждение в другой день.":"Полный контроль ещё не пройден.");
  for(const item of schedule.items){
    const row=node("div",pane,"","prepDate");
    node("strong",row,item.date===day?"Сегодня":item.date.slice(-5).split("-").reverse().join("."));
    node("span",row,item.text);
  }
  if(schedule.short)node("small",pane,"Проход длиннее занятия. Начните с фразы или выделите отдельное время.");
  if(schedule.kind==="short"&&!focus)action(pane,"К короткой фразе",()=>openIntent(app,{journey:plan.control,auto:true,short:true}));
  if(schedule.kind==="whole")action(pane,"К полному контролю",()=>openIntent(app,{journey:plan.control,auto:true}));
  action(pane,"Открыть программу",()=>{app.openProgram=true;app.open("repertoire");});
}
