import {pieceKey,reference} from "./programme-events.js";
import {sections} from "./keyboard-route.js";
import {transitions} from "./fragment-joins.js";
import {achieved,mergeFragments} from "./fragment-events.js";
import {createTimeMap} from "../musical-time.js";
import {playable} from "./stage-keys.js";

// Only the first clean pass at the target tempo can start a new check.
// For a split part wait for both contributions, counted once per actual bar.
export function fragmentChecks(lists,places,hints){
  const known=new Map();
  for(const p of lists){
    for(const item of [...(p.line??[]),...(p.frozen??[])])known.set(pieceKey(reference(item)),item);
  }
  const rows=mergeFragments(...lists.map(p=>p.fragments)),seen=new Set(),split=new Map();
  const bars=new Map();
  for(const e of rows){
    const ref=e.ref,key=pieceKey(ref),item=known.get(key);
    if(e.kind==="hint"){
      const place=key+"/"+e.first;
      const all=hints.get(place)??[];all.push(e.at);hints.set(place,all);continue;
    }
    if(e.kind!=="win"||e.bridge||e.tempo!==ref.tempo||!item)continue;
    const group=key+"/"+e.first+"/"+e.last;
    if(e.hand!=="both"){
      const sides=split.get(group)??new Set();sides.add(e.hand);split.set(group,sides);
      if(sides.size!==2)continue;
      split.delete(group);
    }
    if(!bars.has(key)){
      const map=createTimeMap(item.score);
      bars.set(key,new Set(item.score.notes.map(n=>map.barAtBeat(n.startBeat).bar)));
    }
    for(let bar=e.first;bar<=e.last;bar++){
      const place=key+"/"+bar;
      if(!bars.get(key).has(bar)||seen.has(place))continue;
      seen.add(place);
      const tasks=places.get(place)??[];
      tasks.push({bar,ref,key,title:item.title,at:e.at,work:{},fromParts:true,id:e.uid+"/"+bar});
      places.set(place,tasks);
    }
  }
}
export function fragmentStats(list,state,app){
  const onScreen=new Set(),scores=new Map();
  for(const p of [state,...(state.others??[])]){
    for(const piece of p.line??[]){
      const key=pieceKey(reference(piece));
      if(playable(piece.score,app))onScreen.add(key);
      else scores.set(key,piece.score);
    }
  }
  let count=0,joined=0;
  const pending=new Set(list.filter(t=>!t.run&&!onScreen.has(t.key)).map(t=>t.key));
  for(const key of pending){
    const score=scores.get(key);
    if(!score)continue;
    const log=mergeFragments(state.fragments,...(state.others??[]).map(p=>p.fragments)).filter(e=>pieceKey(e.ref)===key);
    const joins=transitions(score,sections(score));
    for(const edge of new Set(joins.map(j=>j.last))){
      count++;
      if(joins.filter(j=>j.last===edge).every(j=>achieved(log,j,score.tempo).target))joined++;
    }
  }
  const runs=list.filter(t=>t.run&&!t.late);
  const memory=runs.filter(t=>t.memory);
  return {count,joined,total:list.length,checked:runs.length,independent:memory.filter(t=>t.clear&&!t.helped).length,
    memory:memory.length,midi:list.filter(t=>!t.run&&!onScreen.has(t.key)).length};
}
