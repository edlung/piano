import {action,node,rangeName} from "./elements.js";
import {handsFor} from "./piano-score.js";
import {setBook,saveBook} from "./piano-book.js";
import {openIntent} from "./study-agenda.js";
import {stages,stepRange,assessStep,journeys} from "./journey-plan.js";
import {boundaries} from "./passages.js";
import {layoutFor} from "./lesson-path.js";
import {recordSection} from "./stage.js";
import {feedback} from "./phrase-feedback.js";

export function songJourney(app){
  const {doc,elements}=app;
  const recap=app.phraseCourse.recap;
  const compare=feedback(app);
  let live=null;
  function dismiss(){compare.stop();recap.hidden=true;recap.replaceChildren();}
  function clear(){live=null;dismiss();}
  clear();
  function save(task){
    const book=doc.provenance?.piano17;
    if(!book||book.source!==task.source)return;
    const rest=journeys(book,doc.barCount()).filter(x=>x.key!==task.key);
    setBook(doc,{...book,journeys:[{...task,at:Date.now()},...rest].slice(0,32)});
    saveBook(app);
  }
  function play(task,helper=null){
    const {first,last}=helper?.range??stepRange(task,doc.barCount());
    const hand=helper?.hand??"both",tempo=helper?.tempo??task.tempo;
    const leadIn=elements.countInToggle.checked;
    if(!app.motion.enabled&&matchMedia("(max-width: 960px)").matches&&
        !elements.shell.classList.contains("sidebarCollapsed"))app.toggleSidebar();
    if(task.stage==="whole"&&!helper)app.workshop.recital(tempo,leadIn);
    else{
      app.prepare();app.tools.backing.pause();
      app.setPracticeMode(helper?.range?"wait":"practice");app.setHandMode(hand);
      app.selectBarRange(first,last);app.setTempoPercent(tempo);
      elements.chunkSelect.dispatchEvent(new Event("change"));
      app.state.beatAtStart=app.selectedChunk().startBeat;
      app.startPlayback({leadIn});
    }
    live={task,first,last,hand,helper,version:doc.version};
    if(!helper)save(task);
  }
  function start(task,version){
    // A single continuous score preserves ties and releases across the join.
    doc.showPracticePart(handsFor(version.notes));app.afterArrangementChanged();
    play(task);
  }
  function score(result,tempo,review){
    const run=live;
    live=null;
    if(!run||run.version!==doc.version)return;
    const {first,last,hand,task,helper}=run,info=result.insight;
    if(!info||first!==info.first||last!==info.last||info.hand!==hand||!result.expected)return;
    const strict=task.stage!=="whole"&&boundaries(doc.allNotes(),b=>doc.barIndexAtBeat(b)).some(p=>p.bar===task.split-1);
    const {task:next,passed}=assessStep(task,result,tempo,helper,strict);
    if(!helper)save(next);
    if(passed&&task.stage==="joined")recordSection(app,{first,last,target:tempo,score:layoutFor(doc).score,route:{join:true}});
    recap.hidden=false;
    node("strong",recap,helper?"Вернёмся к заданию":passed?task.stage==="whole"?"Песня сыграна целиком":
      "Получилось · "+stages[task.stage]:"Повторим · "+stages[task.stage]);
    const row=node("div",recap,"","pianoButtons");
    const range=stepRange(next,doc.barCount());
    action(row,(helper?"Вернуться · ":"")+stages[next.stage]+" · "+rangeName(range.first,range.last)+" · "+next.tempo+" %",
      ()=>play(next));
    if(!passed&&!helper&&next.failures>=2){
      if(next.tempo>40)action(row,"Медленнее · "+Math.max(40,next.tempo-15)+" %",()=>play(next,{tempo:Math.max(40,next.tempo-15)}));
      for(const hand of ["right","left"]){
        if(doc.onsetsIn(doc.beatAtBarIndex(first),doc.beatAtBarIndex(last+1),hand).length)
          action(row,hand==="right"?"Только правая":"Только левая",()=>play(next,{hand}));
      }
    }
    compare.render(recap,row,review,{first,last,kind:task.stage+(helper?"-help":""),edition:task.key},
      helper?null:range=>play(next,{range}));
    action(row,"К карте песни",()=>{dismiss();openIntent(app,{journey:next});});
    action(row,"Продолжить позже",()=>{dismiss();app.open("home");});
  }
  return {start,score,clear,dismiss,active:()=>!!live};
}
