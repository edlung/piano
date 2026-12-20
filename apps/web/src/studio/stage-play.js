import {createTimeMap} from "../musical-time.js";
import {createEvaluationSession,judgeMisses,judgeNoteOn} from "../live-evaluator.js";
import {summarizePractice} from "../practice-engine.js";
import {pitchName} from "../piano-utils.js";
import {analyseAttempt} from "./coach.js";
import {evaluateTake} from "./performance.js";
import {judgeControl} from "./performance-goal.js";
import {node,action} from "./elements.js";
import {scope} from "./import-cache.js";
import {durationText} from "./practice-clock.js";

// Frozen score, no input recordings. Trials and concerts cannot mutate a
// lesson, attach hand edits, or award an independent practice achievement.
export function stageScore(doc,notes,tempo,reading=true,entries=[],first=0,last=doc.barCount()-1){
  const {tempoEvents,meterEvents}=doc.timeMap;
  const start=doc.beatAtBarIndex(first),end=Math.min(doc.endBeat(),doc.beatAtBarIndex(last+1));
  const list=notes.filter(n=>n.startBeat>=start&&n.startBeat<end)
    .map(({pitch,hand,startBeat,durationBeats},i)=>({pitch,hand,startBeat,durationBeats,id:i+1}))
    .sort((a,b)=>a.startBeat-b.startBeat||a.pitch-b.pitch);
  if(!list.length)throw Error("Нет нот на выбранном участке.");
  const limit=Math.max(end,...list.slice(-64).map(n=>n.startBeat+n.durationBeats));
  const length=(doc.timeMap.beatToSeconds(limit)-doc.timeMap.beatToSeconds(start))*100/tempo;
  return {tempoEvents,meterEvents,start,end:limit,seconds:length,tempo,reading,entries,notes:list};
}

export function stageResult(piece,session,complete){
  const {notes,tempo,entries,reading}=piece;
  const map=createTimeMap(piece);
  const at=beat=>map.barAtBeat(beat).bar;
  judgeMisses(session,notes,Infinity);
  const score=summarizePractice(session,notes.length,tempo);
  const insight=analyseAttempt(notes,session,at,"practice");
  const rhythm=insight.flow==null?null:insight.rhythm;
  const reference=notes.map(n=>({...n,beat:n.startBeat,bar:at(n.startBeat)}));
  const played=notes.filter(n=>session.timingErrorsByNote.has(n.id)).map(n=>{
    const b=n.startBeat+session.timingErrorsByNote.get(n.id);
    return {expectedId:n.id,delta:(map.beatToSeconds(b)-map.beatToSeconds(n.startBeat))*100/tempo};
  });
  const take=evaluateTake(score,{mode:"practice",hand:"both",rhythm,recital:{target:tempo,paused:!complete,stable:true}},tempo,complete);
  const result=judgeControl(take,{reference,notes:played,hand:"both",mode:"practice"},{entries,reading,id:"concert"});
  const weight=b=>b.missed*2+b.late;
  const spot=insight.bars.filter(b=>weight(b)>0).sort((a,b)=>weight(b)-weight(a))[0];
  return {complete,hits:score.hits,accuracy:score.accuracy,expected:notes.length,extras:score.extras,
    rhythm,bar:result.missedBar??spot?.index,reason:result.qualified?"Уверенный проход":result.reason};
}

