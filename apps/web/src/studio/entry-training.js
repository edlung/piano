import {node,action} from "./elements.js";
import {entryCheck} from "./entry-check.js";
import {saveBook,setBook} from "./piano-book.js";
import {civilDay,addDays} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {nextDrill,pendingEntry,entryTask,proofText,drillFor,entryQueue,storeDrill} from "./entry-focus.js";
import {openIntent} from "./study-agenda.js";
import {recentGoal} from "./performance-goal.js";
import {phrasePlayer} from "./phrase-audio.js";
import {duration} from "./daily-plan.js";
import {left} from "./practice-clock.js";

const today=()=>civilDay(new Date(),diaryZone());

export function addEntryButton(app,box,book,message=true){
  const item=entryTask(book,app.doc.barCount(),today());
  const state=book?.practice20?.drill;
  if(item){
    if(message)node("small",box,item.issue.reason,"entryMessage");
    action(box,item.issue.label,()=>openIntent(app,{...item,auto:true}),"entryResume");
  }
  if(state&&recentGoal(book.practice20).latest?.id===state.id){
    node("small",box,state.done?"Вступление закреплено":state.due?"В контексте получилось · проверка "+state.due:"Повторите отдельно");
    if(state.due&&state.done)node("small",box,"Без помощи · "+state.due);
    if(state.assisted)node("small",box,"После подсказки · повторите самостоятельно");
    if(state.first)node("small",box,(state.first.late?"После пропуска с первой попытки · ":"На следующий день с первой попытки · ")+(state.first.pass?"да":"пока нет"));
  }
  const progress=recentGoal(book?.practice20);
  const full=progress.rows.filter(r=>r.complete);
  const checked=full.at(-1),prior=full.at(-2);
  if(prior?.checks&&checked?.checks){
    const restored=checked.checks.filter(e=>e.ok&&prior.checks.some(c=>c.bar===e.bar&&!c.ok));
    if(restored.length)node("small",box,"Получилось в пьесе · такты "+restored.map(c=>c.bar+1).join(", "));
  }
  const day=today(),list=entryQueue(book?.practice20,day,undefined,true);
  if(!list.length||book!==app.doc.provenance?.piano17)return;
  const fold=node("details",box,"","entryDetails");
  node("summary",fold,"Все вступления · "+list.length);
  for(const issue of list){
    const row=node("div",fold,"","pianoButtons");
    const later=issue.when>day;
    node("small",row,issue.label+(later?" · "+issue.when:" · сегодня"));
    const change=async manual=>{
      const current=app.doc.provenance?.piano17,plan=current?.practice20;
      if(plan?.edition!==issue.key)return;
      const state=drillFor(plan,issue.id,issue.bar);
      const drill={...state,id:issue.id,bar:issue.bar,manual,at:Date.now(),defer:manual?null:addDays(day,1)};
      setBook(app.doc,{...current,practice20:storeDrill(plan,drill)});
      if(!await saveBook(app))app.notify("Проверьте место на устройстве.");
      app.open("home");
    };
    if(!later)action(row,"Выбрать такт "+(issue.bar+1),()=>change(true));
    if(!later)action(row,"Отложить на завтра",()=>change(false));
  }
}

