import {span,together} from "./continuity.js";
import {action,node} from "./elements.js";
import {passed} from "./fragment-joins.js";

// Bits travel with the exercise so a second device can distinguish a silent
// retry, a guided beat, audible clicks, animation and the actual note hint.
export const cues={pulse:1,sound:2,motion:4,notes:8};
export function settings(box,flow){
  const flags=flow.guide??5;
  function option(label,flag){
    const field=node("label",box,label,"pulseOption");
    const input=/** @type {HTMLInputElement} */(node("input",field));
    input.type="checkbox";input.checked=!!(flags&flag);
    field.prepend(input);
    return ()=>input.checked?flag:0;
  }
  const pulse=option("Показывать доли",cues.pulse);
  const sound=option("Слышать пульс",cues.sound);
  const motion=option("Анимация долей",cues.motion);
  return ()=>pulse()|sound()|motion();
}
export function origin(p){
  if(p.returnTo)return p.returnTo;
  return {first:p.first,last:p.last,hand:p.hand,mode:p.bridge?"bridge":p.mode==="chain"?"chain":"part"};
}
export function original(score,parts,joins,end){
  const r=end?.returnTo;
  if(!r||r.mode==="whole")return null;
  if(r.mode==="chain")return span(score,r.first,r.last,r.hand);
  const list=r.mode==="bridge"?[...joins,...together(score,joins)]:parts;
  return list.find(p=>p.first===r.first&&p.last===r.last&&p.hand===r.hand);
}
export function exerciseSettings(which,from,help){
  const guide=(which.guide??5)|(help?cues.notes:0);
  return {...which,returnTo:which.returnTo??origin(from),guide};
}
export function failedEntry(score,p,result){
  const bar=result.flow?.bar??result.issues?.[0]?.bar??p.anchor??p.first;
  const hand=result.flow?.hand??result.issues?.[0]?.hand??p.hand;
  const first=Math.max(p.first,bar-1),last=Math.min(p.last,bar+1);
  const target=span(score,first,last,hand,"flow");
  if(!target||bar<first||bar>last)return p;
  return {...target,anchor:bar,returnTo:p.returnTo,guide:p.guide};
}
export function entryActions(note,feedback,ctx){
  const {which,result,unsaved,localOnly}=feedback;
  const {score,parts,joins,part,run,whole,canPlay}=ctx;
  if(which.mode!=="flow"||unsaved||localOnly||feedback.drill)return;
  const assisted=!!(which.guide&11);
  if(passed(result)){
    node("small",note,"Вход отработан"+(assisted?" с помощью":" без ориентира")+". Фразу проверим отдельно.","entryDone");
    const goal=original(score,parts,joins,which)??part;
    const full=which.returnTo?.mode==="whole";
    const available=canPlay(full?score:goal);
    if(!available)node("small",note,"Для исходной задачи нужен MIDI. Вход сохранён.");
    else action(note,full?"Вернуться к прогону":"Вернуться к фразе",()=>full?whole():run(goal),"primaryButton");
    if(assisted)action(note,"Повторить без ориентира",()=>run({...which,guide:0}));
  }else if(["stopped","silent"].includes(result.status)){
    action(note,"Продолжить с отсчётом",()=>run(which),"primaryButton");
  }else if(!result.flow){
    const retry=failedEntry(score,which,result);
    action(note,"Отработать вход · такт "+(retry.anchor+1),()=>run(retry),"primaryButton");
  }
}
// Keep all alternatives reachable. Retain a single prominent action in the active section.
export function focusAction(panel){
  const choices=[...panel.querySelectorAll("button.primaryButton")];
  const best=panel.querySelector(".partVerdict .saveEntry")??
    choices.find(b=>!b.disabled&&!b.closest("details:not([open])"));
  for(const b of choices)if(b!==best)b.classList.remove("primaryButton");
  const verdict=panel.querySelector(".partVerdict");
  if(!verdict||!best)return;
  if(!verdict.contains(best)){
    const first=verdict.querySelector("p");
    if(first)first.after(best);else verdict.prepend(best);
  }
}
