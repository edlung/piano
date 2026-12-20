import {validEntry} from "./flow-summary.js";
import {pieceKey,reference} from "./programme-events.js";
import {table} from "./storage.js";
import {civilDay} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {createTimeMap} from "../musical-time.js";

// Only summaries cross devices. Position events form a small causal graph.
// A choice on one client cannot discard an unseen success on the other.
export const dayHere=()=>civilDay(new Date(),diaryZone());
// Old seam results had no parent and never selected a new position.
export const variant=p=>p.mode??(p.kind?.startsWith("chain")?"chain":p.kind?.startsWith("flow")?"flow":"");
const move=e=>["move","skip","chain","flow","flowStart","flowMiss","flowWin","flowLater","chainSkip","flowSkip","chainWin","chainMiss"].includes(e.kind)||
  ["miss","win"].includes(e.kind)&&(!e.bridge||!!e.parents.length);
export const pendingPart=e=>!!e&&(["move","skip","chain","flow","flowStart","flowMiss","flowLater","chainSkip","flowSkip","chainMiss","miss"].includes(e.kind));
const success=e=>["win","chainWin","carried"].includes(e.kind);
const order=(a,b)=>a.at-b.at||a.uid.localeCompare(b.uid);
export function mergeFragments(...lists){
  const all=new Map();
  for(const list of lists)for(const row of list??[])if(!all.has(row.uid))all.set(row.uid,row);
  return [...all.values()].sort(order);
}
export function forItem(events,item){
  const key=pieceKey(reference(item));
  return (events??[]).filter(e=>pieceKey(e.ref)===key);
}
export function heads(rows){
  const positions=rows.filter(move),consumed=new Set(positions.flatMap(e=>e.parents));
  return positions.filter(e=>!consumed.has(e.uid));
}
export function makeEvent(item,rows,part,kind,index,tempo,hold=false,when=""){
  const {docId,edition,reading,tempo:target}=reference(item);
  const {first,last,hand}=part;
  if(kind==="skip"&&part.mode)kind=part.mode==="flow"?"flowLater":part.mode+"Skip";
  if(kind==="flow"&&(part.returnTo||part.guide!=null))kind="flowStart";
  const event={uid:crypto.randomUUID(),ref:{docId,edition,tempo:target,reading},
    ...(part.mode==="flow"&&part.anchor!=null?{anchor:part.anchor}:{}),
    ...(kind.startsWith("flow")&&part.returnTo?{returnTo:part.returnTo}:{}),
    ...(kind.startsWith("flow")&&part.guide!=null?{guide:part.guide}:{}),
    day:dayHere(),at:Math.max(Date.now(),(rows.at(-1)?.at??0)+1),kind,first,last,hand,
    tempo,hold,bridge:!!part.bridge,index,parents:[],when};
  // Fresh bridge wins must close the saved start. Only historic parentless
  // bridge results have no position of their own.
  if(move(event)||event.bridge&&["win","miss"].includes(kind))event.parents=heads(rows).slice(-64).map(e=>e.uid);
  return event;
}
export const tag=p=>[p.first,p.last,p.hand,!!p.bridge,variant(p)].join("/");
export function achieved(rows,part,goal){
  const same=rows.filter(e=>tag(e)===tag(part));
  const wins=same.filter(success);
  const dates=new Set(wins.filter(e=>e.tempo===goal).map(e=>e.day));
  const legacy=same.some(e=>e.kind==="legacy");
  return {done:!!wins.length||legacy,legacy:legacy&&!wins.length,target:!!dates.size,confirmed:dates.size>=2,
    best:wins.reduce((n,e)=>Math.max(n,e.tempo),0)};
}
export function positionOf(rows,route,goal){
  const choices=heads(rows);
  const last=choices.at(-1);
  const peers=choices.filter(e=>route[e.index]);
  const conflicts=new Set(peers.map(e=>[e.index,e.tempo,e.hold,pendingPart(e)?tag(e):"",e.anchor,e.when].join("/"))).size>1?peers:[];
  const marks=route.map(part=>achieved(rows,part,goal));
  return {index:route[last?.index]?last.index:0,tempo:last?.tempo??goal,hold:last?.hold??false,
    conflicts,marks,last,done:marks.filter(m=>m.done).length,target:marks.filter(m=>m.target).length,
    confirmed:marks.filter(m=>m.confirmed).length};
}
export function nextPart(route,rows,index,goal,tempo){
  const todo=route.map(p=>!achieved(rows,p,tempo).target);
  const next=todo.findIndex((v,i)=>v&&i>index);
  if(next>=0)return next;
  const first=todo.indexOf(true);
  if(first>=0)return first;
  return Math.max(0,route.findIndex(p=>!achieved(rows,p,goal).target));
}
export function streak(rows,part,tempo){
  const tries=rows.filter(e=>tag(e)===tag(part)&&e.tempo===tempo&&["win","miss"].includes(e.kind));
  const last=tries.at(-1)?.kind;
  return last&&last===tries.at(-2)?.kind?last:"";
}

