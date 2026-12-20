import assert from "node:assert/strict";
import {stageResult} from "../apps/web/src/studio/stage-play.js";
import {createEvaluationSession,judgeNoteOn} from "../apps/web/src/live-evaluator.js";
import {followUp,pendingWholes} from "../apps/web/src/studio/recital-week.js";
import {dailyQueue} from "../apps/web/src/studio/review-home.js";
import {packHistory,unpackHistory,periodPlan} from "../apps/web/src/studio/programme-periods.js";
import {sections,sectionScore} from "../apps/web/src/studio/keyboard-route.js";
import {excerpt} from "../apps/web/src/studio/stage-pair.js";
import {adjacentCopies,splitRanges} from "../apps/web/src/studio/phrase-boundaries.js";
import {appointments} from "../apps/web/src/studio/programme-sync.js";
import {EXAMPLES} from "../apps/web/src/examples.js";
import {parseMidi} from "../apps/web/src/midi.js";

const uid=()=>crypto.randomUUID();
const notes=[0,4,8].flatMap((startBeat,i)=>[48,72].map((pitch,k)=>({
  id:2*i+k+1,startBeat,durationBeats:1,velocity:80,hand:k?"right":"left",pitch})));
const score={start:0,end:12,seconds:4,notes,tempoEvents:[{beat:0,bpm:180}],meterEvents:[],entries:[1],tempo:100,reading:false};
function perform(bpm,delay,uniform=false,omit=0){
  const s=createEvaluationSession();
  for(const n of notes){
    if(n.id===omit)continue;
    const event={pitch:n.pitch,beat:n.startBeat+(uniform||n.id===4?delay*bpm/60000:0)};
    if(judgeNoteOn(s,notes,event).type==="extra"){
      s.unmatched=[event];s.extraBars=new Set([1]);
    }
  }
  return stageResult({...score,tempoEvents:[{beat:0,bpm}]},s,true);
}
for(const bpm of [60,120,180])for(const delay of [0,80,100,149,151,160]){
  const row=perform(bpm,delay);
  const outside=bpm===180&&delay>=151;
  assert.equal(row.hits,outside?5:6);assert.equal(row.extras,Number(outside));
  if(delay>=100)assert(row.timing.message.includes(delay+" мс"));
  if(outside)assert.match(row.timing.message,/без зачёта/);
}
assert.match(perform(120,75,true).timing.message,/Общий сдвиг/);
assert.match(perform(180,-100).timing.message,/раньше/);
const ref={title:"Luna",docId:uid(),tempo:100,reading:false,edition:"ed1",remote:"e".repeat(32)};
const base={id:uid(),at:1,rows:[{ref,...perform(180,0,false,4)}]};
const full={id:uid(),at:100,rows:[{ref,...perform(180,0)}]};
const line=[{...ref,score}],day="2026-12-20";
const steps=[];
for(const [i,phase] of ["short1","short2","context"].entries()){
  steps.push({id:base.id,slot:0,bar:1,day,result:"win",at:2+i,attempt:uid(),
    proof:{parent:steps.at(-1)?.attempt??null,phase,hand:"both",first:0,last:i<2?1:2,target:100,tempo:i<2?80:100,
      reading:false,due:null,assisted:false}});
}
const state={line,programId:uid(),history:[base],steps,bookings:{[base.id+"/0/1"]:"2026-12-21"}};
const deadline=4+168*3600000;
assert(followUp(state,deadline).results[0].waiting);
assert.equal(followUp(state,deadline+1).expired,1);
const after=at=>followUp({...state,history:[{...full,at},base]},at);
assert.equal(after(deadline).independent,1);
assert.equal(after(deadline+1).checked,0);
assert(after(deadline+1).results[0].late);
assert.equal(followUp({...state,history:[{...full,at:4},base]}).independent,0);
const another={...state,programId:uid(),history:[full],steps:[]};
assert.equal(followUp({...state,others:[another]}).independent,1);
for(const diff of [{tempo:90},{reading:true},{edition:"alt"}]){
  const alt={...full,rows:[{...full.rows[0],ref:{...ref,...diff}}]};
  assert.equal(followUp({...state,history:[alt,base]}).checked,0);
}
const help={...steps[2],id:uid(),attempt:uid(),at:12,result:"hint"};
const assisted={...another,history:[full,{...base,id:help.id}],steps:[help]};
assert.equal(followUp({...state,others:[assisted]}).independent,0);
const twin={...state,programId:uid(),history:[{...base,id:uid()}]};
twin.steps=steps.map(e=>({...e,id:twin.history[0].id}));
assert.equal(dailyQueue({...state,others:[twin]},300,"2026-12-21").length,1);
assert.equal(followUp({...state,others:[twin]}).trained,1);
assert.equal(pendingWholes(state,day).length,0);
assert.equal(pendingWholes(state,"2026-12-21").length,1);
assert.equal(appointments(state,[])[0].run,base.id);
const packed=packHistory(state);
assert(!/pitch|velocity|startBeat|timing/.test(JSON.stringify(packed)));
assert.equal(unpackHistory(packed,state).steps.length,3);
assert.throws(()=>unpackHistory({...packed,history:[...packed.history,base]},state));
const candidate=periodPlan({...state,catalogue:[{id:state.programId,history:[base,full],steps}]},day);
assert.deepEqual(candidate.runs,[full.id]);

let total=0;
for(const demo of EXAMPLES){
  const m=demo.createMidi(),p=parseMidi(m.buffer.slice(m.byteOffset,m.byteOffset+m.byteLength));
  for(const n of p.notes)n.hand=n.trackRole==="bass"?"left":"right";
  const parts=sections(p);
  assert(parts.every(t=>t.ready));
  const attacks=parts.flatMap(t=>t.notes);
  assert.equal(new Set(attacks).size,p.notes.length);
  assert.equal(attacks.length,p.notes.length);
  for(const t of parts)assert(!t.partner?.some(n=>t.notes.includes(n)));
  total+=attacks.length;
}
assert.equal(total,603);
assert(sectionScore({...score,pedalEvents:[{beat:2,value:127}]},{first:1,last:1},90).crosses);
const note={pitch:60,time:0,length:3,velocity:71};
const clip=excerpt({bars:[{bar:1,start:2,end:4}],ref:[note],played:[note],duration:5},1);
assert.equal(clip.played[0].time,0);assert(clip.played[0].length<2);
const sectionsAB=[0,7].flatMap(first=>[{first,last:first+2,theme:"A"},{first:first+3,last:first+6,theme:"B"}]);
const copies=adjacentCopies(sectionsAB,0,2);
assert.equal(copies.length,1);assert.equal(copies[0].first,7);
assert.deepEqual(splitRanges([],[{first:0,last:6},...copies],4,14).map(g=>g.first),[0,4,7,11]);
assert.equal(adjacentCopies(sectionsAB.slice(0,-1),0,2).length,0);
console.log("2.4 week, late and parallel evidence, assignments, strict timing, archive, comparison, 603 attacks and paired edits OK");
