import { staffDisplay } from "./score.js";
import { node,action } from "../studio/elements.js";

export function performanceView(app) {
  const {elements,state,motion,doc}=app;
  const staff=staffDisplay(app);
  const exit=action(document.body,"Выйти из концерта",()=>concert(false),"endConcert");
  const sustain=node("div",elements.rollArea,"","sustainMeter");
  sustain.hidden=true;
  sustain.setAttribute("aria-label","Педаль");
  let inConcert=false,ownsScreen=false;
  function focus() {
    if(!motion.enabled) {app.notify("Фокус доступен в интерфейсе Motion.");return;}
    concert(true);
    exit.textContent="Выйти из фокуса";
    if(!document.fullscreenElement && document.documentElement.requestFullscreen) {
      ownsScreen=true;
      document.documentElement.requestFullscreen().then(()=>{
        if(!inConcert && document.fullscreenElement) document.exitFullscreen().catch(()=>{});
      }).catch(()=>{ownsScreen=false;});
    }
    exit.focus({preventScroll:true});
  }
  document.addEventListener("fullscreenchange",()=>{
    if(ownsScreen && !document.fullscreenElement) concert(false);
  });
  function concert(yes) {
    if(inConcert===yes) return;
    inConcert=yes;
    if(!yes) {
      exit.textContent="Выйти из концерта";
      if(ownsScreen && document.fullscreenElement) document.exitFullscreen().catch(()=>{});
      ownsScreen=false;
    }
    document.body.classList.toggle("concertMode",yes);
    window.dispatchEvent(new Event("resize"));
  }
  window.addEventListener("keydown",e=>{
    if(inConcert && e.key==="Escape") {
      e.preventDefault();e.stopImmediatePropagation();concert(false);
    }
  },true);
  function tick(beat) {
    staff.draw(beat);
    const events=doc.song?.pedalEvents??[];
    let lo=0,hi=events.length;
    while(lo<hi){ const mid=(lo+hi)>>1;if(events[mid].beat<=beat)lo=mid+1;else hi=mid; }
    const down=lo>0 && events[lo-1].value>=64;
    const actual=document.body.classList.contains("midiPedal");
    sustain.hidden=!(down || actual);
    if(!sustain.hidden) {
      const label=actual ? down?"Педаль · вместе":"Педаль · вы" : "Педаль · ноты";
      if(sustain.dataset.caption!==label) {
        sustain.dataset.caption=label;sustain.setAttribute("aria-label",label);
        sustain.classList.toggle("matched",actual && down);
      }
      const span=down && events[lo] ? Math.max(.01,events[lo].beat-events[lo-1].beat) : 1;
      sustain.style.setProperty("--pedal",String(actual || !events[lo]?1:(events[lo].beat-beat)/span));
    }
  }
  function hit(pitch) {
    if(!motion.enabled || motion.reduced || !motion.sparks || !elements.keyboard.animate) return;
    const key=elements.keyboard.querySelector('[data-pitch="'+pitch+'"]');
    if(!key || elements.rollArea.querySelectorAll(".noteFlare").length>36) return;
    const box=key.getBoundingClientRect(),roll=elements.rollArea.getBoundingClientRect();
    for(let i=0;i<7;i++){
      const spark=node("i",elements.rollArea,"","noteFlare"+(i===0?" ripple":""));
      spark.style.left=box.x+box.width/2-roll.x+"px";
      spark.style.top=box.y-roll.y+"px";
      const dx=(i-3.5)*12;
      const fx=spark.animate(i?[
        {transform:"translate(0,0)",opacity:1},
        {transform:"translate("+dx+"px,"+(-35-i%3*20)+"px)",opacity:.88,offset:.6},
        {transform:"translate("+dx*1.4+"px,-54px) scale(.2)",opacity:0}
      ]:[{transform:"scale(.08)",opacity:.9},{transform:"scale(1)",opacity:0}],
      {duration:i?500+i*21:450,easing:"ease-out"});
      fx.onfinish=fx.oncancel=()=>spark.remove();
    }
  }
  function celebrate(summary) {
    if(motion.reduced || !motion.enabled || !elements.resultCard.animate) return;
    elements.resultStars?.animate([{opacity:.3,scale:".72"},{opacity:1,scale:"1.1",offset:.55},{scale:"1"}],{duration:480});
    if(summary.accuracy>=90)elements.resultCard.animate([{boxShadow:"0 0 46px #83ffdb64"},{boxShadow:"0 0 0 transparent"}],{duration:1200});
  }
  return {focus,tick,hit,staff,concert,celebrate,active:()=>inConcert};
}