// Compare score windows locally, without sending any timing or pitch data.
function signature(score,p){
  const map=createTimeMap(score),a=map.beatAtBar(p.first),b=map.beatAtBar(p.last+1);
  const tick=t=>map.beatToSeconds(t)-map.beatToSeconds(a);
  const pedal=score.pedalEvents??[];
  return JSON.stringify([b-a,tick(b),Array.from({length:p.last-p.first+2},(_,i)=>tick(map.beatAtBar(p.first+i))),
    score.notes.filter(n=>n.startBeat<b&&n.startBeat+n.durationBeats>a)
      .map(n=>[tick(n.startBeat),tick(n.startBeat+n.durationBeats),n.hand,n.pitch,n.velocity]),
    pedal.findLast(e=>e.beat<a)?.value??0,pedal.filter(e=>a<=e.beat&&e.beat<b).map(e=>[tick(e.beat),e.value])]);
}
export function carryForward(log,prior,item){
  if(!prior||prior.docId!==item.docId||prior.edition===item.edition||
     prior.score.tempo!==item.score.tempo||prior.score.reading!==item.score.reading)return log;
  const copied=[],seen=new Map();
  for(const e of forItem(log,prior).filter(e=>success(e)&&!variant(e))){
    if(!seen.has(tag(e)))seen.set(tag(e),signature(prior.score,e)===signature(item.score,e));
    if(seen.get(tag(e)))copied.push({...e,uid:crypto.randomUUID(),kind:"carried",
      ref:{...e.ref,edition:item.edition},parents:[]});
  }
  return mergeFragments(log,copied);
}
const legacyStore=table("keyboard-journeys");
export async function oldPosition(owner,item){
  const id=JSON.stringify([owner,pieceKey(reference(item))]);
  return legacyStore.get(id).catch(()=>null);
}

const fields=["uid","ref","day","at","kind","first","last","hand","tempo","hold","bridge","index","parents","when","anchor","guide","returnTo","reports"];
export function readFragments(data,known){
  if(data===undefined)return [];
  const integer=n=>Number.isInteger(n)&&n>=0&&n<=1000000;
  const uid=n=>typeof n==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(n);
  const date=d=>typeof d==="string"&&/^\d{4}-\d\d-\d\d$/.test(d)&&new Date(d).toISOString().slice(0,10)===d;
  if(!Array.isArray(data)||data.length>131072)throw Error("Объём упражнений");
  const ids=new Set();
  for(const e of data){
    if(!e||!validEntry(e)||Object.keys(e).some(k=>!fields.includes(k))||!uid(e.uid)||ids.has(e.uid)||
      !known.has(pieceKey(e.ref))||Object.keys(e.ref).some(k=>!["docId","edition","tempo","reading"].includes(k))||
      !date(e.day)||!Number.isSafeInteger(e.at)||e.at<=0||e.at>8640000000000000||
      !integer(e.first)||!integer(e.last)||e.last<e.first||e.last-e.first>7||!integer(e.index)||
      !["move","win","miss","legacy","carried","hint","book","skip","flow","chain","chainWin","chainMiss","chainSkip","flowSkip","seamUnknown","seamMiss","renew","flowStart","flowMiss","flowWin","flowLater","review"].includes(e.kind)||
      e.anchor!==undefined&&(variant(e)!=="flow"||!integer(e.anchor)||e.anchor<e.first||e.anchor>e.last)||
      !["both","left","right"].includes(e.hand)||!integer(e.tempo)||e.tempo<40||e.tempo>120||
      typeof e.hold!=="boolean"||typeof e.bridge!=="boolean"||e.bridge&&e.last!==e.first+1||
      !Array.isArray(e.parents)||e.parents.length>64||!e.parents.every(p=>uid(p)&&p!==e.uid)||
      (["skip","chainSkip","flowSkip","flowLater","book"].includes(e.kind)?!date(e.when):e.when!==""))throw Error("Некорректное упражнение");
    ids.add(e.uid);
  }
  if(!data.every(e=>e.parents.every(p=>ids.has(p))))throw Error("Нет предыдущего упражнения");
  return data;
}
