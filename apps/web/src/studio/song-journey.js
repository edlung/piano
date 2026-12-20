import {entryTraining} from "./entry-training.js";
import {pendingEntry} from "./entry-focus.js";
import {left} from "./practice-clock.js";
import {targetFor,recordControl,recentGoal} from "./performance-goal.js";
import {civilDay} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {action,node,rangeName} from "./elements.js";
import {handsFor} from "./piano-score.js";
import {setBook,saveBook} from "./piano-book.js";
import {stages,stepRange,assessStep,journeys} from "./journey-plan.js";
import {preview} from "./listen.js";
import {openIntent,nextDate,pinFor,schedulePin} from "./study-agenda.js";
import {lessonPlan} from "./phrase-course.js";
import {duration as playTime} from "./daily-plan.js";
import {entryCheck} from "./entry-check.js";
import {boundaries} from "./passages.js";
import {layoutFor} from "./lesson-path.js";
import {recordSection} from "./stage.js";
import {feedback} from "./phrase-feedback.js";

export function songJourney(app){
  const {doc,elements}=app;
  const recap=app.phraseCourse.recap;
  const compare=feedback(app);
  let live=null,advance=null,budget=Infinity,sample=null,retry=null;
  const drill=entryTraining(app,recap,play,dismiss);
  function dismiss(){drill.reset();retry=null;sample?.stop();sample=null;compare.stop();recap.hidden=true;recap.replaceChildren();}
  function clear(){live=null;dismiss();}
  clear();
  function save(task){
    const book=doc.provenance?.piano17;
    if(!book||book.source!==task.source)return;
    const rest=journeys(book,doc.barCount()).filter(x=>x.key!==task.key);
    setBook(doc,{...book,journeys:[{...task,at:Date.now()},...rest].slice(0,32)});
    saveBook(app);
  }
  function play(task,edition,helper=null){
    drill.reset();
    const {first,last}=helper?.range??stepRange(task,doc.barCount());
    const hand=helper?.hand??"both",tempo=helper?.tempo??task.tempo;
    const leadIn=helper?.entry||elements.countInToggle.checked;
    if(!app.motion.enabled&&matchMedia("(max-width: 960px)").matches&&
        !elements.shell.classList.contains("sidebarCollapsed"))app.toggleSidebar();
    if(task.stage==="whole"&&!helper)app.workshop.recital(tempo,leadIn,
      targetFor(doc.provenance?.piano17?.practice20?.goal,task,doc.barCount()));
    else{
      app.prepare();app.tools.backing.pause();
      app.setPracticeMode(helper?.range&&!helper.entry?"wait":"practice");app.setHandMode(hand);
      app.selectBarRange(first,last);app.setTempoPercent(tempo);
      elements.chunkSelect.dispatchEvent(new Event("change"));
      app.state.beatAtStart=app.selectedChunk().startBeat;
      drill.pulse(helper);
      app.startPlayback({leadIn});
    }
    live={task,edition,first,last,hand,helper,version:doc.version};
    if(!helper)save(task);
  }
  function start(task,version,route=null,seconds=Infinity,issue=null){
    advance=route;budget=seconds;
    // A single continuous score preserves ties and releases across the join.
    doc.showPracticePart(handsFor(version.notes));app.afterArrangementChanged();
    if(issue)drill.start(task,version,issue);else play(task,version);
  }
  function score(result,tempo,review){
    const run=live;
    live=null;
    if(!run||run.version!==doc.version)return;
    const {first,last,hand,task,helper,edition}=run,info=result.insight;
    if(!info||first!==info.first||last!==info.last||info.hand!==hand||!result.expected)return;
    if(helper?.issue){drill.recapDrill(run,result,review,tempo);return;}
    const strict=task.stage!=="whole"&&boundaries(doc.allNotes(),b=>doc.barIndexAtBeat(b)).some(p=>p.bar===task.split-1);
    const recital=task.stage==="whole"&&!helper?info.recital:null;
    const entry=recital?{...(recital.entry??{ok:true,bar:recital.missedBar,text:recital.reason})}:entryCheck(review,task.split);
    if(run.paused||app.state.attempt.changedTempo){
      entry.ok=false;entry.text="Повторите без пауз и смены темпа.";
    }else if(entry.ok&&strict&&task.stage!=="whole"){
      const point=info.transitions?.find(t=>t.bar===task.split-1);
      if(!point||Math.abs(point.ms)>85)entry.text=point?"Переход неровный · "+point.ms+" мс":"Проверьте последнюю ноту перед переходом.";
    }
    const {task:finished,passed}=assessStep(task,result,tempo,helper,strict,entry);
    if(!helper&&!passed)retry=result;
    if(!helper)save(finished);
    if(recital?.goal){
      const book=doc.provenance.piano17;
      const practice20=recordControl(book.practice20,recital,result,civilDay(new Date(),diaryZone()),Date.now(),recital.id);
      setBook(doc,{...book,practice20});saveBook(app);
    }
    const clock=app.clock.active();
    budget=clock?left(clock):Math.max(0,budget-app.state.attempt.seconds);
    const following=passed&&task.stage==="joined"&&advance?.(task);
    const next=following||finished;
    if(following)save(following);
    if(passed&&task.stage==="joined")recordSection(app,{first,last,target:tempo,score:layoutFor(doc).score,route:{join:true}});
    recap.hidden=false;
    node("strong",recap,helper?"Вернёмся к заданию":passed?task.stage==="whole"?"Песня сыграна целиком":
      "Получилось · "+stages[task.stage]:"Повторим · "+stages[task.stage]);
    const row=node("div",recap,"","pianoButtons");
    const range=stepRange(next,doc.barCount());
    const duration=playTime(doc,{...range,tempo:next.tempo,lead:elements.countInToggle.checked});
    if(duration>budget){
      node("small",recap,"Следующий проход сохранён. На него нужно ещё "+Math.ceil(duration/60)+" мин.");
      action(row,"Завершить занятие",()=>{dismiss();app.open("home");});
    }
    if(following)node("small",recap,"Следующий стык · "+next.split+" → "+(next.split+1));
    action(row,(helper?"Вернуться · ":"")+stages[next.stage]+" · "+rangeName(range.first,range.last)+" · "+next.tempo+" %",
      ()=>play(next,edition));
    if(following)action(row,"Контроль целиком",()=>play(finished,edition));
    const issue=recital&&pendingEntry(doc.provenance.piano17?.practice20,civilDay(new Date(),diaryZone()));
    if(!helper&&(result.hits||issue)){
      row.before(node("small",recap,entry.text,"entryVerdict"));
      if(!passed){
        const bar=entry.bar??task.split;
        const from=doc.beatAtBarIndex(Math.max(0,bar-1)),to=doc.beatAtBarIndex(bar+1);
        const hand=issue?.hand;
        const part=hand==="left"||hand==="right"?hand:"both";
        sample=preview(app,row,"Послушать вход",()=>({notes:doc.onsetsIn(from,to,part),tempo:task.tempo,first:from,last:to}));
        if(part!=="both")row.querySelector(".clipPreview").title=part==="left"?"Левая рука":"Правая рука";
        const repeat=action(row,"Повторить вход",()=>issue?drill.start(next,edition,issue):play(next,edition,{entry:true,range:{first:Math.max(0,bar-1),last:bar}}));
        if(!entry.ok)row.prepend(repeat);
      }
    }
    if(recital&&result.hits){
      if(passed){
        const progress=recentGoal(doc.provenance.piano17.practice20);
        const done=action(row,progress.confirmed?"В репертуар":"Завершить · Мой день",()=>{dismiss();app.open("home");});
        row.prepend(done);
      }
      app.tools.recorder.offer(row,recital.goal);
    }
    if(!passed&&!helper&&next.failures>=2){
      if(next.tempo>40)action(row,"Медленнее · "+Math.max(40,next.tempo-15)+" %",()=>play(next,edition,{tempo:Math.max(40,next.tempo-15)}));
      for(const hand of ["right","left"]){
        if(doc.onsetsIn(doc.beatAtBarIndex(first),doc.beatAtBarIndex(last+1),hand).length)
          action(row,hand==="right"?"Только правая":"Только левая",()=>play(next,edition,{hand}));
      }
    }
    compare.render(recap,row,review,{first,last,kind:task.stage+(helper?"-help":""),edition:task.key},
      helper?null:range=>play(next,edition,{range}));
    if(!helper&&passed){
      if(recital)node("small",recap,recentGoal(doc.provenance.piano17.practice20).label);
      const anchor=entry.bar??(recital?0:task.split);
      action(row,"Завтра наизусть · такт "+(anchor+1),()=>{
        const book=doc.provenance?.piano17;
        if(!book||book.source!==task.source)return;
        const bars=Array.from({length:doc.barCount()},(_,i)=>({a:doc.beatAtBarIndex(i),b:doc.beatAtBarIndex(i+1)}));
        // A practice score groups notes by hand. Use the original edition order for the lesson key.
        const end=Math.min(doc.barCount()-1,anchor+1);
        const plan=lessonPlan({...book,first:anchor,last:end},edition,bars,"");
        const pin=pinFor(book,{...plan,tempo:task.tempo,step:"memory",started:true},edition,bars);
        const updated=pin&&schedulePin(book,{...pin,anchor:true},nextDate());
        if(!updated){app.notify("Нет места для нового задания.");return;}
        setBook(doc,updated);saveBook(app);dismiss();app.open("home");
      });
    }
    if(!helper&&!entry.ok&&result.hits){
      const other=recap.querySelector(".lessonFinding");
      if(other&&other.textContent.startsWith("Такт "+(entry.bar+1)+" · "))other.remove();
    }
    action(row,"К карте песни",()=>{dismiss();openIntent(app,{journey:next});});
    action(row,"Продолжить позже",()=>{dismiss();app.open("home");});
    if(issue)drill.compact(row,doc.provenance.piano17,issue);
  }
  return {start,score,clear,dismiss,concealed:()=>!!live?.helper?.issue&&!live.helper.assist&&(!live.helper.issue.reading||!!live.helper.issue.due),retry:result=>retry===result,pause:()=>{if(live)live.paused=true;},active:()=>!!live};
}
