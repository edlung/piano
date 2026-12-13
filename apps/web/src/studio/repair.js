import {loadHistory} from "../practice-history.js";
import {scope} from "./import-cache.js";
import {action,node,hands,rangeName} from "./elements.js";
import {boundaries} from "./passages.js";
import {savePosition,returnToScore} from "./return-to-score.js";
import {evidence,recurrent,correction,comparison,signature,sameExercise} from "./repetition.js";

export function repairController(app) {
  const {doc,elements,state}=app;
  const panel=node("section",elements.resultCard,"","repairPanel");
  elements.resultCard.querySelector(".resultStudy").before(panel);
  let run=null,feedback=null;
  panel.hidden=true;
  function valid(r) {
    return r && r.owner===scope() && r.origin.song===doc.song && r.version===doc.version;
  }
  function clear() {
    if(run)elements.metronomeToggle.checked=run.metro;
    run=feedback=null;
    panel.hidden=true;
  }
  function windowFor(chunk) {
    if(!valid(run) || run.check || !run.pair)return chunk;
    return {...chunk,startBeat:run.pair.startBeat,endBeat:run.pair.endBeat};
  }
  function grade(notes,mode) {
    const errors=app.practice.evaluation.timingErrorsByNote;
    const seconds=b=>state.attempt.secondsAt(doc.timeMap,b);
    const observations=evidence(notes,errors,mode,b=>doc.barIndexAtBeat(b),seconds);
    const data={observations,varied:state.attempt.changedTempo};
    if(!valid(run))return data;
    const {spot,check}=run;
    if(!check)return {...data,support:spot.kind,passage:{short:true,bar:spot.bar,stable:!data.varied}};
    const n=notes.find(n=>n.hand===spot.hand && n.pitch===spot.pitch && Math.round(n.startBeat*960)===spot.tick);
    if(!n)return data;
    const delta=errors.get(n.id);
    const hit=Number.isFinite(delta);
    const ms=mode==="practice" && hit?Math.round((seconds(n.startBeat+delta)-seconds(n.startBeat))*1000):null;
    return {...data,recheck:{key:spot.key,hit,delta:hit?delta:null,ms}};
  }
  function launch(r,check,easy=false) {
    if(!valid(r))return;
    const {target,spot}=r;
    const isBeat=spot.kind!=="miss" && !easy;
    const task=check?{...target,leadIn:target.mode==="practice"}:{
      hand:spot.hand,first:spot.bar,last:spot.bar+(r.pair?1:0),
      mode:isBeat?"practice":"wait",leadIn:isBeat,tempo:Math.max(40,target.tempo-(easy?30:15)),
    };
    app.run({...task,beforePlay:()=>{
      run={...r,check,easy};
      elements.metronomeToggle.checked=check?r.metro:isBeat;
      if(!check && r.pair)state.beatAtStart=state.waitBeat=r.pair.startBeat;
    }});
  }
  function defer(r) {
    if(!valid(r))return;
    clear();
    returnToScore(app,r.origin);
  }
  function score(summary,tempo) {
    const row={...summary,tempo};
    const info=summary.insight;
    const target=signature(row);
    feedback=null;
    if(valid(run)) {
      const {spot,check}=run;
      if(!check) {
        const point=info?.transitions?.find(t=>t.bar===spot.bar);
        const steady=run.easy || spot.kind==="miss" || (spot.kind==="bridge"?
          point && Math.abs(point.ms)<=85:!info?.observations?.some(t=>t.kind==="late"));
        const good=summary.hits===summary.expected && !summary.extras && steady;
        if(!good)run.failures++;
        feedback={kind:"practice",summary,r:run,good};
      } else {
        const match=sameExercise(run.target,target) && tempo===run.target.tempo;
        const measurement=match?correction(row,spot):null;
        feedback={kind:"check",summary,r:run,measurement,
          change:match?comparison([run.base],row):"Темп или фрагмент изменился. Контроль не сопоставим."};
      }
      return;
    }
    if(!target || info.recital || info.passage || doc.song?.exerciseKind)return;
    const rows=loadHistory(localStorage).filter(r=>r.documentId===doc.documentId);
    const spot=recurrent(rows);
    if(!spot) {
      if(info.dailyControl)feedback={kind:"baseline",summary,change:comparison(rows.slice(0,-1),row)};
      return;
    }
    const pair=spot.kind==="bridge"?boundaries(doc.allNotes().filter(n=>spot.hand==="both" || n.hand===spot.hand),
      beat=>doc.barIndexAtBeat(beat)).find(p=>p.bar===spot.bar):null;
    if(spot.kind==="bridge" && !pair)return;
    const origin=savePosition(app);
    origin.position.tempo=tempo;
    const r={spot,target,pair,origin,version:doc.version,owner:scope(),base:row,failures:0,metro:elements.metronomeToggle.checked};
    feedback={kind:"offer",summary,r};
  }
  function outcome(result) {
    panel.hidden=true;
    if(!feedback || feedback.summary!==result)return;
    panel.replaceChildren();
    const {kind,r,good,measurement,change}=feedback;
    if(kind==="baseline") {
      if(change){node("small",panel,change);panel.hidden=false;}
      return;
    }
    if(!valid(r))return;
    const {spot,target}=r;
    panel.hidden=false;
    const title=spot.kind==="bridge"?"Пауза на стыке "+(spot.bar+1)+"–"+(spot.bar+2):
      (spot.kind==="miss"?"Пропуск ":"Позднее вступление ")+app.pitchName(spot.pitch)+" · такт "+(spot.bar+1)+" · "+hands[spot.hand];
    node("strong",panel,title);
    if(kind==="offer") {
      const tip=spot.kind==="bridge"?"Соедините последнее и первое созвучия двух тактов.":spot.kind==="late"?
        "Повторите партию с отсчётом и метрономом.":"Найдите ноту одной рукой в режиме ожидания.";
      node("small",panel,"В "+spot.times+" из "+spot.total+" сопоставимых проходов. "+tip);
      action(panel,"Исправить трудное место",()=>launch(r,false),"primaryButton repairStart");
      action(panel,"Пропустить",()=>{panel.hidden=true;});
    } else if(kind==="practice") {
      node("small",panel,(good?"Получилось. ":"Попробуйте ещё раз. ")+"Упражнение не идёт в зачёт. "+
        rangeName(target.first,target.last)+" · "+hands[target.hand]+" · "+target.tempo+" %");
      if(!good)action(panel,"Ещё один повтор",()=>launch(r,false,r.easy),"repairRepeat");
      if(!good && r.failures>=2)action(panel,"Упростить · без спешки",()=>launch(r,false,true),"repairEase");
      action(panel,"Повторить контроль",()=>launch(r,true),"primaryButton repairCheck");
      action(panel,"Отложить",()=>defer(r));
    } else {
      const delta=measurement?.ms!=null && spot.ms!=null?" · "+spot.ms+" → "+measurement.ms+" мс":"";
      node("small",panel,(measurement?measurement.ok?"Ошибка не повторилась":"Пока есть затруднение":"Нет сопоставимого замера")+delta);
      node("small",panel,change);
      if(!measurement?.ok)action(panel,"Повторить упражнение",()=>launch(r,false));
      action(panel,"Вернуться к пьесе",()=>defer(r));
    }
  }
  return {grade,clear,windowFor,score,outcome,hide(){panel.hidden=true;}};
}
