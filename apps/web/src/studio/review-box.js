import {node,action} from "./elements.js";
import {issues,reviewScore} from "./score-review.js";

export function reviewBox(parent,local,jump,decide){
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
  const keep=action(buttons,"Оставить как есть",()=>{if(filtered[pos])decide(filtered[pos].key);});
  const reset=action(details,"Вернуть скрытые подсказки",()=>decide(null));
  const top=node("div",details,"","pianoButtons");
  let pos=0,flags=[],filtered=[],last,marked=new Set(),stamp="";
  function render(){
    const event=filtered[pos];
    status.textContent=event?(pos+1)+" из "+filtered.length+" · такт "+(event.i+1)+". "+event.reason:
      "Явных проблем по четырём проверкам не найдено.";
    buttons.hidden=label.hidden=!event;
    if(event)go.textContent="К такту "+(event.i+1);
    next.hidden=filtered.length<2;keep.disabled=!event;
  }
  function filter(){
    pos=0;filtered=flags.filter(e=>!select.value||e.kind===select.value);render();
  }
  select.onchange=filter;
  return (score,version,decisions,first,end)=>{
    const tag=first+"-"+end+"-"+decisions.size;
    if(last===version&&tag===stamp)return marked;
    last=version;stamp=tag;
    const raw=reviewScore(score,version,local);
    flags=[];marked=new Set();
    for(const item of raw){
      const key=item.i+"-"+item.kind;
      if(decisions.has(key))continue;
      marked.add(item.i);
      const prior=flags.slice().reverse().find(f=>f.kind===item.kind);
      if(prior&&prior.end===item.i-1){prior.end=item.i;prior.key+=","+key;}
      else flags.push({...item,key,end:item.i});
    }
    const hot=flags.filter(f=>f.i<=end&&f.end>=first).sort((a,b)=>
      ["missing","octave","harmony","density"].indexOf(a.kind)-["missing","octave","harmony","density"].indexOf(b.kind));
    top.replaceChildren();
    for(const item of hot.slice(0,3)){
      const name=issues.find(x=>x[0]===item.kind)?.[1];
      action(top,name+" · "+(item.i+1)+(item.end>item.i?"–"+(item.end+1):""),()=>jump(Math.max(item.i,first)));
    }
    reset.hidden=!decisions.size;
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
