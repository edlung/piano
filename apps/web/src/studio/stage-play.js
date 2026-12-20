import {flowReport} from "./flow-report.js";
import {sections} from "./keyboard-route.js";
import {seamReport} from "./fragment-joins.js";
import {timingReport} from "./stage-timing.js";
import {captureStage} from "./stage-feedback.js";
import {stageKeys} from "./stage-keys.js";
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

// Only the panel can access the temporary comparison. Concerts cannot mutate a
// lesson, attach hand edits, or award an independent practice achievement.
export function stageScore(doc,notes,tempo,reading=true,entries=[],first=0,last=doc.barCount()-1){
  const {tempoEvents,meterEvents}=doc.timeMap;
  const start=doc.beatAtBarIndex(first),end=Math.min(doc.endBeat(),doc.beatAtBarIndex(last+1));
  const list=notes.filter(n=>n.startBeat>=start&&n.startBeat<end)
    .map(({pitch,hand,startBeat,durationBeats,velocity},i)=>({pitch,hand,startBeat,durationBeats,velocity,id:i+1}))
    .sort((a,b)=>a.startBeat-b.startBeat||a.pitch-b.pitch);
  if(!list.length)throw Error("Нет нот на выбранном участке.");
  const limit=Math.max(end,...list.slice(-64).map(n=>n.startBeat+n.durationBeats));
  const length=(doc.timeMap.beatToSeconds(limit)-doc.timeMap.beatToSeconds(start))*100/tempo;
  return {tempoEvents,meterEvents,pedalEvents:doc.song?.pedalEvents,start,end:limit,seconds:length,tempo,reading,entries,notes:list};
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
  const status=!complete?"stopped":take.silent?"silent":!score.hits?"wrong":take.complete?"full":"partial";
  const issues=new Map();
  if(complete&&score.hits){
    const add=(bar,kind,n=null,mandatory=false)=>{
      const old=issues.get(bar);
      if(!old||mandatory&&!old.mandatory||!old.mandatory&&kind==="miss"&&old.kind!=="miss")
        issues.set(bar,{bar,kind,note:n?.id??null,hand:n?.hand??"both",mandatory});
    };
    const offset=new Map(played.map(n=>[n.expectedId,n.delta]));
    for(const n of reference){
      const time=offset.get(n.id);
      if(time==null||Math.abs(time)>.085)add(n.bar,time==null?"miss":time<0?"early":"late",n);
    }
    for(const check of result.checks.filter(e=>!e.ok)){
      const onset=reference.find(n=>n.bar>=check.bar);
      const chord=onset&&reference.filter(n=>n.bar===onset.bar&&n.beat-onset.beat<=.035);
      if(!chord?.length)continue;
      const missed=chord.find(n=>!offset.has(n.id));
      const note=missed??chord.sort((a,b)=>Math.abs(offset.get(b.id))-Math.abs(offset.get(a.id)))[0];
      add(note.bar,missed?"miss":check.ms<0?"early":"late",note,true);
    }
    for(const bar of session.extraBars??[])add(bar,"extra");
  }
  const seams=[];
  if(status==="full"&&piece.first==null&&piece.notes.length){
    const edges=new Set(sections(piece).map(p=>p.first));
    for(const p of piece.phrases??[]){edges.add(p.first);edges.add(p.last+1);}
    for(const last of edges){
      const split=map.beatAtBar(last);
      if(!last||split>=piece.end)continue;
      const pedalAtSplit=(session.pedals??[]).findLast(e=>e.beat<=split)?.down;
      const check=seamReport({...piece,bridge:true,split},{...session,pedalAtSplit});
      if(check.partial||check.miss)seams.push({last,kind:check.partial?"seamUnknown":"seamMiss"});
    }
  }
  return {...(seams.length?{seams}:{}),flow:complete&&score.hits?flowReport(piece,session,map):null,...(piece.bridge?{seam:seamReport(piece,session)}:{}),timing:complete&&score.hits?timingReport(piece,session,map):null,
    complete:take.complete,status,hits:score.hits,accuracy:take.silent||!complete?null:score.accuracy,
    expected:notes.length,extras:score.extras,rhythm:complete&&score.hits?rhythm:null,issues:[...issues.values()],
    bar:result.missedBar??spot?.index,reason:result.qualified?"Уверенный проход":result.reason};
}