export function entryTraining(app,recap,play,dismiss){
  const {doc,elements}=app;
  const listen=phrasePlayer(app);
  let restore;
  function reset(){
    listen.stop();
    if(restore!=null)elements.metronomeToggle.checked=restore;
    restore=null;
  }
  function start(task,edition,issue,assist=false){
    const clock=app.clock.active();
    const tempo=assist?Math.max(40,task.tempo-15):task.tempo;
    const range={first:issue.first,last:issue.last};
    if(clock&&duration(doc,{...range,tempo,lead:true})>left(clock)){
      app.open("home");app.notify("Вход сохранён. Продлите занятие или вернитесь позже.");return;
    }
    const hand=assist&&issue.hand!=="both"?issue.hand||"both":"both";
    play(task,edition,{issue,entry:true,range,tempo,hand,assist});
  }
  function pulse(helper){
    if(helper?.issue&&Number.isFinite(helper.issue.ms)&&!helper.issue.due){
      restore=elements.metronomeToggle.checked;elements.metronomeToggle.checked=true;
    }
  }
  function recapDrill(run,result,review,tempo){
    reset();
    const {task,edition,helper}=run,{issue,assist}=helper;
    const book=doc.provenance.piano17;
    const plan=book.practice20,day=today();
    const entry=entryCheck(review,issue.bar,true);
    const pass=entry.ok&&Number.isFinite(entry.ms)&&!run.paused&&!app.state.attempt.changedTempo&&
      tempo===task.tempo&&result.expected>0&&result.hits===result.expected&&!result.extras&&!assist;
    if(assist&&entryQueue(plan,day).some(i=>i.id===issue.id&&i.bar===issue.bar)){
      const prev=drillFor(plan,issue.id,issue.bar);
      const drill={...prev,id:issue.id,bar:issue.bar,wins:0,assisted:true,at:Date.now()};
      setBook(doc,{...book,practice20:storeDrill(plan,drill)});
      void saveBook(app);
    }
    if(!assist&&entryQueue(plan,day).some(i=>i.id===issue.id&&i.bar===issue.bar)){
      const drill=nextDrill(drillFor(plan,issue.id,issue.bar),issue,pass,day,Date.now());
      setBook(doc,{...book,practice20:storeDrill(plan,drill)});
      void Promise.resolve(saveBook(app)).then(ok=>{
        if(!ok)app.notify("Проверьте место на устройстве. Шаг может не сохраниться.");
      });
    }
    const state=doc.provenance.piano17.practice20;
    const next=pendingEntry(state,day);
    recap.hidden=false;
    node("strong",recap,assist?"Разбор с помощью":!pass?"Ещё один вход":issue.due?"Вступление закреплено":
      issue.context?"Получилось в пьесе":"Получилось отдельно · "+(state.drill?.wins??0)+" из 2");
    const why=!pass&&entry.ok?(result.extras?"Вход вовремя. Уберите лишние нажатия.":
      result.hits!==result.expected?"Вход вовремя. Проверьте ноты перед вступлением.":
      !Number.isFinite(entry.ms)?"Нужен повтор с измерением ритма.":"Сохраните темп и сыграйте без паузы."):entry.text;
    node("small",recap,assist?"Вернитесь к исходному темпу и обеим рукам.":pass&&issue.context&&!issue.due?
      "Следующая проверка · "+state.drill.due+" · без помощи":why);
    const row=node("div",recap,"","pianoButtons");
    if(next)action(row,next.label,()=>start(task,edition,next),"primaryButton");
    if(next&&!pass&&!assist)action(row,issue.hand==="right"?"Медленнее · правая":issue.hand==="left"?
      "Медленнее · левая":"Медленнее с подсказкой",()=>start(task,edition,next,true));
    action(row,"Вернуться к контролю · "+task.tempo+" %",()=>play(task,edition));
    action(row,"Продолжить позже",()=>{dismiss();app.open("home");});
    if(review?.notes?.length&&!issue.due){
      const cursor=node("span",recap,"","pairCursor");cursor.hidden=true;
      for(const [name,list] of [["Образец",review.reference],["Я",review.notes]]){
        const music=list.slice().sort((a,b)=>a.time-b.time);
        const button=action(row,name,()=>void listen.play({music,start:0,
          duration:Math.max(...music.map(n=>n.time+n.length))+.16},"music",button,cursor,1));
      }
    }
  }
  function compact(row,book,issue){
    const progress=recentGoal(book.practice20);
    const reason=node("small",recap,issue.label+(progress.confirmed?" · "+proofText(progress):""),"entryMessage");
    row.before(reason);
    const more=node("details",recap,"","entryDetails");
    node("summary",more,"Подробности и правка нот");
    const extras=node("div",more,"","pianoButtons");
    const main=row.firstElementChild;
    for(const b of [...row.children]){
      if(b===main||["Продолжить позже","Послушать вход"].includes(b.textContent))continue;
      if(b.textContent.startsWith("Исправить такт"))b.textContent="Правка нот · такт "+(issue.bar+1);
      extras.append(b);
    }
    for(const part of [...recap.querySelectorAll(".attemptPair,.compareHint")])more.append(part);
    if(!issue.reading){
      const note=recap.querySelector(".entryVerdict");
      if(note){const text=note.textContent;note.textContent="Проверка наизусть · такт "+(issue.bar+1);
        node("small",extras,text);}
    }
  }
  return {reset,start,pulse,recapDrill,compact};
}
