import { node,action } from "./elements.js";

// A short exercise keeps a way back to the original selection. It does not
// enable the infinite loop or change the user's metronome/count-in preference.
export function drillController(app) {
  const {state,doc,elements}=app;
  let origin=null;
  let passes=[];
  const recap=node("div",elements.resultCard,"","drillRecap");
  document.getElementById("resultMetrics").after(recap);
  const strip=node("div",elements.rollArea,"","drillStrip");
  const progress=node("span",strip);
  progress.setAttribute("role","status");
  action(strip,"Вернуться к пьесе",restore);
  const back=document.getElementById("resultReturn");
  back.addEventListener("click",restore);
  function clear() {
    if(origin) {
      state.currentRepeat=1;
      state.repeatCount=1;
      state.passCountIn=undefined;
    }
    origin=null;
    passes=[];
    recap.hidden=true;
    strip.hidden=true;
    back.hidden=true;
  }
  clear();

  function start(index,hand,tempo,leadIn) {
    const restoreTo=origin || {song:doc.song,position:app.drafts.position(),loop:app.loopEnabled()};
    app.prepare();
    app.tools.backing.pause();
    app.setPracticeMode("practice");
    app.setHandMode(hand);
    app.selectBarRange(index,index);
    app.setTempoPercent(tempo);
    elements.chunkSelect.dispatchEvent(new Event("change"));
    origin=restoreTo;
    app.startPlayback({passes:3,leadIn});
  }
  function score(summary,tempo) {
    if(!origin || state.repeatCount!==3 || state.currentRepeat!==passes.length+1) return;
    passes.push({accuracy:summary.accuracy,tempo});
    recap.replaceChildren();
    for(const [i,r] of passes.entries()) {
      const cell=node("span",recap,(i+1)+" · темп "+r.tempo+" %");
      node("strong",cell,r.accuracy+" %");
    }
  }
  function update() {
    if(!origin) return;
    if(origin.song!==doc.song) {clear();return;}
    const finished=!elements.resultCard.hidden;
    strip.hidden=finished;
    back.hidden=!finished;
    recap.hidden=!finished || passes.length<2;
    if(!finished) {
      const label=state.repeatCount===3 ? "Повтор "+state.currentRepeat+" из 3" : "Разбор";
      progress.textContent=label+" · "+state.tempoPercent+" %";
    }
  }
  function restore() {
    if(!origin || origin.song!==doc.song) return clear();
    const {position,loop}=origin;
    clear();
    app.close();
    app.hideResultCard();
    if(state.paused || state.playing) app.stopPlayback();
    app.resetBarSelection();
    app.setHandMode(position.hand);
    app.setPracticeMode(position.mode);
    app.setTempoPercent(position.tempo);
    app.setLoopEnabled(loop);
    if(position.chunk==="__bars__" && position.range) {
      app.selectBarRange(position.range.startBar,position.range.endBar);
    } else {
      elements.chunkSelect.value=position.chunk;
      if(!elements.chunkSelect.value) elements.chunkSelect.value="__full__";
    }
    elements.chunkSelect.dispatchEvent(new Event("change"));
    app.seekToBeat(position.beat);
    app.drafts.snapshot();
    app.updateUi();
    app.draw();
    app.notify("Вернулись к пьесе. Темп и фрагмент восстановлены.");
  }
  return {start,clear,update,restore,score,active:()=>!!origin};
}
