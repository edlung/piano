import {node,action,hands} from "./elements.js";
import {boundaries,recurringBoundary,timingAtLines} from "./passages.js";
import {savePosition,returnToScore} from "./return-to-score.js";
import {preview} from "./listen.js";
import {storeRecital} from "./repertoire.js";

export function workshop(app) {
  const {doc,elements,state}=app;
  let run=null;
  const badge=node("div",elements.rollArea,"","pathStrip");
  const name=node("strong",badge);
  action(badge,"К пьесе",restore);
  const recap=node("div",elements.resultCard,"","pathRecap");
  elements.resultCard.querySelector(".resultStudy").before(recap);
  const feedback=node("small",recap);
  const next=action(recap,"",advance);
  action(recap,"К пьесе",restore);
  const fix=action(recap,"",()=>{
    if(!blind())return;
    const control={...run,paused:false,text:null,missed:undefined};
    const bar=run.missed;
    app.run({first:bar,last:bar,mode:"wait",hand:"both",leadIn:false,tempo:Math.max(40,run.tempo-20),
      beforePlay:()=>{name.textContent="Разбор · такт "+(bar+1);run={...control,kind:"repair",control};}});
  },"fixMiss primaryButton");
  fix.hidden=true;
  const check=action(recap,"Проверить клавиатуру",()=>app.open("device"));
  const back=action(recap,"К заданию",()=>app.day.quickStart());
  const slower=action(recap,"Медленнее",()=>start({...run,tempo:Math.max(40,run.tempo-15),wins:0,failures:0}));
  function clear() {
    fix.hidden=true;
    if(run) {
      document.body.classList.remove("pathPlaying","recital");
      state.passCountIn=undefined;
    }
    run=null;badge.hidden=recap.hidden=true;
  }
  clear();
  function restore() {
    const origin=run?.origin;
    if(valid() && (state.playing||state.paused)) app.stopPlayback({showPartial:true});
    clear();
    returnToScore(app,origin);
  }
  function valid() {return run && run.origin.song===doc.song && run.version===doc.version;}
  function blind() {return valid() && run.kind==="recital";}
  function windowFor(chunk) {
    if(!valid() || run.kind!=="short") return chunk;
    return {...chunk,startBeat:run.pair.startBeat,endBeat:Math.min(chunk.endBeat,run.pair.endBeat)};
  }
  function start(config) {
    const {kind,hand,tempo,leadIn,pair}=config;
    const origin=run?.origin??savePosition(app);
    app.prepare();
    app.tools.backing.pause();
    app.setPracticeMode("practice");app.setHandMode(hand);
    if(pair) app.selectBarRange(pair.bar,pair.bar+1);
    app.setTempoPercent(tempo);
    elements.chunkSelect.dispatchEvent(new Event("change"));
    run={...config,id:crypto.randomUUID(),origin,version:doc.version,changed:false};
    state.beatAtStart=app.selectedChunk().startBeat;
    name.textContent=kind==="recital"?"Контроль · "+tempo+" %":
      (kind==="short"?"Стык · "+config.wins+"/2":"Вместе")+" · Такты "+(pair.bar+1)+"–"+(pair.bar+2);
    if(config.linked)app.day.attachBridge(config.linked);
    if(config.goal)app.tools.recorder.capture();
    app.startPlayback({leadIn});
  }
  function update() {
    if(!valid()) return clear();
    const active=elements.resultCard.hidden;
    badge.hidden=!active;recap.hidden=active;
    document.body.classList.toggle("pathPlaying",active);
    document.body.classList.toggle("recital",active && blind());
  }
  function grade(notes,mode) {
    const transitions=timingAtLines(notes,app.practice.evaluation.timingErrorsByNote,
      beat=>doc.barIndexAtBeat(beat),beat=>state.attempt.secondsAt(doc.timeMap,beat),mode);
    if(!valid()) return transitions.length?{transitions}:{};
    if(run?.kind==="repair")return {transitions,support:"miss",passage:{short:true,bar:run.missed}};
    if(blind()) return {transitions,recital:{id:run.id,target:run.tempo,goalSpec:run.goal,paused:!!run.paused,stable:!run.changed && state.tempoPercent===run.tempo}};
    return {transitions,passage:{short:run.kind==="short",bar:run.pair.bar,stable:!run.changed}};
  }
  function score(result,tempo) {
    if(!valid()) return;
    const info=result.insight;
    if(run.kind==="repair") {
      run.text="Разбор такта "+(run.missed+1)+" · Исходная попытка сохранена";
    } else if(info.recital) {
      run.missed=info.recital.missedBar;
      const saved=storeRecital(app,result,tempo);
      run.text=info.recital.silent?"Темп "+tempo+" %":(info.recital.complete && result.hits===result.expected?"Полное исполнение · ":"")+
        "Темп "+tempo+" % · Ритм "+(info.rhythm==null?"—":info.rhythm+" %")+(saved?". "+saved:"");
    } else if(info.passage) {
      const measured=info.transitions.find(t=>t.bar===run.pair.bar);
      const good=measured && Math.abs(measured.ms)<=85 && result.accuracy>=90 && !result.extras && !run.changed;
      run.failures=good?0:(run.failures??0)+1;
      if(run.kind==="short") run.wins=good?run.wins+1:0;
      run.text=(run.kind==="short"?"Стык · "+run.wins+"/2":"Оба такта")+" · "+
        (!measured?"сыграйте оба созвучия":(run.changed?"Темп изменился":(run.before!=null?"Было "+run.before+" → ":"")+
          measured.ms+" мс"));
    }
  }
  function result(summary) {
    if(!valid()) return;
    update();
    next.hidden=!summary?.insight?.passage || run.kind==="joined";
    next.textContent=run.wins>=2?"Сыграть оба такта":"Повторить стык";
    fix.hidden=!(blind() && Number.isInteger(run.missed));
    if(!fix.hidden)fix.textContent="Разобрать такт "+(run.missed+1);
    if(run.kind==="repair"){
      next.hidden=false;
      next.textContent="Вернуться к контролю";
    }
    check.hidden=!summary?.insight?.recital?.silent;
    back.hidden=!run.linked;
    slower.hidden=!(run.failures>=2);
    feedback.textContent=run.text??"Репетиция";
  }
  function advance() {
    if(valid() && run.kind==="repair")return start(run.control);
    if(valid() && !blind()) start({...run,kind:run.wins>=2?"joined":"short"});
  }
  function render(panel) {
    const {sessions}=app.guide.current();
    const suggestion=recurringBoundary(sessions);
    const block=node("section",panel,"","studioBlock");
    node("h3",block,"Переходы между тактами");
    const side=node("div",block,"","labButtons");
    const options=node("div",block,"","studioLine");
    const choose=/** @type {HTMLSelectElement} */(node("select",options));
    choose.setAttribute("aria-label","Стык тактов");
    const text=node("small",block);
    const lead=node("label",block,"","carryHistory");
    const count=/** @type {HTMLInputElement} */(node("input",lead));
    count.type="checkbox";count.checked=true;
    node("span",lead,"Такт отсчёта");
    const tempo=suggestion?.tempo??state.tempoPercent;
    const begin=action(block,"Повторить за тренажёром",()=>{
      const pair=pairs[Number(choose.value)];
      const before=lastDelay(pair.bar);
      start({kind:"short",pair,hand,tempo,leadIn:count.checked,wins:0,before});
    },"primaryButton");
    let pairs=[],hand=suggestion?.hand??"both";
    const player=preview(app,block,"Послушать переход",()=>{
      const pair=pairs[Number(choose.value)];
      return {notes:doc.onsetsIn(pair.startBeat,pair.endBeat,hand),first:pair.startBeat,last:pair.endBeat,tempo};
    });
    const listen=block.querySelector(".clipPreview");
    function lastDelay(bar) {
      return [...sessions].reverse().find(s=>s.tempo===tempo && s.insight.hand===hand &&
        s.insight.transitions?.some(p=>p.bar===bar))?.insight.transitions.find(p=>p.bar===bar)?.ms;
    }
    function show() {
      player.stop();
      const pair=pairs[Number(choose.value)];
      choose.disabled=begin.disabled=listen.disabled=!pair;
      if(!pair) {text.textContent="Для этой партии нет соседних созвучий по обе стороны тактовой черты.";return;}
      const late=lastDelay(pair.bar);
      text.textContent=(suggestion?.bar===pair.bar && suggestion.hand===hand?"Здесь повторяется задержка. ":"")+
        "Темп "+tempo+" %"+(late==null?"":" · последний сдвиг "+late+" мс")+
        ". Сыграйте стык дважды подряд с точностью от 90 % и сдвигом до 85 мс. Затем соедините оба такта.";
    }
    function load(part) {
      hand=part;
      for(const b of side.children) b.setAttribute("aria-pressed",String(b.textContent===hands[hand]));
      pairs=boundaries(doc.onsetsIn(0,doc.endBeat(),hand),b=>doc.barIndexAtBeat(b));
      choose.replaceChildren();
      for(const [i,p] of pairs.entries()) {
        const opt=/** @type {HTMLOptionElement} */(node("option",choose,"Такты "+(p.bar+1)+" → "+(p.bar+2)));
        opt.value=String(i);opt.selected=p.bar===suggestion?.bar;
      }
      show();
    }
    for(const h of ["right","left","both"]) action(side,hands[h],()=>load(h));
    choose.onchange=show;
    load(hand);
  }
  function interrupted() {
    if(!blind())return;
    const {hits,misses,extras}=app.practice.stats;
    if(!(hits+misses+extras))return;
    storeRecital(app,{expected:hits+misses||1,accuracy:Math.round(100*hits/Math.max(1,hits+misses)),
      insight:{rhythm:null,flow:null,recital:{id:run.id,complete:false,qualified:false,label:"Репетиция · остановка"}}},state.attempt.minimumTempo);
  }
  function retry() {
    if(!blind())return false;
    start({...run,paused:false,text:null});
    return true;
  }
  function boundary(row) {
    const {sessions}=app.guide.current();
    const point=recurringBoundary(sessions.filter(r=>r.tempo===row.target && r.insight?.hand===row.hand));
    if(!point || point.bar<row.first || point.bar>=row.last)return;
    return point;
  }
  function offer(parent,row) {
    const point=boundary(row);
    if(!point)return;
    const pair=boundaries(doc.onsetsIn(0,doc.endBeat(),row.hand),b=>doc.barIndexAtBeat(b)).find(p=>p.bar===point.bar);
    if(pair)action(parent,"Отработать стык "+(point.bar+1)+"–"+(point.bar+2),()=>
      start({kind:"short",pair,hand:row.hand,tempo:row.target,leadIn:true,wins:0,before:point.ms,linked:row.id}));
  }
  return {render,grade,blind,concealed:()=>app.journey?.concealed()||blind()&&!run.goal?.reading,windowFor,clear,update,score,result,offer,boundary,interrupted,retry,
    pause:()=>{if(valid())run.paused=true;},
    changed:tempo=>{if(valid() && (state.playing||state.paused) && run.tempo!==tempo) run.changed=true;},
    recital:(tempo,leadIn,goal=null)=>start({kind:"recital",hand:"both",tempo,leadIn,goal})};
}
