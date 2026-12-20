import {historyOf,pieceKey,refAt,reference,statusOf} from "./programme-events.js";
import {sections} from "./keyboard-route.js";
import {transitions} from "./fragment-joins.js";
import {achieved,mergeFragments,dayHere} from "./fragment-events.js";
import {createTimeMap} from "../musical-time.js";
import {layout} from "./stage-keys.js";

export const weekLength=168*3600000;
export function programmesOf(state){return [state,...(state.others??[]),...(state.catalogue??[])];}
export function fullRuns(state){
  const groups=new Map();
  for(const run of historyOf(...programmesOf(state).map(p=>p.history))){
    for(const [slot,row] of run.rows.entries()){
      const key=pieceKey(refAt(run,slot));
      if(!key||statusOf(row)!=="full")continue;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push({row,run});
    }
  }
  return groups;
}
export function playedSince(state,item,at){
  return fullRuns(state).get(pieceKey(reference(item)))?.some(x=>x.run.at>at)??false;
}
// Only the first clean pass at the target tempo can start a new check.
// For a split part wait for both contributions, counted once per actual bar.
export function fragmentChecks(lists,places,hints){
  const known=new Map();
  for(const p of lists){
    for(const item of [...(p.line??[]),...(p.frozen??[])])known.set(pieceKey(reference(item)),item);
  }
  const rows=mergeFragments(...lists.map(p=>p.fragments)),seen=new Map(),split=new Map(),renewed=new Map();
  const bars=new Map();
  for(const e of rows){
    const ref=e.ref,key=pieceKey(ref),item=known.get(key);
    if(e.kind==="hint"){
      const place=key+"/"+e.first;
      const all=hints.get(place)??[];all.push(e.at);hints.set(place,all);continue;
    }
    if(e.kind==="renew"){renewed.set(key,e.at);continue;}
    if(e.kind!=="win"||e.bridge||e.tempo!==ref.tempo||!item)continue;
    const group=key+"/"+e.first+"/"+e.last;
    if(e.hand!=="both"){
      const sides=split.get(group)??new Map();sides.set(e.hand,e.at);split.set(group,sides);
      if(sides.size!==2||Math.min(...sides.values())<Math.max(e.at-weekLength,renewed.get(key)??0))continue;
      split.delete(group);
    }
    if(!bars.has(key)){
      const map=createTimeMap(item.score);
      bars.set(key,new Set(item.score.notes.map(n=>map.barAtBeat(n.startBeat).bar)));
    }
    for(let bar=e.first;bar<=e.last;bar++){
      const place=key+"/"+bar;
      if(!bars.get(key).has(bar))continue;
      const prior=seen.get(place);
      if(prior!=null&&e.at-prior<=weekLength&&!(renewed.get(key)>prior))continue;
      seen.set(place,e.at);
      const tasks=places.get(place)??[];
      tasks.push({bar,ref,key,title:item.title,at:e.at,work:{},fromParts:true,id:e.uid+"/"+bar});
      places.set(place,tasks);
    }
  }
}
// A joint pass opens its own window. A split-hand pass or an assisted
// run can never earn a joint independent result.
export function withSeams(state,run){
  const marks=[];
  for(const row of run.rows)for(const {last,kind} of row.seams??[]){
    const {docId,edition,tempo,reading}=row.ref;
    marks.push({uid:crypto.randomUUID(),ref:{docId,edition,tempo,reading},at:run.at,day:dayHere(),
      kind,first:last-1,last,hand:"both",tempo,bridge:true,hold:false,index:0,parents:[],when:""});
  }
  return marks.length?mergeFragments(state.fragments,marks):state.fragments;
}
export const oneDay=24*3600000;
export function jointChecks(lists,runs,hints,now,delay=0){
  const log=mergeFragments(...lists.map(p=>p.fragments));
  const seamResults=new Map(log.filter(e=>["seamMiss","seamUnknown"].includes(e.kind))
    .map(e=>[pieceKey(e.ref)+"/"+e.last+"/"+e.at,e.kind]));
  const attempts=[],windows=new Map(),resets=new Map();
  for(const e of log){
    const key=pieceKey(e.ref);
    if(e.kind==="renew"){resets.set(key,e.at);continue;}
    if(e.kind!=="win"||!e.bridge||e.hand!=="both"||e.tempo!==e.ref.tempo)continue;
    const edge=key+"/"+e.last,prior=windows.get(edge);
    if(prior&&e.at<=prior.deadline&&(delay||!(resets.get(key)>prior.at&&prior.run&&e.at>prior.run)))continue;
    const deadline=e.at+weekLength;
    const all=runs.get(key)??[];
    const assistance=[e.first,e.last].flatMap(b=>hints.get(key+"/"+b)??[]);
    const dueAt=e.at+delay;
    const candidates=all.filter(x=>x.run.at>e.at&&x.run.at>=dueAt&&x.run.at<=deadline);
    const totals=new Map();
    for(const x of candidates)totals.set(x.run.at,(totals.get(x.run.at)??0)+1);
    const valid=t=>!assistance.includes(t)&&totals.get(t)===1&&seamResults.get(edge+"/"+t)!=="seamUnknown";
    const first=delay?candidates.at(-1):candidates.findLast(x=>valid(x.run.at))??candidates.at(-1);
    const at=first?.run.at;
    const helped=assistance.some(t=>t>=e.at&&t<=(at??now));
    const seam=seamResults.get(edge+"/"+at);
    const disputed=first?!valid(at):!delay&&all.some(x=>x.run.at===e.at);
    const clear=!!first&&seam!=="seamMiss"&&!first.row.issues?.some(i=>i.bar===e.first||i.bar===e.last);
    const item={key,ref:e.ref,last:e.last,deadline,dueAt,at:e.at,run:at,disputed,helped,clear,waiting:!first&&now<=deadline,
      independent:clear&&!disputed&&!helped&&!e.ref.reading,reading:e.ref.reading};
    attempts.push(item);windows.set(edge,item);
  }
  return attempts;
}
export function fragmentStats(list,state,app){
  const onScreen=new Set(),scores=new Map();
  for(const p of [state,...(state.others??[])]){
    for(const piece of p.line??[]){
      const key=pieceKey(reference(piece));
      if(layout(piece.score).ready)onScreen.add(key);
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
    memory:memory.length,midi:list.filter(t=>!t.run&&!onScreen.has(t.key)&&!app.desk.kit.connected).length};
}
