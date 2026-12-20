import {createTimeMap} from "../musical-time.js";
import {layout,playable} from "./stage-keys.js";
import {achieved,pendingPart,tag,variant} from "./fragment-events.js";
import {sectionScore} from "./keyboard-route.js";

export const duration=score=>Math.ceil(score.seconds+2.4);
export function span(score,first,last,hand="both",mode="chain"){
  const map=createTimeMap(score);
  const from=map.beatAtBar(first),to=map.beatAtBar(last+1);
  const all=score.notes.filter(n=>n.startBeat>=from&&n.startBeat<to);
  const notes=hand==="both"?all:all.filter(n=>n.hand===hand);
  if(!notes.length)return null;
  const partner=hand==="both"?null:all.filter(n=>n.hand!==hand);
  return {first,last,hand,mode,notes,partner,ready:layout({notes,reading:false}).ready};
}
export function together(score,joins){
  const map=createTimeMap(score);
  const list=[];
  for(const last of new Set(joins.map(j=>j.last))){
    const part=span(score,last-1,last,"both","");
    if(part)list.push({...part,bridge:true,split:map.beatAtBar(last),cue:"Сыграйте все звучащие партии"});
  }
  return list;
}
export function restorePart(score,route,joins,e){
  if(!pendingPart(e))return null;
  if(variant(e)){
    const part=span(score,e.first,e.last,e.hand,variant(e));
    return part?{...part,anchor:e.anchor,guide:e.guide,returnTo:e.returnTo}:null;
  }
  return [...route,...joins,...together(score,joins)].find(p=>tag(p)===tag(e));
}
export function bridges(score,joins,rows,tempo,runs=[]){
  const latest=runs[0]?.row.issues??[];
  return together(score,joins).map(part=>{
    const same=e=>e.bridge&&e.last===part.last&&e.tempo===tempo;
    const last=rows.findLast(e=>same(e)&&["win","miss"].includes(e.kind));
    const sides=joins.filter(j=>j.last===part.last);
    const separate=sides.every(p=>achieved(rows,p,tempo).target);
    const joint=achieved(rows,part,tempo).target;
    const issue=latest.some(i=>i.bar===part.first||i.bar===part.last);
    const rank=(last?.kind==="miss"?8:0)+(issue?4:0)+(separate?2:0)+(!joint?1:0);
    const reason=last?.kind==="miss"?"В прошлый раз здесь была ошибка.":issue?"В пьесе здесь возникла ошибка.":
      separate?"По рукам получилось. Соедините партии.":"Сыграйте переход без остановки.";
    return {part,separate,joint,issue,rank,reason};
  }).sort((a,b)=>b.rank-a.rank||a.part.last-b.part.last);
}
// Grow around the seam, retaining both sides even at a pickup or a meter change.
export function phrases(score,focus,app){
  const map=createTimeMap(score);
  const end=map.barAtBeat(score.notes.at(-1).startBeat).bar;
  const at=focus.last;
  const phrase=score.phrases?.find(p=>p.first<=at&&p.last>=at);
  const out=[];
  for(const width of [2,4,8]){
    const n=Math.min(width,end+1);
    const left=Math.max(0,Math.min(at-Math.floor(n/2),end-n+1));
    const first=phrase&&phrase.first<at&&phrase.last-phrase.first+1<=n?
      Math.max(0,Math.min(phrase.first,end-n+1)):left;
    const last=first+n-1;
    if(out.some(p=>p.first===first&&p.last===last))continue;
    const both=span(score,first,last);
    if(!both)continue;
    const hand=focus.hand==="both"?"right":focus.hand;
    const part=both.ready||app.desk.kit.connected?both:span(score,first,last,hand);
    if(part)out.push(part);
  }
  return out;
}
export function shorter(score,options,app,tempo,budget){
  const all=[];
  for(const part of options){
    const clip=sectionScore(score,part,tempo);
    if(playable(clip,app))all.push({part,score:clip});
  }
  return all.find(p=>duration(p.score)<=budget)??all.sort((a,b)=>a.score.seconds-b.score.seconds)[0];
}
