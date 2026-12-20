import assert from "node:assert/strict";
import {EXAMPLES} from "../apps/web/src/examples.js";
import {parseMidi} from "../apps/web/src/midi.js";
import {createTimeMap} from "../apps/web/src/musical-time.js";
import {createEvaluationSession,judgeNoteOn} from "../apps/web/src/live-evaluator.js";
import {stageResult} from "../apps/web/src/studio/stage-play.js";
import {sections,sectionScore} from "../apps/web/src/studio/keyboard-route.js";
import {passed,transitions} from "../apps/web/src/studio/fragment-joins.js";
import {together,phrases} from "../apps/web/src/studio/continuity.js";
import {makeEvent,tag,positionOf,achieved,mergeFragments} from "../apps/web/src/studio/fragment-events.js";
import {unfinished} from "../apps/web/src/studio/fragment-home.js";
import {fragmentStats,weekLength} from "../apps/web/src/studio/fragment-week.js";
import {followUp} from "../apps/web/src/studio/recital-week.js";
import {packHistory,unpackHistory} from "../apps/web/src/studio/programme-periods.js";
import {exchange,orderedQueue} from "../apps/web/src/studio/programme-sync.js";
import {pinMap} from "../apps/web/src/studio/concert-map.js";
import {flowReport} from "../apps/web/src/studio/flow-report.js";

const original=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
Reflect.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:()=>null}});
const day="2026-12-22",t=Date.parse("2026-12-20T12:00Z");
const screen={desk:{kit:{connected:false}}},midi={desk:{kit:{connected:true}}};
const id=()=>crypto.randomUUID();
function example(e){
  const m=e.createMidi(),p=parseMidi(m.buffer.slice(m.byteOffset,m.byteOffset+m.byteLength));
  p.notes.sort((a,b)=>a.startBeat-b.startBeat||a.pitch-b.pitch);
  for(const [i,n] of p.notes.entries()){n.hand=n.trackRole==="bass"?"left":"right";n.id=i+1;}
  const end=Math.max(...p.notes.map(n=>n.startBeat+n.durationBeats));
  return {docId:id(),title:e.id,edition:"a",score:{...p,entries:[],reading:false,tempo:100,start:0,end,seconds:createTimeMap(p).beatToSeconds(end)}};
}
function play(clip,omit=[],complete=true,extra=false){
  const group=createEvaluationSession();
  for(const n of clip.notes)if(!omit.includes(n.id))judgeNoteOn(group,clip.notes,{pitch:n.pitch,beat:n.startBeat});
  if(extra)judgeNoteOn(group,clip.notes,{pitch:1,beat:clip.start+.1});
  return stageResult(clip,group,complete);
}
let count=0,coverage=0,boundaries=0,rests=0,joint=0;
for(const row of EXAMPLES){
  const item=example(row),score=item.score;
  const route=sections(score),joins=transitions(score,route);
  coverage+=route.flatMap(p=>p.notes).length;
  const base={programId:id(),line:[item],history:[],steps:[]};
  for(const j of joins){
    const saved=makeEvent(item,[],j,"move",0,60);
    const copy=JSON.parse(JSON.stringify({...base,fragments:[saved]}));
    const next=unfinished(copy,screen,day,300)[0];
    assert.equal(tag(next.part),tag(j));assert.equal(next.score.tempo,60);
    assert.equal(next.position.done,0);assert.equal(followUp(copy).trained,0);
    assert.deepEqual(next.part.partner,j.partner);
    if(j.cue.includes("пауз")){rests++;assert(!passed(play(next.score,[],true,true)));}
    count++;
  }
  const log=[];
  for(const p of [...route,...joins])log.push(makeEvent(item,log,p,"win",0,100));
  const state={...base,fragments:log};
  const goals=followUp(state).results;
  const off=fragmentStats(goals,state,screen),on=fragmentStats(goals,state,midi);
  assert.equal(off.joined,on.joined);joint+=on.joined;
  const togetherNow=together(score,joins);
  for(const j of togetherNow){
    const clip=sectionScore(score,j,100);
    assert(passed(play(clip)));
    assert(!passed(play(clip,j.notes.filter(n=>n.hand===j.notes[0].hand).map(n=>n.id))));
    assert(!passed(play(clip,[],false)));
    const a=makeEvent(item,log,j,"win",0,100);
    const run={at:a.at+200,id:id(),rows:[{ref:a.ref,status:"full",issues:[]}]};
    const full={...state,fragments:[...log,a],others:[{history:[run]}]};
    assert(followUp(full).joints.some(t=>t.last===j.last&&t.independent));
    const hint={...a,uid:id(),kind:"hint",first:j.last,at:a.at+100};
    const helped=followUp({...full,fragments:[...log,a,hint]}).joints;
    assert(!helped.some(t=>t.last===j.last&&t.independent));
    assert(!unfinished(full,midi,day,600).length);
    boundaries++;
  }
  if(row.id==="scale-c"){
    const [a,b]=joins.map(j=>makeEvent(item,[],j,"move",0,60));
    assert.equal(positionOf([a,b],route,100).conflicts.length,2);
    assert.equal(unfinished(state,midi,day,14)[0].full,false);
    assert.equal(unfinished(state,midi,day,15)[0].full,true);
    for(const time of [300,600,1200])assert.equal(unfinished(state,midi,day,time)[0].part.hand,"both");
    const chain=phrases(score,joins[0],midi);
    assert.deepEqual(chain.map(p=>p.last-p.first+1),[2,4]);
    const win=makeEvent(item,log,chain[1],"chainWin",0,100);
    assert(!achieved([win],{...chain[1],mode:""},100).target);
    assert.equal(followUp({...base,fragments:[win]}).trained,0);
    const map={sections23:[{first:0,last:1},{first:2,last:3}]};
    const ref=pinMap(score,item.edition,map,4,true);
    const other={...score,phrases:[]};
    assert.equal(pinMap(other,item.edition,null,4,ref),ref);
    assert.deepEqual(transitions(score,sections(score)),transitions(other,sections(other)));
    assert.equal(sections(score).flatMap(p=>p.notes).length,score.notes.length);
  }
}
assert.deepEqual([coverage,count,boundaries,rests,joint],[603,25,13,3,12]);

