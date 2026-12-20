// Read-only v2.2 measurements with built-in examples and generated fixtures only.
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {parseMidi} from "../../apps/web/src/midi.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {createEvaluationSession,judgeNoteOn} from "../../apps/web/src/live-evaluator.js";
import {stageResult,stageScore} from "../../apps/web/src/studio/stage-play.js";
import {layout} from "../../apps/web/src/studio/stage-keys.js";
import {progress,fragment,followUp} from "../../apps/web/src/studio/concert-review.js";
import {mergeProgram,submission} from "../../apps/web/src/studio/programme-events.js";
import {checkForms} from "../../tools/astra_songs/form18.mjs";
import {study,pieces} from "../../tools/astra_songs/studies18.mjs";
import {pieces19} from "../../tools/astra_songs/studies19.mjs";
import {pieces20} from "../../tools/astra_songs/studies20.mjs";
import {pieces21} from "../../tools/astra_songs/studies21.mjs";
import {pieces22} from "../../tools/astra_songs/studies22.mjs";
import {reserve22} from "../../tools/astra_songs/reserve22.mjs";

const doc={timeMap:createTimeMap({tempoEvents:[{beat:0,bpm:120}]}),beatAtBarIndex:i=>4*i,
  endBeat:()=>12,barCount:()=>3};
const notes=[0,4,8].flatMap(startBeat=>[48,72].map((pitch,i)=>({
  pitch,startBeat,durationBeats:1,hand:i?"right":"left"})));
const score=stageScore(doc,notes,100,true,[1]);
function played(extra=false){
  const s=createEvaluationSession();
  s.extraBars=new Set();
  for(const n of score.notes){
    judgeNoteOn(s,score.notes,{pitch:n.pitch,beat:n.startBeat});
    if(extra&&judgeNoteOn(s,score.notes,{pitch:61,beat:n.startBeat+.05}).type==="extra")
      s.extraBars.add(doc.timeMap.barAtBeat(n.startBeat).bar);
  }
  const {hits,extras,accuracy,status,issues}=stageResult(score,s,true);
  return {hits,extras,accuracy,status,flagged:issues.length};
}
console.log("attacks",played(),played(true));
console.log("practice at 100% after 0/1/2 wins",
  [0,1,2].map(w=>{const f=fragment(score,1,w);return [f.tempo,f.first+1,f.last+1];}));

const start=Date.parse("2026-12-20T12:00Z");
const identity=i=>"00000000-0000-4000-8000-"+String(i).padStart(12,"0");
const id=identity(1);
const attempt=(i,result="win",day="2026-12-20")=>({id,slot:0,bar:1,attempt:identity(i+10),
  at:start+i*1000,day,result});
const common=attempt(1),left=[common,attempt(2)],right=[common,attempt(3)];
const ref={docId:identity(7),title:"Luna",remote:"a".repeat(32),edition:"v1",tempo:100,reading:true};
const issue={bar:1,hand:"right",kind:"miss",note:4,mandatory:true};
const row={ref,status:"full",hits:5,expected:6,extras:0,rhythm:90,accuracy:83,issues:[issue]};
const repaired={...row,hits:6,accuracy:100,issues:[]};
const before={id,at:start,rows:[row]};
const after={id:identity(2),at:start+86400000,rows:[repaired]};
const branch=steps=>({id:identity(3),name:"Проверка",refs:[ref],history:[before],steps,at:steps.at(-1).at});
const merge=(a,b)=>mergeProgram(branch([common]),branch(a),branch(b));
const joined=merge(left,right);
for(const [name,events] of [["A",left],["B",right],["AA",merge(left,left).steps],
  ["AB",joined.steps],["BA",merge(right,left).steps]]){
  const {wins,due}=progress(events,id,0,1);
  console.log("short attempts",name,events.length,"wins",wins,"due",due||"-");
}
const state={history:[after,before],steps:joined.steps};
const {trained,checked,clean}=followUp(state);
console.log("weekly stats after short attempts only, then full take",{trained,checked,clean});
for(const count of [1,100,500,2000]){
  const s={programId:identity(3),name:"Проверка",line:[{...ref,score}],
    history:Array.from({length:count},(_,i)=>({id:identity(100+i),at:start+i*86400000,rows:[row]})),steps:[]};
  const size=()=>Buffer.byteLength(JSON.stringify({item:submission(s)}));
  const bytes=size();
  s.steps.push({...attempt(4),id:s.history[0].id});
  console.log("runs",count,"POST bytes before/after one new step",bytes,size());
}

const sets=[...pieces,...pieces19,...pieces20,...pieces21,...pieces22,...reserve22];
// Minimum number of 12-semitone windows on a pitch axis, without a fixed C boundary.
// This is an upper bound on playability. It says nothing about finger comfort.
function windows(notes){
  let end=-1,count=0;
  for(const key of [...new Set(notes.map(n=>n.pitch))].sort((a,b)=>a-b)){
    if(key>end){end=key+11;count++;}
  }
  return count;
}
for(const piece of EXAMPLES){
  const data=piece.createMidi();
  const {notes}=parseMidi(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
  console.log("example",piece.id,"notes",notes.length,
    "reading",layout({notes,reading:true}).ready,"memory",layout({notes,reading:false}).ready,
    "movable",windows(notes)<=2);
}
for(const [label,items] of [["main",sets.slice(0,50)],["reserve",reserve22]]){
  const scores=items.map(t=>study(t));
  const count=fn=>scores.filter(fn).length;
  const forms=checkForms(items);
  const n=fn=>forms.reduce((v,r)=>v+fn(r),0);
  console.log(label,{scores:scores.length,reading:count(t=>layout({notes:t.notes,reading:true}).ready),
    memory:count(t=>layout({notes:t.notes,reading:false}).ready),movable:count(t=>windows(t.notes)<=2),
    pairs:n(r=>r.expected),found:n(r=>r.hits),extra:n(r=>r.extra),
    exact:n(r=>r.truth.filter(x=>r.matches.some(y=>String(x)===String(y))).length)});
}
