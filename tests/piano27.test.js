import assert from "node:assert/strict";
import {EXAMPLES} from "../apps/web/src/examples.js";
import {parseMidi} from "../apps/web/src/midi.js";
import {createTimeMap} from "../apps/web/src/musical-time.js";
import {createEvaluationSession,judgeNoteOn} from "../apps/web/src/live-evaluator.js";
import {stageResult} from "../apps/web/src/studio/stage-play.js";
import {sections} from "../apps/web/src/studio/keyboard-route.js";
import {transitions} from "../apps/web/src/studio/fragment-joins.js";
import {together} from "../apps/web/src/studio/continuity.js";
import {makeEvent} from "../apps/web/src/studio/fragment-events.js";
import {unfinished} from "../apps/web/src/studio/fragment-home.js";
import {oneDay,weekLength} from "../apps/web/src/studio/fragment-week.js";
import {followUp,pendingWholes} from "../apps/web/src/studio/recital-week.js";
import {packHistory,unpackHistory} from "../apps/web/src/studio/programme-periods.js";
import {exchange} from "../apps/web/src/studio/programme-sync.js";
import {reference,combine} from "../apps/web/src/studio/programme-events.js";
import {flowReport,recovery} from "../apps/web/src/studio/flow-report.js";
import {pulseGrid} from "../apps/web/src/studio/flow-pulse.js";
import {retentionStats} from "../apps/web/src/studio/retention.js";

const id=()=>crypto.randomUUID();
const day="2026-12-21",at=Date.parse("2026-12-20T12:00Z");
const midi={desk:{kit:{connected:true}}};
const notes=Array.from({length:16},(_,i)=>({id:i+1,pitch:60+i%7,hand:"right",startBeat:i,durationBeats:.8,velocity:80}));
const score={notes,tempo:100,start:0,end:16,entries:[],reading:false,last:3,
  tempoEvents:[{beat:0,bpm:100},{beat:8,bpm:120}],meterEvents:[{beat:0,numerator:4,denominator:4}]};
const piece={docId:id(),title:"Test",edition:"a",remote:"d".repeat(32),score};
const session=createEvaluationSession();
for(const n of notes)if(![5,7].includes(n.id))judgeNoteOn(session,notes,{pitch:n.pitch,beat:n.startBeat});
const row={...stageResult(score,session,true),ref:reference(piece)};
const time=(ids,unmatched=[])=>({timingErrorsByNote:new Map(ids.map(i=>[i,0])),unmatched});
const chord={...score,notes:notes.slice(0,7).map((n,i)=>({...n,startBeat:[0,1,2,2,2,3,4][i]}))};
assert.equal(flowReport(chord,time([1,3,4,5,7])).stable,null);
assert.equal(flowReport(chord,time([1,3,4,5,6,7])).stable,3);
assert.equal(flowReport(chord,time([1,3,4,5,7])).streak,1);
assert.equal(flowReport(chord,time([1,3,4,5,6,7],[{beat:3}])).stable,null);
const delayed=time(notes.filter(n=>n.id!==2).map(n=>n.id));
delayed.timingErrorsByNote.set(3,.2);
assert.equal(flowReport(score,delayed).stable,4);
const pair={...score,notes:notes.map((n,i)=>({...n,startBeat:Math.floor(i/2),hand:i%2?"right":"left"}))};
const dropped=flowReport(pair,time(notes.map(n=>n.id).filter(i=>![6,8,10].includes(i))));
assert.deepEqual([dropped.hand,dropped.missed,dropped.stable],["right",3,12]);
assert.equal(flowReport({...pair,notes:pair.notes.map(n=>({...n,hand:"unknown"}))},time(notes.map(n=>n.id).filter(i=>i%2))),null);
assert.equal(recovery(score,1).anchor,1);
assert.equal(recovery(score,0,"both",3).last,3);
assert.equal(recovery(score,3).last,3);
for(const [numerator,denominator] of [[3,4],[4,4],[6,8]])for(const tempo of [60,100,120]){
  const clip={...score,tempo,meterEvents:[{beat:0,numerator,denominator}]};
  const map=createTimeMap(clip);
  const grid=pulseGrid(clip,map,2.4).filter(e=>e.time>=0);
  assert.equal(grid.length,4*numerator);
  assert.equal(grid.filter(e=>e.accent).length,denominator===8?8:4);
  for(const [i,e] of grid.entries())assert(Math.abs(e.time-map.beatToSeconds(i*4/denominator)*100/tempo)<1e-6);
}
const h={id:id(),at,rows:[row]},key=h.id+"/0/1";
const state={programId:id(),name:"Test",line:[piece],history:[h],steps:[],bookings:{[key]:day}};
for(const [i,phase] of ["short1","short2","context"].entries()){
  state.steps.push({id:h.id,slot:0,bar:1,day,result:"win",at:at+i+1,attempt:id(),
    proof:{parent:state.steps.at(-1)?.attempt??null,phase,hand:"both",first:0,last:i<2?1:2,
      target:100,tempo:i<2?80:100,reading:false,due:null,assisted:false}});
}
const file=JSON.parse(JSON.stringify(packHistory(state)));
const restored={line:[piece],...unpackHistory(file,{line:[piece],history:[]})};
assert.equal(pendingWholes(restored,day).length,1);
assert.throws(()=>unpackHistory({...file,bookings:{[key]:"2026-02-30"}},state));
let payload={fragments:[]};
const sync=await exchange(async(_,opts)=>{
  payload=JSON.parse(opts.body);
  assert(!/pitch|velocity|startBeat|timingErrors|played|\.wav|flowReport|Общей/.test(opts.body));
  return {items:[payload.item],fragments:{[state.programId]:payload.fragments},periods:{[state.programId]:{bookings:state.bookings}}};
},{},state,()=>true);
const second=combine({history:[],steps:[]},sync.items[0]);
for(const copy of [restored,second]){
  const r=copy.history[0].rows[0];
  assert.deepEqual([r.hits,r.expected,r.flow.first,r.flow.stable,copy.bookings[key]],[14,16,6,8,day]);
}
assert.equal(payload.fragments.length,1);
const bad=structuredClone(payload.fragments[0]);
bad.reports[0].flow[0].pitch=60;
assert.throws(()=>unpackHistory({...file,fragments:[bad]},state));

