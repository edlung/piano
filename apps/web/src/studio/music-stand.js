import {equipment} from "./equipment.js";
import {node,action,hands,rangeName} from "./elements.js";
import {pitchName} from "../piano-utils.js";

export function musicStand(app){
  const {elements,state,doc}=app;
  const root=node("aside",elements.rollArea,"","practiceStand");
  root.hidden=true;root.setAttribute("aria-label","Пюпитр");
  const header=node("div",root,"","standLines");
  const now=node("strong",header),next=node("span",header);
  const status=node("small",root);status.setAttribute("role","status");
  const keys=node("div",root,"","standButtons");
  let stamp="",last=null,focus=null;
  const kit=equipment(app);
  function describe(i,hand,hidden){
    if(i>=doc.barCount())return "Конец пьесы";
    const tags=doc.provenance?.piano17?.tags;
    const part=Array.isArray(tags)&&tags.find(t=>t?.first<=i&&i<=t.last);
    const name=part?part.title+" · "+rangeName(part.first,part.last)+" · "+(i+1):"Такт "+(i+1);
    if(hidden)return name;
    const a=doc.beatAtBarIndex(i);
    const notes=doc.onsetsIn(a,Math.min(doc.endBeat(),doc.beatAtBarIndex(i+1)),hand);
    if(!notes.length)return name+" · выдержать";
    const first=notes[0].startBeat;
    return name+(first>a+.15?" · пауза "+Number((first-a).toFixed(2))+" доли":"")+
      " · "+notes.filter(n=>n.startBeat-first<.04).slice(0,6).map(n=>pitchName(n.pitch)).join(" + ");
  }
  function tick(beat){
    if(root.hidden)return;
    if(!doc.arrangement){hide();return;}
    const i=Math.max(0,Math.min(doc.barCount()-1,doc.barIndexAtBeat(Math.max(0,beat))));
    const hand=elements.handModeSelect.value;
    const blind=app.memory.active()||app.workshop.concealed();
    const code=[i,state.tempoPercent,hand,blind,state.playing,state.paused,doc.version].join("/");
    if(code===stamp&&last===doc.song)return;
    last=doc.song;stamp=code;
    now.textContent=describe(i,hand,blind);
    const tags=doc.provenance?.piano17?.tags;
    const phrase=Array.isArray(tags)&&tags.find(t=>t?.first<=i&&i<=t.last);
    next.textContent="Далее · "+describe(phrase?phrase.last+1:i+1,hand,blind);
    status.textContent=[hands[hand],state.tempoPercent+" %",state.paused?"Пауза":state.playing?"Игра":"Готово",
      blind?"Без подсказок":""].filter(Boolean).join(" · ");
    play.textContent=state.playing?"Пауза":state.paused?"Продолжить":"Играть";
  }
  function hide(){
    root.hidden=true;stamp="";
    const fallback=app.motion.enabled?document.getElementById("play"):elements.play;
    (focus?.isConnected&&focus.getClientRects().length?focus:fallback)?.focus({preventScroll:true});
  }
  function toggle(){
    if(state.playing)app.togglePause();else void app.startPlayback();
  }
  function again(){
    if(state.playing||state.paused)app.stopPlayback({showPartial:true,keepSelection:true});
    app.hideResultCard();void app.startPlayback();
  }
  function stop(){
    app.stopPlayback({showPartial:true,keepSelection:true});tick(app.currentBeat());
  }
  const play=action(keys,"Играть",toggle);
  action(keys,"Повторить",again);
  action(keys,"Стоп",stop);
  action(keys,"Свернуть",hide);
  const allowed=()=>!root.hidden&&!document.hidden&&!document.querySelector("dialog[open]");
  function controls(panel){
    kit.refresh();
    const config=node("details",panel,"","concertGoal standConfig");
    node("summary",config,"Пюпитр");
    const label=node("label",config,"Свободная MIDI-команда для старта и паузы");
    const input=/** @type {HTMLSelectElement} */(node("select",label));
    input.add(new Option("Не назначена","0"));
    for(const code of [80,81,82,83])input.add(new Option("CC "+code,String(code)));
    input.value=String(kit.cc);input.onchange=()=>kit.set(Number(input.value),kit.shortcuts);
    const field=node("label",config,"Alt + P — играть или пауза, Alt + R — повтор, Alt + S — стоп, Alt + Q — свернуть");
    const box=/** @type {HTMLInputElement} */(node("input",field));
    box.type="checkbox";box.checked=kit.shortcuts;box.onchange=()=>kit.set(kit.cc,box.checked);
    action(config,root.hidden?"Включить пюпитр":"Вернуться к пюпитру",()=>{
      focus=document.activeElement;
      app.close();
      if(!app.motion.enabled&&matchMedia("(max-width: 960px)").matches&&!elements.shell.classList.contains("sidebarCollapsed"))
        app.toggleSidebar();
      root.hidden=false;stamp="";tick(app.currentBeat());play.focus({preventScroll:true});
    },"primaryButton").disabled=!doc.arrangement;
  }
  window.addEventListener("keydown",event=>{
    if(!kit.shortcuts||!allowed()||event.repeat||event.ctrlKey||event.metaKey||!event.altKey||
      event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement)return;
    const fn={KeyP:toggle,KeyR:again,KeyS:stop,KeyQ:hide}[event.code];
    if(fn){event.preventDefault();event.stopPropagation();fn();}
  },true);
  function lost(){
    if(state.playing&&elements.modeSelect.value!=="demo")app.togglePause();
    window.dispatchEvent(new Event("piano:port-lost"));
    if(!root.hidden)status.textContent="MIDI отключено · подключите клавиатуру, чтобы продолжить";
  }
  return {tick,controls,lost,kit,command:number=>{if(kit.cc===number&&allowed())toggle();}};
}
