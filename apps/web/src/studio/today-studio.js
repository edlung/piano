import {scheduleFor} from "./concert-calendar.js";
import {entryTask} from "./entry-focus.js";
import {durationText,left} from "./practice-clock.js";
import {satisfied,recentGoal} from "./performance-goal.js";
import {scope} from "./import-cache.js";
import {overview,fetchOverview} from "./journal.js";
import {civilDay} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {assignments,openIntent,stepTitle,dueSummary} from "./study-agenda.js";
import {journeys,stages,stepRange} from "./journey-plan.js";
import {duration} from "./daily-plan.js";
import {action,node,rangeName} from "./elements.js";
import {loadProject} from "../project-store.js";

export function plannedEdition(doc,date,minutes,lead,remaining=minutes*60){
  const book=doc.provenance?.piano17;
  if(!book||book.format!==1)return null;
  const count=doc.barCount();
  const tasks=assignments(book,count).sort((a,b)=>a.due.localeCompare(b.due));
  const active=tasks.find(t=>t.working&&t.due<=date);
  const due=tasks.find(t=>t.manual&&t.due<=date)??tasks.find(t=>t.due<=date);
  const routes=journeys(book,count).sort((a,b)=>b.at-a.at);
  const win=recentGoal(book.practice20).wins.at(-1);
  const drill=entryTask(book,count,date,i=>duration(doc,{...i,tempo:book.config.tempo,lead:true})<=remaining);
  if(drill&&!active&&!due?.manual){
    const {issue,journey}=drill;
    const projected=duration(doc,{...issue,tempo:journey.tempo,lead:true});
    const concertDate=book.practice20?.goal?.date;
    const prefix=concertDate===date?"Выступление сегодня · ":"";
    return {text:issue.label+" · темп "+journey.tempo+" %",reason:prefix+issue.reason,
      short:projected>remaining,projected,budget:remaining,repeat:false,
      request:{journey,issue},at:date,working:true};
  }
  const ready=win&&routes.find(t=>t.qualified&&satisfied(book,t,count));
  const manual=book.practice20?.goal?.chosen&&journeys({...book,journeys:[book.practice20.control]},count)[0];
  const unfinished=routes.find(t=>!t.runs&&!satisfied(book,t,count)&&(!manual||t.full===manual.full&&t.tempo===manual.tempo));
  const journey=unfinished??(ready?{...ready,stage:"whole"}:manual||null);
  const task=active??(journey?.failures&&!due?.manual?null:due);
  if(!task&&!journey)return null;
  const choice=task??journey;
  const range=task??stepRange(journey,count);
  const calendar=!task&&manual?scheduleFor(book.practice20,date,duration(doc,{first:0,last:count-1,tempo:choice.tempo,lead}),remaining):null;
  const concert=calendar?.kind==="stage"&&journey.stage==="whole";
  const reason=concert?calendar.name+" · генеральная репетиция":calendar?.kind==="whole"?calendar.items[0].text:
    !task&&ready&&journey?.stage==="whole"?
    (recentGoal(book.practice20).confirmed?"В репертуаре · повтор по желанию":win.day===date?"Цель достигнута · подтвердите в другой день":"Подтвердить цель"):
    active?"Продолжить урок":task?task.due<date?"Пропущенный повтор":"Сегодня по плану":journey===manual?"Цель пьесы":"Продолжить по частям";
  const kind=task?task.step==="done"||task.anchor?"Проверка наизусть":stepTitle[task.step]:stages[journey.stage];
  const length=duration(doc,{...range,tempo:choice.tempo,lead});
  const budget=remaining;
  const repeat=task||journey.stage!=="whole";
  const projected=length*(repeat?2:1);
  const short=projected>budget||calendar?.kind==="short";
  const text=kind+" · "+rangeName(range.first,range.last)+" · темп "+choice.tempo+" %";
  return {text:concert?"Программа выступления":text,concert,reason,short,projected,budget,repeat,request:task?{task}:{journey},at:task?.due??"",working:!!active};
}

