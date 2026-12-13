import {loadHistory} from "../practice-history.js";
import {scope} from "./import-cache.js";
import {overview,fetchOverview,zoneOf,eventsFor,unionEvents} from "./journal.js";
import {action,node} from "./elements.js";
import {diaryEvents,diaryZone,syncDiary,diaryStatus,watchDiary} from "./diary.js";
import {learner} from "./learner.js";

const day=86400000;
function mean(list) {
  return list.length?Math.round(list.reduce((s,n)=>s+n,0)/list.length):null;
}
const percent=x=>x==null?"—":x+" %";
function duration(s) {
  if(s<60) return Math.round(s)+" с";
  const m=Math.floor(s/60);
  return m<60?m+" мин":Math.floor(m/60)+" ч "+(m%60)+" мин";
}
function label(date) {
  return new Date(date+"T00:00:00Z").toLocaleDateString("ru-RU",{timeZone:"UTC",day:"numeric",month:"short"});
}

export function monthData(sources,zone,minutes,now=Date.now()) {
  const fmt=new Intl.DateTimeFormat("sv-SE",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
  const end=Date.parse(fmt.format(now)+"T00:00:00Z");
  const days=Array.from({length:30},(_,i)=>({date:new Date(end-(29-i)*day).toISOString().slice(0,10),
    seconds:0,finished:0,attempts:0,goal:null,missing:0,marks:/** @type {number[]} */([])}));
  const lookup=new Map(days.map(d=>[d.date,d]));
  for(const [,at,seconds,done,mark,goal] of unionEvents(sources,now)) {
    const d=lookup.get(fmt.format(at));
    if(!d || at>now) continue;
    d.seconds+=seconds;d.attempts++;d.finished+=done;
    if(goal && !d.goal)d.goal=goal;
    if(done && Number.isFinite(mark)) d.marks.push(mark);
    else if(done)d.missing++;
  }
  let streak=0,longest=0;
  for(const d of days) {
    streak=d.attempts?streak+1:0;
    longest=Math.max(longest,streak);
  }
  const marks=days.flatMap(d=>d.marks);
  const before=mean(days.slice(0,15).flatMap(d=>d.marks));
  const after=mean(days.slice(15).flatMap(d=>d.marks));
  return {days,longest,active:days.filter(d=>d.attempts).length,accuracy:mean(marks),
    clean:marks.filter(n=>n===100).length,
    change:before==null || after==null?null:after-before,
    seconds:days.reduce((s,d)=>s+d.seconds,0),finished:days.reduce((s,d)=>s+d.finished,0),
    goals:days.filter(d=>d.seconds>=(d.goal??minutes)*60).length};
}

export function renderMonth(panel,app) {
  const owner=scope();
  const rows=eventsFor(loadHistory(localStorage));
  const minutes=learner().minutes;
  const box=node("div",panel,"","monthReport");
  let selected=29;
  function draw(items,confirmed=false) {
    if(scope()!==owner) return;
    const zone=diaryZone()||zoneOf(items);
    const data=monthData([rows,...items.map(i=>i.journal?.events),diaryEvents()],zone,minutes);
    const {days,active,accuracy,seconds,finished,change,goals,clean,longest}=data;
    const focus=box.contains(document.activeElement);
    box.replaceChildren();
    const lead=node("section",box,"","studioBlock academyLead");
    node("small",lead,label(days[0].date)+" — "+label(days[29].date),"academyKicker");
    node("h3",lead,"Последние 30 дней");
    const stats=node("div",lead,"","monthStats");
    for(const [title,value] of [["Время",duration(seconds)],["Дни игры",active+" / 30"],["Точность",percent(accuracy)]]) {
      const tile=node("div",stats);node("strong",tile,value);node("small",tile,title);
    }
    node("p",lead,active?("Полных проходов · "+finished+(change==null?"":"   ·   Точность за вторую половину периода "+(change>0?"+":"")+change+" п. п.")):
      "Сыграйте первый шаг курса. Здесь появятся время занятия и результат.");
    const chart=node("section",box,"","studioBlock");
    node("h3",chart,"Время по дням");
    const bars=node("div",chart,"","monthChart");
    const text=node("p",chart,"","monthSelection");text.setAttribute("aria-live","polite");
    const peak=Math.max(1,...days.map(d=>d.seconds));
    const select=(i,focus=false)=>{
      selected=i;
      Array.from(bars.children).forEach((b,j)=>{
        b.setAttribute("aria-pressed",String(i===j));b.setAttribute("tabindex",i===j?"0":"-1");
      });
      const d=days[i];
      text.textContent=label(d.date)+" · "+(d.attempts?duration(d.seconds)+" · Попытки "+d.attempts+
        (d.marks.length?" · Точность "+percent(mean(d.marks)):"")+(d.missing?" · Без оценки "+d.missing:"")+(d.goal?" · Цель "+d.goal+" мин":" · Цель не зафиксирована"):"Выходной");
      if(focus) /** @type {HTMLElement} */(bars.children[i]).focus({preventScroll:true});
    };
    days.forEach((d,i)=>{
      const b=action(bars,"",()=>select(i));
      b.title=label(d.date)+" · "+duration(d.seconds);
      b.setAttribute("aria-label",b.title);
      b.onkeydown=e=>{
        if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) return;
        e.preventDefault();
        select(e.key==="Home"?0:e.key==="End"?29:Math.max(0,Math.min(29,i+(e.key==="ArrowLeft"?-1:1))),true);
      };
      const bar=node("i",b);
      bar.style.height=(d.attempts?Math.max(9,d.seconds*100/peak):4)+"%";
      if(d.attempts) bar.className=d.seconds>=(d.goal??minutes)*60?"reached":"played";
    });
    select(selected,focus);
    const stepper=node("div",chart,"","studioLine");
    action(stepper,"Предыдущий день",()=>select(Math.max(0,selected-1)));
    action(stepper,"Следующий день",()=>select(Math.min(29,selected+1)));
    node("small",chart,"Мятным отмечены дни, когда достигнута цель на начало дня. Для старых дней без цели ориентир — "+minutes+" мин. Время включает незаконченные попытки. Точность учитывает только полные проходы с оценкой.");
    const card=node("section",box,"","studioBlock");
    node("h3",card,"Достижения");
    const list=node("div",card,"","monthStats");
    for(const [title,value] of [["Дней подряд",longest],["Дней с целью",goals],["На 100 %",clean]]) {
      const item=node("div",list);node("strong",item,value);node("small",item,title);
    }
    node("small",card,(owner==="local"?"Это устройство":confirmed?"Дневник аккаунта и сохранённые пьесы":"Без связи · доступные данные")+
      " · "+zone+". В ранних версиях часть данных за месяц не сохранялась.");
    const nav=node("div",box,"","labButtons");
    action(nav,"Мой день",()=>app.open("home"));
    action(nav,"Продолжить курс",()=>app.open("course"),"primaryButton");
  }
  draw(overview());
  const status=node("small",panel,"","diaryStatus");
  watchDiary(app,()=>{status.textContent=diaryStatus();});
  if(owner!=="local")void Promise.all([fetchOverview().catch(()=>overview()),syncDiary()]).then(([items,ok])=>{
    if(box.isConnected)draw(items,ok);
  });
}