const notes=Array.from({length:16},(_,i)=>({id:i+1,pitch:60+i%7,hand:"right",startBeat:i,durationBeats:.8,velocity:80}));
const score={notes,start:0,end:16,tempo:100,reading:false,entries:[],tempoEvents:[{beat:0,bpm:80},{beat:9,bpm:93}],
  meterEvents:[{beat:0,numerator:4,denominator:4}]};
for(const [missed,next,gap,stable] of [[6,7,2,7],[7,6,1,8]]){
  const r=play(score,[5,missed]);
  assert.deepEqual([r.hits,r.expected,r.flow.first,r.flow.beats,r.flow.stable],[14,16,next,gap,stable]);
}
assert.equal(play(score,[5,6],false).flow,null);
const chord=[notes[0],{...notes[1],startBeat:0},notes[2]];
assert.equal(flowReport({...score,notes:chord},{timingErrorsByNote:new Map([[1,0],[3,0]])}),null);
const restsScore={...score,notes:[notes[0],{...notes[1],startBeat:1.5},notes[7]]};
assert.equal(play(restsScore,[2]).flow.beats,null);
const item={docId:id(),edition:"A",title:"Luna",score},part=sections(score)[0];
const e={...makeEvent(item,[],part,"win",0,100),at:t,first:0,last:2};
const run={at:t+weekLength,id:id(),rows:[{ref:e.ref,status:"full",issues:[]}]};
const state={programId:id(),name:"P",line:[item],fragments:[e],history:[],steps:[]};
const repeated={...e,uid:id(),at:t+weekLength};
const active={...state,fragments:[e,repeated],others:[{history:[run]}]};
assert.equal(followUp(active).checked,3);
const later={...run,at:run.at+1};
assert.equal(followUp({...active,history:[later],others:[]}).expired,3);
const second={...repeated,at:t+weekLength+1};
const week=followUp({...state,fragments:[e,second],others:[{history:[{...later,at:later.at+1}]}]},later.at+2);
assert.deepEqual([week.checked,week.expired,week.trained],[3,3,6]);
assert(!week.results.some(t=>t.past&&t.run));
const renew={...e,uid:id(),kind:"renew",at:t+3};
assert.equal(followUp({...state,history:[{...run,at:t+2}],fragments:[e,renew,{...second,at:t+4}]}).trained,6);
const marks=Array.from({length:2050},(_,i)=>({...e,at:i+t,uid:id(),kind:"move"}));
for(let i=1;i<marks.length;i++)marks[i].parents=[marks[i-1].uid];
assert.deepEqual(orderedQueue([...marks].reverse(),e=>e.uid,e=>e.parents),marks);
assert.throws(()=>orderedQueue([{uid:"a",parents:["b"]},{uid:"b",parents:["a"]}],e=>e.uid,e=>e.parents));
const full={...state,fragments:marks},file=packHistory(full);
const copy=unpackHistory(JSON.parse(JSON.stringify(file)),state);
assert.equal(mergeFragments(copy.fragments,marks).length,marks.length);
const lost=JSON.parse(JSON.stringify(file));lost.parts.shift();
assert.throws(()=>unpackHistory(lost,state));
assert.throws(()=>unpackHistory(file,{...state,fragments:[],line:[]}));
let received=[],calls=0,fail=true;
const send=async(_,opts)=>{
  const {item,fragments,positions}=JSON.parse(opts.body);
  assert(fragments.length<=512);calls++;
  received=mergeFragments(received,fragments);
  if(calls===2&&fail)throw Error("offline");
  const offset=positions[item.id]?.offset??0;
  return {items:[{...item,revision:1}],fragments:{[item.id]:received.slice(offset)}};
};
await assert.rejects(exchange(send,{},full,()=>true));
fail=false;
const reply=await exchange(send,{},full,()=>true);
assert.deepEqual(reply.items[0].fragments,marks);
await assert.rejects(exchange(send,{},full,()=>false));
const remote={...e.ref,remote:"e".repeat(32)};
const history=Array.from({length:281},(_,i)=>({id:id(),at:t+i,rows:[{ref:remote,status:"full"}]}));
const steps=Array.from({length:541},()=>({attempt:id(),id:history.at(-1).id}));
const sent=new Set();
let events=0;
await exchange(async(_,opts)=>{
  const {item}=JSON.parse(opts.body);
  assert(item.history.length<=128&&item.steps.length<=256);
  for(const h of item.history)sent.add(h.id);
  for(const e of item.steps){assert(sent.has(e.id));events++;}
  return {items:[item]};
},{},{...state,history,steps},()=>true);
assert.deepEqual([sent.size,events],[281,541]);
if(original)Reflect.defineProperty(globalThis,"localStorage",original);
else Reflect.deleteProperty(globalThis,"localStorage");
console.log("2.6 · resume 25/25, joint 13/13, calendar, phrases, re-entry, manifest and queue OK");
