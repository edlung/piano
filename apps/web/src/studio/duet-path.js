import {action,hands,node} from "./elements.js";
import {otherHand} from "./duet-score.js";

// Finite automatic series: both hands must pass individually before joining.
export function nextPart(run,summary) {
  const {hand}=run;
  const passed=summary.accuracy>=85 && summary.extras<=Math.floor(summary.expected*.1);
  const learned=new Set(run.learned);
  let next=hand;
  if(hand==="both" && !passed) {
    const weight={left:0,right:0};
    for(const b of summary.insight?.bars??[]) {
      weight.left+=b.left;weight.right+=b.right;
    }
    next=weight.left>weight.right?"left":weight.right>weight.left?"right":run.weak??"left";
    learned.delete(next);
  } else if(hand!=="both" && passed) {
    learned.add(hand);
    next=learned.size>=2?"both":otherHand(hand);
  }
  const failures=passed?0:(run.failures??0)+1;
  const count=(run.count??0)+1;
  return {hand:next,weak:passed?run.weak:next,learned:[...learned],failures,count,
    done:hand==="both" && passed,stop:failures>=2 || count>=7};
}

export function support(run,position) {
  if(!run?.smart || run.hand==="both") return 1;
  const t=Math.max(0,Math.min(position,1));
  const start=run.failures ? 1 : run.learned?.length ? .8 : 1;
  return start*(1-.75*t*t*(3-2*t));
}

export function transition(parent,go) {
  let timer=0;
  const box=node("div",parent,"","autoPart");
  const status=node("span",box);
  const cancel=action(box,"Остановить",()=>stop(true));
  cancel.setAttribute("aria-label","Остановить автопереход");
  box.hidden=true;
  function stop(announce=false) {
    if(timer) {
      clearInterval(timer);timer=0;
      if(announce) status.textContent="Автопереход остановлен";
    }
    cancel.hidden=true;
    if(!announce) box.hidden=true;
  }
  function show(plan) {
    stop();
    box.hidden=false;
    if(plan.done) {status.textContent="Готово · Обе партии сыграны";return;}
    if(plan.stop || document.hidden) {status.textContent="Пауза · Выберите следующую партию";return;}
    cancel.hidden=false;
    const end=performance.now()+4000;
    function tick() {
      if(document.hidden || document.querySelector("dialog[open]")) return stop(true);
      const remaining=Math.ceil((end-performance.now())/1000);
      if(remaining>0) status.textContent="Дальше · "+hands[plan.hand]+" · "+remaining+" с";
      else {stop();go(plan);}
    }
    timer=window.setInterval(tick,180);tick();
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden && timer) stop(true);});
  document.addEventListener("pointerdown",e=>{if(timer && !cancel.contains(/** @type {Node} */(e.target)))stop(true);},true);
  document.addEventListener("keydown",()=>{if(timer)stop(true);},true);
  window.addEventListener("blur",()=>{if(timer)stop(true);});
  return {show,stop};
}