export function perform(parent,app,piece,title,finish,countTime=true){
  const owner=scope();
  const {audio,clock}=app;
  const map=createTimeMap(piece),ratio=piece.tempo/100;
  const start=map.beatToSeconds(piece.start);
  const group=createEvaluationSession();
  const panel=node("section",parent,"","stagePlay");
  node("small",panel,title);
  const status=node("strong",panel,"Подготовка звука…");
  status.setAttribute("role","status");
  const meter=/** @type {HTMLProgressElement} */(node("progress",panel));
  meter.max=piece.seconds;meter.value=0;meter.setAttribute("aria-label","Ход исполнения");
  const now=node("div",panel,"","stageNotes"),next=node("small",panel);
  const stop=action(panel,"Остановить исполнение",()=>end(false),"stageStop");
  stop.focus();
  const keyboard=node("div",panel,"","stageKeys");
  const pitches=[...new Set(piece.notes.map(n=>n.pitch))].sort((a,b)=>a-b);
  if(!piece.reading){
    const bottom=12*Math.floor(pitches[0]/12),top=12*Math.ceil((pitches.at(-1)+1)/12);
    pitches.length=0;
    for(let i=Math.max(21,bottom);i<Math.min(109,top);i++)pitches.push(i);
  }
  for(const pitch of pitches){
    const button=action(keyboard,pitchName(pitch),()=>{});
    button.onpointerdown=e=>{if(e.button===0)attack(pitch,80);};
    button.onclick=e=>{if(!e.detail)attack(pitch,80);};
  }
  let playing=false,closed=false,timer=0,zero=0,index=0,opening=false;
  const count=Math.min(2.4,(map.beatToSeconds(piece.start+3)-start)/ratio);
  const elapsed=()=>audio.context.currentTime-zero;
  function attack(pitch,velocity){
    if(closed||!playing||document.hidden||owner!==scope())return;
    const t=elapsed()-Number(app.state.latency?.latencyMs||0)/1000;
    if(t<-.18)return;
    audio.playNote(pitch,.42,velocity||75);
    judgeNoteOn(group,piece.notes,{pitch,beat:map.secondsToBeat(start+t*ratio)});
  }
  function tick(){
    if(closed)return;
    const t=elapsed();
    if(t>=piece.seconds+.15){end(true);return;}
    if(countTime&&t>=0&&!opening){opening=true;clock.start("concert",false);}
    meter.value=Math.max(0,t);
    const beat=map.secondsToBeat(start+Math.max(0,t)*ratio);
    const value=t<0?"Отсчёт · "+Math.ceil(-t*3/count):"Такт "+(map.barAtBeat(beat).bar+1)+" · "+
      durationText(Math.ceil(Math.max(0,piece.seconds-t)));
    if(status.textContent!==value)status.textContent=value;
    if(!piece.reading){if(!now.textContent)now.textContent="Наизусть";return;}
    const list=piece.notes;
    while(index<list.length&&list[index].startBeat<beat-.22)index++;
    const names=i=>{
      const name=[],at=list[i]?.startBeat;
      while(i<list.length&&list[i].startBeat-at<.035)name.push(pitchName(list[i++].pitch));
      return {text:name.join(" + "),i};
    };
    const group=names(index);
    const gap=list[index]?.startBeat-beat;
    const pause=gap>1?"Пауза · "+Number(gap.toFixed(1))+" д. · ":"";
    now.textContent=pause+(group.text||"Финал");
    next.textContent=group.i<list.length?"Далее · "+names(group.i).text:"";
  }
  function hidden(){if(document.hidden)end(false);}
  function cleanup(){
    if(closed)return;
    closed=true;clearInterval(timer);
    if(opening)clock.stop("concert");
    document.removeEventListener("visibilitychange",hidden);
    window.removeEventListener("piano:port-lost",lost);
    if(app.midiProbe===attack)app.midiProbe=null;
    panel.remove();
  }
  function lost(){end(false);}
  function end(complete){
    if(closed)return;
    cleanup();
    if(owner===scope())finish(stageResult(piece,group,complete));
  }
  document.addEventListener("visibilitychange",hidden);
  window.addEventListener("piano:port-lost",lost);
  app.midiProbe=attack;
  app.disposeWithPanel(cleanup);
  void Promise.resolve(audio.resume()).then(()=>{
    if(closed)return;
    zero=audio.context.currentTime+count;playing=true;
    tick();timer=window.setInterval(tick,36);
  }).catch(()=>{if(!closed){app.notify("Проверьте звук на устройстве.");end(false);}});
  return cleanup;
}
