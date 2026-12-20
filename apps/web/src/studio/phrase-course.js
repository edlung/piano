import {plannedEdition} from "./today-studio.js";
import {durationText,left as secondsLeft} from "./practice-clock.js";
import {node,action,rangeName} from "./elements.js";
import {handsFor} from "./piano-score.js";
import {setBook,saveBook} from "./piano-book.js";
import {stepTitle as label,nextDate,pinFor,assignments,openIntent} from "./study-agenda.js";
import {diaryZone} from "./diary.js";
import {civilDay,updateReview,memoryChange} from "./review-calendar.js";
import {duration} from "./daily-plan.js";
import {entryCheck} from "./entry-check.js";
import {feedback} from "./phrase-feedback.js";
import {duetScore} from "./duet-score.js";

export function lessonPlan(session,v,bars,variant){
  const {first,last}=session;
  const hands=new Set();
  let hash=2166136261;
  for(const n of v.notes){
    if(n.startBeat<bars[first].a||n.startBeat>=bars[last].b)continue;
    hands.add(n.hand);
    for(const x of [n.pitch,n.velocity,Math.round(n.startBeat*960),Math.round(n.durationBeats*960),Number(n.hand==="right")])
      hash=Math.imul(hash^x,16777619);
  }
  const legacy=JSON.stringify([variant,first,last,v.revision,hash>>>0]);
  // An unrelated bar can change the global revision or the style ranges.
  // A lesson only depends on the keys the student will actually play.
  const edition=session.level==null?variant:[session.mode,session.level];
  const key=JSON.stringify([18,edition,first,last,hash>>>0]);
  const steps=["right","left"].filter(h=>hands.has(h));
  if(steps.length===2)steps.push("both");
  steps.push("memory");
  const saved=session.courses.find(x=>{
    if(!steps.includes(x?.step)&&x?.step!=="done")return false;
    if(x.key===key||x.key===legacy)return true;
    try{
      const prior=JSON.parse(x.key);
      return Array.isArray(prior)&&prior[0]===variant&&prior[1]===first&&prior[2]===last&&prior[4]===(hash>>>0);
    }catch{return false;}
  });
  const pinned=session.pinned?.key===key?session.pinned:null;
  const step=(saved??pinned)?.step??steps[0];
  return {key,steps,first,last,step,label:label[step],done:step==="done",started:!!(saved||pinned&&(pinned.started||pinned.step!==steps[0])),
    streak:saved?.streak===1?1:0,failures:saved?.failures===1?1:0,tempo:session.config.tempo};
}
export function progressFor(plan,result){
  const passed=result.expected>0&&result.accuracy>=85&&result.extras<=Math.floor(result.expected*.1)&&
    (plan.step!=="memory"||result.insight?.memory?.stage===4&&!result.insight.memory.assisted);
  const streak=passed?plan.streak+1:0;
  const step=passed&&(plan.step!=="both"||streak===2)?plan.steps[plan.steps.indexOf(plan.step)+1]??"done":plan.step;
  return {...plan,step,passed,done:step==="done",label:label[step],streak:step===plan.step?streak:0,
    failures:passed?0:Math.min(2,plan.failures+1),faster:streak===2&&plan.tempo<120};
}

