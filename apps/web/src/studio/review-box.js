import {node,action} from "./elements.js";
import {issues,reviewScore} from "./score-review.js";

export function reviewBox(parent,local,jump){
  const details=node("details",parent,"","phraseStudio pianoReview");
  const title=node("summary",details);
  node("small",details,"Это подсказки для проверки на слух. Паузы и необычные аккорды могут быть частью музыки.");
  const label=node("label",details,"Что проверить");
  const select=/** @type {HTMLSelectElement} */(node("select",label));
  const status=node("p",details);
  status.setAttribute("role","status");
  const buttons=node("div",details,"","pianoButtons");
  const go=action(buttons,"К такту",()=>jump(filtered[pos].i));
  const next=action(buttons,"Дальше →",()=>{
    pos=(pos+1)%filtered.length;
    render();jump(filtered[pos].i);
  });
  let pos=0,flags=[],filtered=[],last,marked=new Set();
  function render(){
    const event=filtered[pos];
    status.textContent=event?(pos+1)+" из "+filtered.length+" · такт "+(event.i+1)+". "+event.reason:
      "Явных проблем по четырём проверкам не найдено.";
    buttons.hidden=label.hidden=!event;
    if(event)go.textContent="К такту "+(event.i+1);
    next.hidden=filtered.length<2;
  }
  function filter(){
    pos=0;filtered=flags.filter(e=>!select.value||e.kind===select.value);render();
  }
  select.onchange=filter;
  return (score,version)=>{
    if(last===version)return marked;
    last=version;
    flags=reviewScore(score,version,local);
    marked=new Set(flags.map(e=>e.i));
    title.textContent="Проверка партии · "+(marked.size?"тактов для прослушивания "+marked.size:"готово");
    const before=select.value;
    select.replaceChildren(new Option("Все подсказки · "+flags.length,""));
    for(const [key,name] of issues){
      const count=flags.filter(e=>e.kind===key).length;
      if(count)select.add(new Option(name+" · "+count,key,false,key===before));
    }
    filter();
    return marked;
  };
}