// Use only a compact pointer until the student opens the piece. Recheck the
// assignment in the actual project after a switch, including after offline use.
export function studioStart(area,app,minutes,others){
  const {doc}=app;
  const date=civilDay(new Date(),diaryZone());
  const clock=app.clock.active();
  if(clock)minutes=clock.minutes;
  const budget=clock?left(clock):minutes*60;
  const local=plannedEdition(doc,date,minutes,app.elements.countInToggle.checked,budget);
  const pending=others.filter(t=>t.due<=date);
  const candidate=pending.find(t=>(t.local||navigator.onLine)&&(!local||!local.working&&local.at&&t.due<local.at));
  if(!navigator.onLine&&pending.some(t=>!t.local))
    node("small",area,"Без сети · недоступные задания сохранены в очереди.");
  if(!candidate&&!local)return false;
  const reason=candidate?"Повтор из библиотеки":local.reason;
  const target=candidate?rangeName(candidate.first,candidate.last)+" · "+candidate.tempo+" %":local.text;
  node("small",area,reason,"academyKicker");
  node("strong",area,(candidate?.title??doc.song.title)+" · "+target);
  const seconds=local?.projected;
  const note=candidate?"Откроем сохранённое задание.":local.short?
    "Полный проход сохранён. Начните с короткой проверки без зачёта.":
    "Около "+Math.max(1,Math.ceil(seconds/60))+" мин"+(local.repeat?" с повтором":"")+
    (app.elements.countInToggle.checked?" и отсчётом":"")+".";
  node("p",area,note);
  const owner=scope();
  const go=action(area,!candidate&&local?.concert?"К программе":clock?"Продолжить · осталось "+durationText(budget):"Начать "+minutes+" минут",async()=>{
    if(clock&&!budget){app.clock.finish();return;}
    go.disabled=true;
    try{
      if(candidate){
        if(candidate.local)await app.openRecent(candidate.local);
        else{
          const loaded=await loadProject(candidate.project);
          if(!area.isConnected||scope()!==owner||!await app.library.resume(loaded,true))return;
        }
        if(scope()!==owner||doc.documentId!==candidate.documentId)return;
      }
      const current=plannedEdition(doc,date,minutes,app.elements.countInToggle.checked,budget);
      if(!current||candidate&&current.request.task?.id!==candidate.id){
        app.open("home");app.notify("Задание изменилось. Проверьте план.");return;
      }
      if(current.concert){app.openProgram=true;app.open("repertoire");return;}
      app.clock.begin(minutes);
      openIntent(app,{...current.request,auto:true,short:current.short,budget:current.budget});
    }catch{app.notify("Сохранённая пьеса недоступна. Задание осталось в очереди.");}
    finally{go.disabled=false;}
  },"primaryButton dayStart");
  if(clock&&!budget)go.textContent="Подвести итог";
  return true;
}
export function otherReviews(app,panel,accept){
  const owner=scope();
  const current=app.doc.documentId;
  const local=new Map();
  let remote=overview();
  const valid=()=>panel.isConnected&&scope()===owner&&current===app.doc.documentId;
  function publish(){
    if(!valid())return;
    const list=new Map(local);
    for(const row of remote){
      const ref=row?.journal?.assignment;
      if(row?.documentId!==current&&ref?.due&&!list.has(row.documentId))
        list.set(row.documentId,{...ref,title:row.title,documentId:row.documentId,project:row.id});
    }
    accept([...list.values()].sort((a,b)=>a.due.localeCompare(b.due)));
  }
  async function read(){
    const seen=new Set([current]);
    for(const entry of await app.recent.list()){
      if(!valid())return;
      const p=(await app.drafts.read(entry.id))?.project;
      if(!p?.documentId||seen.has(p.documentId))continue;
      seen.add(p.documentId);
      const ref=dueSummary(p.provenance?.piano17);
      if(ref)local.set(p.documentId,{...ref,title:entry.title,documentId:p.documentId,local:entry.id});
    }
    publish();
  }
  void read().catch(()=>{});
  if(owner!=="local"&&owner!=="unknown")void fetchOverview().then(rows=>{remote=rows;publish();}).catch(()=>{});
}
