import { action,node,hands } from "./elements.js";
import { savePosition,returnToScore } from "./return-to-score.js";
import { duetSound } from "./duet-sound.js";
import { duetScore,otherHand,clampVolume } from "./duet-score.js";
import { renderDuet } from "./duet-view.js";

const LEVEL="piano-trainer:duet-level:v1";
function savedLevel() {
  try {
    const value=localStorage.getItem(LEVEL);
    return value==null?60:clampVolume(Number(value));
  } catch {return 60;}
}

export function duetController(app) {
  const {doc,state,elements}=app;
  const sound=duetSound(app.audio,doc);
  let level=savedLevel(),muted=false,current=null;
  sound.mix(level);
  const strip=node("div",elements.rollArea,"","duetStrip");
  const mixing=node("div",strip,"","duetMix");
  const mute=action(mixing,"",()=>{
    if(level===0) change(60);
    else {muted=!muted;updateMix();}
  },"duetMute");
  const slider=/** @type {HTMLInputElement} */(node("input",mixing));
  slider.type="range";slider.min="0";slider.max="100";slider.step="5";
  slider.setAttribute("aria-label","Громкость второй партии");
  slider.oninput=()=>change(Number(slider.value));
  const bothLabel=node("span",strip,"Обе руки","duetBoth");
  action(strip,"К пьесе",restore,"duetBack");
  const recap=node("div",elements.resultCard,"","duetRecap");
  elements.resultCard.querySelector(".resultStudy").before(recap);
  recap.setAttribute("role","group");
  recap.setAttribute("aria-label","Последние результаты дуэта");
  const row=node("div",recap,"","duetScores");
  const buttons=node("div",recap,"","duetOptions");
  const swap=action(buttons,"Сменить руку",()=>again(current.hand==="both"?"left":otherHand(current.hand)));
  const together=action(buttons,"Обеими руками",()=>again(current.hand==="both"?"right":"both"));
  action(buttons,"К пьесе",restore);
  function clear() {
    if(current) {
      sound.release();
      muted=false;sound.mix(level);
      state.passCountIn=undefined;
    }
    current=null;strip.hidden=true;recap.hidden=true;
  }
  clear();

  function valid() {
    return current && current.origin.song===doc.song && current.version===doc.version &&
      elements.modeSelect.value==="practice" && elements.handModeSelect.value===current.hand;
  }
  function updateMix() {
    sound.mix(level,muted);
    slider.value=String(muted?0:level);
    slider.setAttribute("aria-valuetext",(muted?0:level)+" %");
    const silent=muted || !level;
    mute.setAttribute("aria-pressed",String(silent));
    mute.setAttribute("aria-label",silent?"Включить вторую партию":"Выключить вторую партию");
    const partner=current?.hand==="right"?"Левая":"Правая";
    mute.textContent=partner+" · "+(silent?"выкл.":level+" %");
  }
  function change(n) {
    level=clampVolume(n);muted=false;
    try {localStorage.setItem(LEVEL,String(level));} catch { /* tab only */ }
    updateMix();
  }
  function update() {
    if(!current) return;
    if(!valid()) return clear();
    const hasResult=!elements.resultCard.hidden;
    strip.hidden=hasResult;
    recap.hidden=!hasResult;
    const both=current.hand==="both";
    mixing.hidden=both;bothLabel.hidden=!both;
    strip.dataset.hand=both?"both":otherHand(current.hand);
    if(!hasResult) return;
    row.replaceChildren();
    for(const side of ["left","right","both"]) {
      const cell=node("span",row,hands[side]);
      if(current.hand===side) cell.className="current";
      const score=current.scores[side];
      node("strong",cell,score?score.accuracy+" %":"—");
      if(score) node("small",cell,"темп "+score.tempo+" %");
    }
    swap.textContent=current.hand==="left"?"Сыграть правой":"Сыграть левой";
    together.textContent=both?"Сыграть правой":"Обеими руками";
  }

  function begin(config,prior=null) {
    const {first,last,hand,tempo,leadIn}=config;
    const score=duetScore(doc,first,last);
    if(!score?.playable) {app.notify("Выберите такты с нотами для обеих рук.");return;}
    const origin=prior?.origin || current?.origin || savePosition(app);
    const keepMute=!!current && muted;
    app.prepare();
    app.tools.backing.pause();
    app.setPracticeMode("practice");
    app.setHandMode(hand);
    app.selectBarRange(first,last);
    app.setTempoPercent(tempo);
    elements.chunkSelect.dispatchEvent(new Event("change"));
    current={first,last,hand,tempo,leadIn,score,origin,version:doc.version,scores:prior?.scores??{}};
    muted=keepMute;updateMix();update();
    app.startPlayback({leadIn});
  }
  function again(hand) {
    if(valid()) begin({...current,hand,tempo:state.tempoPercent},current);
  }
  function restore() {
    const origin=current?.origin;
    clear();
    returnToScore(app,origin);
  }
  function score(summary,tempo) {
    if(valid()) current.scores[current.hand]={accuracy:summary.accuracy,tempo};
  }
  function notes() {
    if(!valid()) return null;
    return current.hand==="both"?[]:current.score[otherHand(current.hand)];
  }
  function play(events) {
    if(!valid() || current.hand==="both") return;
    sound.schedule(events,current.hand,state.tempoPercent/100,current.score.end);
  }
  function metadata() {
    return valid()?{duet:{hand:current.hand,partner:current.hand==="both"?null:otherHand(current.hand)}}:{};
  }
  function render(panel) {
    const config=valid()?current:null;
    renderDuet(panel,app,{begin,sound,level:muted?0:level,change,config});
  }
  return {render,clear,update,score,notes,play,metadata,active:()=>!!valid(),
    finish:()=>{if(current)sound.release();},leadIn:()=>valid()?current.leadIn:undefined};
}