const original=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
Reflect.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:()=>null}});
let count=0;
for(const example of EXAMPLES){
  const bytes=example.createMidi(),s=parseMidi(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  for(const n of s.notes)n.hand=n.trackRole==="bass"?"left":"right";
  const end=Math.max(...s.notes.map(n=>n.startBeat+n.durationBeats));
  const item={...piece,docId:id(),score:{...s,tempo:100,reading:false,start:0,end,seconds:createTimeMap(s).beatToSeconds(end)}};
  const {score}=item;
  for(const p of together(score,transitions(score,sections(score)))){
    const move={...makeEvent(item,[],p,"move",0,100),at:at-1};
    const win={...makeEvent(item,[move],p,"win",0,100),at};
    const base={programId:id(),line:[item],history:[],steps:[],fragments:[move,win]};
    const t=at+oneDay;
    const full=(when,issues=[])=>({id:id(),at:when,rows:[{ref:reference(item),status:"full",issues}]});
    const check=(history,now=t)=>followUp({...base,history},now).retention[0];
    assert.equal(unfinished(base,midi,day,600,t)[0].full,true);
    assert.equal(unfinished({...base,fragments:[move,{...win,parents:[]}]},midi,day,600,t)[0].full,true);
    assert.equal(unfinished(base,midi,day,1,t)[0].full,false);
    assert.equal(check([full(t-1)]).waiting,true);
    assert.equal(check([full(t)]).independent,true);
    assert.equal(check([full(t),full(t)]).disputed,true);
    assert.equal(check([full(t,[{bar:p.last}]),full(t+50)],t+60).clear,false);
    const last=at+weekLength;
    assert.equal(check([full(last)],last).independent,true);
    assert.equal(check([full(last+1)],last+2).run,undefined);
    const other=followUp({...base,others:[{history:[full(t)]}]},last+1);
    assert.deepEqual(retentionStats(other.retention,last+1),{total:1,checked:1,clean:1,uncertain:0});
    const hint={...win,kind:"hint",uid:id(),at:t-20,first:p.last};
    assert(!followUp({...base,fragments:[move,win,hint],history:[full(t)]},t).retention[0].independent);
    count++;
  }
}
if(original)Reflect.defineProperty(globalThis,"localStorage",original);
else Reflect.deleteProperty(globalThis,"localStorage");
assert.equal(count,13);
console.log("2.7 · attacks, hands, pulse, transfer and 13 delayed checks OK");
