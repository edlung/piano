import {boundaries} from "./phrase-boundaries.js";
import {sections} from "./keyboard-route.js";
import {transitions} from "./fragment-joins.js";
import {tag,forItem,makeEvent,positionOf,mergeFragments,achieved,carryForward} from "./fragment-events.js";
import {action,node,rangeName} from "./elements.js";

const delimiter="~p26=";
// Pin compact offsets inside the existing edition reference. The project can
// then change its live working map without invalidating the saved exercise.
export function pinMap(score,edition,book,count,useMap){
  const saved=typeof useMap==="string"?useMap.split(delimiter)[1]:null;
  const raw=saved?saved.split(",").map(pair=>{
    const [first,last]=pair.split(".").map(Number);
    return {first,last};
  }):useMap===true?book?.sections23:[];
  const phrases=boundaries(raw,count);
  if(!phrases.length)return edition;
  const id=edition+delimiter+phrases.map(p=>p.first+"."+p.last).join(",");
  if(id.length>4096)throw Error("Карта не помещается в редакцию. Сократите число границ.");
  score.phrases=phrases;
  return id;
}
export function mapOption(parent,doc,book,prior,freeze){
  if(!boundaries(book?.sections23,doc.barCount()).length)return null;
  const field=node("div",parent,"","mapOption");
  const check=/** @type {HTMLInputElement} */(node("input",node("label",field,"Заниматься по моей карте")));
  check.type="checkbox";check.checked=true;
  const text=node("small",field);
  const preview=()=>{
    try{
      const current=freeze(check.checked).score;
      const before=prior?.score??freeze(false).score;
      const old=sections(before),route=sections(current);
      const edges=[...new Set(transitions(current,route).map(p=>p.last))];
      const names=edges.map(n=>n+" → "+(n+1));
      const shared=route.filter(p=>old.some(q=>tag(q)===tag(p))).length;
      text.textContent="Упражнений · "+old.length+" → "+route.length+
        ". Совпадают по диапазону · "+shared+". Переходы · "+(names.slice(0,10).join(", ")||"нет")+
        (edges.length>10?"…":"")+". Сохранятся точные результаты неизменённых мест.";
    }catch(e){text.textContent=e.message;}
  };
  check.onchange=preview;preview();
  return check;
}
export function updatePiece(state,pos,item){
  const prior=state.line[pos];
  const line=state.line.slice();
  line[pos<0?line.length:pos]=item;
  let fragments=carryForward(state.fragments,prior,item);
  if(prior&&prior.edition!==item.edition){
    const old=positionOf(forItem(state.fragments,prior),sections(prior.score),prior.score.tempo).last;
    const route=sections(item.score),rows=forItem(fragments,item);
    if(old&&route.length&&!positionOf(rows,route,item.score.tempo).last){
      const cost=p=>Math.max(p.first-old.first,old.first-p.last,0)*2+Number(p.hand!==old.hand);
      const nearby=route.slice().sort((a,b)=>cost(a)-cost(b))[0];
      const move=makeEvent(item,rows,nearby,"move",route.indexOf(nearby),old.tempo,old.hold);
      fragments=mergeFragments(fragments,[move]);
      const kept=route.filter(p=>achieved(rows,p,item.score.tempo).target).length;
      item.notice="Редакция изменилась. Ближайшее место · "+rangeName(nearby.first,nearby.last)+
        ". Сохранено в целевом темпе · "+kept+" из "+route.length+".";
    }
  }
  return {...state,line,fragments};
}
export function describeMap(parent,item,undo=null){
  if(item.notice)node("small",parent,item.notice);
  if(item.score.phrases?.length)node("small",parent,"Карта Astra Studio · "+item.score.phrases.length+" частей");
  if(undo)action(parent,"Отменить обновление партии",undo);
}