export function perform(parent,app,piece,title,finish,countTime=true,compare=null){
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
  const held=new Map();
  const sample=compare?captureStage(piece,map):null;
  const down=new Map();
  const activeBeat=()=>map.secondsToBeat(start+(elapsed()-Number(app.state.latency?.latencyMs||0)/1000)*ratio);
  const pedal=e=>{
    if(!playing)return;
    sample?.pedal(e.detail,elapsed());
    if(!piece.bridge){
      group.pedals??=[];
      group.pedals.push({beat:activeBeat(),down:!!e.detail});
    }
    group.pedalSeen=true;
    if(piece.bridge){
      if(activeBeat()<=piece.split)group.pedalAtSplit=!!e.detail;
    }
  };
  const lift=pitch=>{
    if(playing)sample?.release(pitch,elapsed());
    if(playing&&down.has(pitch)){
      group.lifts??=new Map();group.lifts.set(down.get(pitch),activeBeat());down.delete(pitch);
    }
    release(pitch);
  };
  window.addEventListener("piano:cc64",pedal);
  let accompaniment=0;
  function partner(t){
    const notes=piece.partner;
    if(!notes)return;
    while(accompaniment<notes.length){
      const n=notes[accompaniment];
      const onset=(map.beatToSeconds(n.startBeat)-start)/ratio;
      if(onset>t+.14)break;
      accompaniment++;
      if(onset<t-.15)continue;
      audio.scheduleNoteAt(n.pitch,{generation:-4700,startTime:zero+onset,velocity:Math.round((n.velocity??80)*.72),
        durationSec:(map.beatToSeconds(n.startBeat+n.durationBeats)-start)/ratio-onset});
    }
  }
  function release(pitch){
    const generation=held.get(pitch);
    if(generation!=null)audio.releaseVoices({generation});
    held.delete(pitch);
  }
  stageKeys(panel,piece,(p,v,hold=false)=>attack(p,v,hold,false),release);
  let playing=false,closed=false,timer=0,zero=0,index=0,opening=false;
  const count=Math.min(2.4,(map.beatToSeconds(piece.start+3)-start)/ratio);
  const elapsed=()=>audio.context.currentTime-zero;
  function attack(pitch,velocity,sustain=false,midi=true){
    if(closed||!playing||document.hidden||owner!==scope())return;
    const t=elapsed()-Number(app.state.latency?.latencyMs||0)/1000;
    if(t<-.18)return;
    if(sustain){
      release(pitch);
      const generation=-4000-pitch;
      held.set(pitch,generation);
      audio.scheduleNoteAt(pitch,{velocity,durationSec:15,generation});
    }else audio.playNote(pitch,.42,velocity||75);
    const beat=map.secondsToBeat(start+t*ratio);
    const matched=judgeNoteOn(group,piece.notes,{pitch,beat});
    if(midi&&matched.note){
      group.midi??=new Set();group.midi.add(matched.note.id);down.set(pitch,matched.note.id);
    }
    sample?.attack(pitch,velocity,t,matched,midi);
    if(matched.type==="extra"){
      group.unmatched??=[];
      if(group.unmatched.length<2000)group.unmatched.push({pitch,beat});
      group.extraBars??=new Set();
      group.extraBars.add(map.barAtBeat(Math.max(piece.start,beat)).bar);
    }
  }
  function tick(){
    if(closed)return;
    const t=elapsed();
    if(t>=piece.seconds+.15){end(true);return;}
    partner(t);
    if(countTime&&t>=0&&!opening){opening=true;clock.start("concert",false);}
    meter.value=Math.max(0,t);
    const beat=map.secondsToBeat(start+Math.max(0,t)*ratio);
    const value=t<0?"Отсчёт · "+Math.min(3,Math.ceil(-t*3/count)):"Такт "+(map.barAtBeat(beat).bar+1)+" · "+
      durationText(Math.ceil(Math.max(0,piece.seconds-t)));
    if(status.textContent!==value)status.textContent=value;
    if(piece.mode==="flow"&&!piece.reading){
      const pos=map.barAtBeat(beat);
      const anchor=piece.anchor??piece.first;
      const pulse=Math.floor(pos.beatInBar*pos.meter.denominator/4)+1;
      const text=pos.bar<anchor?"Вход в такте "+(anchor+1):"Доля "+pulse+" · держите пульс";
      if(now.textContent!==text)now.textContent=text;
      return;
    }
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
  function hidden(){if(document.hidden)end(false,"Уход в фон");}
  function blur(){
    for(const key of panel.querySelectorAll(".pressedKey")){
      key.dispatchEvent(new Event("piano:release"));
    }
  }
  window.addEventListener("blur",blur);
  function cleanup(){
    if(closed)return;
    closed=true;clearInterval(timer);
    window.removeEventListener("piano:cc64",pedal);
    window.removeEventListener("blur",blur);
    if(piece.partner)audio.releaseVoices({generation:-4700});
    if(opening)clock.stop("concert");
    document.removeEventListener("visibilitychange",hidden);
    window.removeEventListener("piano:port-lost",lost);
    if(app.midiProbe===attack){app.midiProbe=null;app.midiRelease=null;}
    for(const pitch of held.keys())release(pitch);
    panel.remove();
  }
  function lost(){end(false,"MIDI отключено");}
  function end(complete,stopReason="Остановлено"){
    if(closed)return;
    cleanup();
    if(complete&&sample&&owner===scope())compare(sample.finish());
    if(owner===scope())finish({...stageResult(piece,group,complete),stopReason:complete?null:stopReason});
  }
  document.addEventListener("visibilitychange",hidden);
  window.addEventListener("piano:port-lost",lost);
  app.midiProbe=attack;
  app.midiRelease=lift;
  app.disposeWithPanel(()=>end(false,"Окно закрыто"));
  void Promise.resolve(audio.resume()).then(()=>{
    if(closed)return;
    zero=audio.context.currentTime+count;playing=true;
    tick();timer=window.setInterval(tick,36);
  }).catch(()=>{if(!closed){app.notify("Проверьте звук на устройстве.");end(false);}});
  return cleanup;
}