export function phraseCourse(app){
  const {doc,elements}=app;
  const recap=node("section",elements.resultCard,"","phraseCourse");
  elements.resultCard.querySelector(".resultStudy").before(recap);
  let live,budget=Infinity;
  const compare=feedback(app);
  function dismiss(){compare.stop();recap.hidden=true;recap.replaceChildren();}
  function clear(){live=null;dismiss();}
  clear();
  function save(plan,tomorrow=false,attempt=null){
    const b=doc.provenance?.piano17;
    if(!b)return;
    const {key,step,streak,failures,tempo}=plan;
    const old=b.courses.find(x=>x?.key===key);
    const course={key,step:old?.step==="done"?"done":step,at:Date.now(),streak,failures:Math.min(1,failures)};
    const courses=[course,...b.courses.filter(x=>x?.key!==key)].slice(0,24);
    const date=civilDay(new Date(),diaryZone());
    let list=assignments(b,doc.barCount());
    if(plan.done&&plan.pin&&!list.some(t=>t.key===key)&&list.length<64){
      list=[...list,{...plan.pin,id:crypto.randomUUID(),due:date}];
    }
    list=list.map(t=>t.key!==key?t:tomorrow?{...t,due:nextDate(),manual:true}:
      updateReview(t,plan,attempt,date));
    const next={...b,config:{...b.config,tempo},courses,assignments:list};
    if(tomorrow&&!list.some(t=>t.key===key)){
      app.notify("Не удалось поставить повтор. Выберите более короткий отрывок или уберите одно из заданий.");return false;
    }
    setBook(doc,next);
    saveBook(app);return true;
  }
  function play(plan,drill=null,quick=false){
    const {first,last}=drill??plan;
    const hand=quick||["memory","both"].includes(plan.step)?"both":plan.step;
    const opts={first,last,hand,tempo:plan.tempo,leadIn:!quick&&elements.countInToggle.checked};
    const pair=duetScore(doc,first,last);
    if(!quick&&!drill&&plan.step==="memory")app.memory.resume({...opts,stage:4,autoHelp:false});
    else if(!quick&&hand!=="both"&&pair?.playable)app.duet.resume({...opts,scores:{}});
    else{
      app.prepare();app.tools.backing.pause();
      app.setPracticeMode(quick||drill?"wait":"practice");app.setHandMode(hand);
      app.selectBarRange(first,last);app.setTempoPercent(plan.tempo);
      elements.chunkSelect.dispatchEvent(new Event("change"));
      app.startPlayback({leadIn:opts.leadIn});
    }
    if(!quick)save(plan);
    live={plan,drill,quick,hand,first,last,version:doc.version};
  }
  function start(plan,version,guided,bars,seconds=Infinity){
    budget=seconds;
    const b=doc.provenance?.piano17;
    if(b&&bars)plan={...plan,pin:pinFor(b,plan,version,bars)};
    const task=assignments(b,doc.barCount()).find(t=>t.key===plan.key);
    const recall=task&&(task.anchor||task.step==="done"&&task.due<=civilDay(new Date(),diaryZone()));
    if(plan.done||recall)plan={...plan,step:recall?"memory":plan.steps[0],streak:0,failures:0,done:false};
    // Classic keeps a dock on wide screens. On a narrow screen the same
    // panel overlays the keys, including the first notes to be played.
    if(!app.motion.enabled&&matchMedia("(max-width: 960px)").matches&&
      !elements.shell.classList.contains("sidebarCollapsed"))app.toggleSidebar();
    doc.showPracticePart(handsFor(version.notes));app.afterArrangementChanged();
    play(plan,null,!guided);
  }
  function score(result,tempo,review){
    const info=result.insight;
    recap.hidden=true;
    if(!live||live.version!==doc.version||!info||info.hand!==live.hand||
        info.first!==live.first||info.last!==live.last||!result.expected)return;
    const {plan,drill,quick,first,last,paused}=live;
    live=null;
    recap.replaceChildren();recap.hidden=false;
    budget=Math.max(0,budget-app.state.attempt.seconds);
    const title=node("strong",recap,rangeName(plan.first,plan.last));
    const row=node("div",recap,"","pianoButtons");
    compare.render(recap,row,review,{first,last,kind:quick||drill?"wait":plan.step,edition:plan.key},
      quick||drill?null:slice=>play(plan,slice));
    const back=()=>action(row,"К аранжировке",()=>{dismiss();app.open("arrange");});
    if(quick||drill){
      if(!plan.short)action(row,quick?"Открыть урок":"Вернуться к фразе",()=>play(plan));
      else action(row,"Мой день · продолжить позже",()=>app.open("home"));
      back();return;
    }
    if(info.mode!=="practice")return clear();
    const atMemory=plan.step==="memory";
    const pin=assignments(doc.provenance?.piano17,doc.barCount()).find(t=>t.key===plan.key);
    const target=pin?.tempo??plan.tempo;
    const independent=(!atMemory||tempo===target)&&!paused&&!app.state.attempt.changedTempo&&tempo===plan.tempo&&
      (!atMemory||info.memory?.stage===4&&!info.memory.assisted&&!info.duet&&!info.support);
    const entry=atMemory?entryCheck(review,plan.first,true):null;
    const outcome=progressFor(plan,result);
    const next=independent&&(!entry||entry.ok)?outcome:progressFor(plan,{...result,accuracy:0});
    const today=civilDay(new Date(),diaryZone());
    const attempt={id:crypto.randomUUID(),day:today,hand:info.hand,tempo,independent,
      accuracy:result.accuracy,passed:next.passed,missed:entry&&!entry.ok?entry.text:null};
    save({...next,atMemory},false,attempt);
    if(Number.isFinite(budget)&&!next.done){
      const left=duration(doc,{...next,lead:elements.countInToggle.checked});
      if(left>budget){
        node("small",recap,"Шаг сохранён. Для следующего нужно ещё "+Math.ceil(left/60)+" мин.");
        action(row,"Продолжить позже",()=>app.open("home"));
      }
    }
    if(atMemory){
      node("small",recap,memoryChange(pin?.history,attempt),"memoryCheck");
      if(entry&&!entry.ok)node("small",recap,entry.text);
    }
    title.textContent=next.done?"Урок пройден · "+rangeName(plan.first,plan.last):
      (next.passed?next.streak?"Ещё раз вместе":"Дальше · "+next.label:"Попробуйте медленнее · "+next.label);
    if(next.done){
      const later=assignments(doc.provenance?.piano17,doc.barCount()).find(t=>t.key===plan.key);
      const clock=app.clock.active();
      const remaining=clock?secondsLeft(clock):0;
      const following=remaining&&plannedEdition(doc,today,clock.minutes,elements.countInToggle.checked,remaining);
      if(following){
        const proceed=action(row,(following.short?"Короткая проверка":"Дальше")+" · "+following.text+" · "+durationText(remaining),
          ()=>{dismiss();openIntent(app,{...following.request,auto:true,short:following.short,budget:remaining});});
        row.prepend(proceed);
      }
      if(later)node("small",recap,"Выполнено · следующий повтор "+later.due);
      action(row,later?.due===nextDate()?"На завтра · Мой день":"Мой день",()=>app.open("home"));
      if(!later)action(row,"Назначить повтор",()=>{if(save(next,true))app.open("home");});
    }else{
      action(row,(next.passed?"Продолжить":"Повторить")+" · "+next.tempo+" %",()=>play(next));
      if(next.faster)action(row,"Быстрее · "+Math.min(120,next.tempo+5)+" %",()=>play({...next,tempo:Math.min(120,next.tempo+5)}));
      if(!next.passed){
        if(atMemory&&tempo!==target)action(row,"К цели · "+target+" %",()=>play({...next,tempo:target}));
        action(row,"Медленнее",()=>play({...next,tempo:Math.max(40,next.tempo-10)}));
        if((atMemory||next.failures>=2)&&next.last>next.first){
          const bad=[...(info.bars??[])].sort((a,b)=>b.errors-a.errors)[0];
          const first=Math.max(next.first,Math.min(next.last-1,(bad?.index??next.first)-1));
          action(row,"Переход · "+rangeName(first,first+1),()=>play(next,{first,last:first+1}));
        }
        action(row,"Облегчить бас",()=>{
          const book=doc.provenance.piano17;
          const styles=[...book.config.styles,{first:next.first,last:next.last,style:"bass"}].slice(-64);
          setBook(doc,{...book,config:{...book.config,styles}});
          saveBook(app);app.open("arrange");
        });
      }
    }
    back();
  }
  return {start,score,clear,dismiss,pause:()=>{if(live)live.paused=true;},recap,active:()=>!!live};
}
