import {traceBuffer} from "../motion/touch-trace.js";
import {loadHistory} from "../practice-history.js";
import {node,action} from "./elements.js";

export function samePass(a,b) {
  return a && b && a.mode===b.mode && a.score===b.score && a.hand===b.hand &&
    a.first===b.first && a.last===b.last && a.memory?.stage===b.memory?.stage &&
    Boolean(a.memory?.assisted)===Boolean(b.memory?.assisted) && a.duet?.partner===b.duet?.partner && !!a.duet?.smart===!!b.duet?.smart;
}
export function feedback(app) {
  const {elements,doc,state}=app;
  const hint=node("div",elements.rollArea,"","timingHint");
  const text=node("span",hint);
  const track=node("div",hint);
  const pin=node("i",track);
  const details=elements.resultCard.querySelector(".resultDetails");
  const series=node("section",details,"","passTrend");
  details.querySelector("summary").after(series);
  let timeout=0;
  const traces=traceBuffer();
  function hide() {clearTimeout(timeout);hint.hidden=true;}
  function clear() {traces.clear();hide();}
  clear();
  function rhythm(result,pitch,velocity,beatNow) {
    if(elements.modeSelect.value!=="practice" || app.memory.active() || document.body.classList.contains("recital")) return;
    traces.attack(pitch,velocity,beatNow,result.note);
    if(!result.note) return;
    const offset=result.timingErrorBeats;
    const beat=result.note.startBeat;
    const seconds=b=>state.attempt.secondsAt(doc.timeMap,b);
    const ms=Math.abs(Math.round((seconds(beat+offset)-seconds(beat))*1000));
    const aligned=Math.abs(offset)<=.14;
    text.textContent=aligned?"В ритме":(offset<0?"Раньше на ":"Позже на ")+ms+" мс";
    if(velocity!=null) text.textContent+=" · MIDI "+velocity;
    hint.classList.toggle("early",!aligned && offset<0);
    hint.classList.toggle("aligned",aligned);
    pin.style.left=Math.min(97,Math.max(3,50+offset*100))+"%";
    hint.hidden=false;clearTimeout(timeout);
    timeout=window.setTimeout(hide,800);
  }
  function result(summary) {
    clear();
    series.replaceChildren();
    const insight=summary.insight;
    series.hidden=!insight;
    if(!insight) return;
    const rows=loadHistory(localStorage).filter(r=>r?.documentId===doc.documentId && !r.partial &&
      samePass(r.insight,insight)).slice(-10);
    const item=rows.at(-1),prior=rows.at(-2);
    if(!item) return;
    const diff=item.accuracy-(prior?.accuracy??item.accuracy);
    const caption=prior?"Точность "+prior.accuracy+" → "+item.accuracy+" %":"Первый проход · "+item.accuracy+" %";
    node("strong",series,caption+(diff>0?" ↑":diff<0?" ↓":""));
    const graph=node("div",series,"","trendBars");
    for(const r of rows) {
      const bar=node("i",graph);
      bar.style.height=Math.max(5,r.accuracy)+"%";
      bar.title=r.accuracy+" % · темп "+r.tempo+" %";
    }
    node("small",series,prior?"Темп "+prior.tempo+" → "+item.tempo+" %":"Темп "+item.tempo+" %");
    action(series,"Карта освоения",()=>app.open("mastery"),"linkButton");
  }
  return {rhythm,result,clear,traces,release:p=>traces.release(p,app.currentBeat())};
}
