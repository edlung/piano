import assert from "node:assert/strict";
import {createTimeMap} from "../apps/web/src/musical-time.js";
import {createEvaluationSession,judgeNoteOn} from "../apps/web/src/live-evaluator.js";
import {stageResult,stageScore} from "../apps/web/src/studio/stage-play.js";
import {pieceKey,previous,historyOf,mergeProgram,stepsOf,submission} from "../apps/web/src/studio/programme-events.js";
import {layout} from "../apps/web/src/studio/stage-keys.js";
import {fragment,progress,followUp} from "../apps/web/src/studio/concert-review.js";
import {betterDrill,entryQueue,storeDrill,nextDrill,pendingEntry} from "../apps/web/src/studio/entry-focus.js";
import {targetFor,judgeControl,recordControl} from "../apps/web/src/studio/performance-goal.js";
import {civilDay} from "../apps/web/src/studio/review-calendar.js";
import {reach} from "../apps/web/src/studio/arrangement-trial.js";
import {hardestBar} from "../apps/web/src/studio/light-phrase.js";
import {studies22,pieces22} from "../tools/astra_songs/studies22.mjs";
import {followScore} from "../apps/web/src/studio/follower.js";
import {reserve22} from "../tools/astra_songs/reserve22.mjs";
import {pieces} from "../tools/astra_songs/studies18.mjs";
import {pieces19} from "../tools/astra_songs/studies19.mjs";
import {pieces20} from "../tools/astra_songs/studies20.mjs";
import {pieces21} from "../tools/astra_songs/studies21.mjs";
import {checkForms} from "../tools/astra_songs/form18.mjs";
const timeMap=createTimeMap({tempoEvents:[{beat:0,bpm:120}]});
const doc={timeMap,endBeat:()=>12,barCount:()=>3,beatAtBarIndex:b=>b*4};
const notes=[0,4,8].flatMap(startBeat=>[48,72].map((pitch,i)=>({pitch,startBeat,durationBeats:1,hand:i?"right":"left"})));
const piece=stageScore(doc,notes,100,true,[1]);
const ref={title:"Luna",edition:"A",docId:"id",remote:"a".repeat(32),tempo:100,reading:true};
const play=(skip=[],wrong=0,complete=true)=>{
  const session=createEvaluationSession();
  for(const n of piece.notes)if(!skip.includes(n.id))
    judgeNoteOn(session,piece.notes,{pitch:n.pitch+wrong,beat:n.startBeat});
  if(wrong===1)judgeNoteOn(session,piece.notes,{pitch:48,beat:0});
  return {...stageResult(piece,session,complete),ref};
};
const five=play([4]),silent=play([1,2,3,4,5,6]),stop=play([],0,false),perfect=play();
assert.equal(five.accuracy,83);
assert.equal(five.issues[0].bar,1);
assert(five.issues[0].mandatory);
assert.equal(five.issues[0].hand,"right");
assert.equal(silent.status,"silent");assert.equal(silent.accuracy,null);
assert.equal(stop.status,"stopped");assert.equal(play([],12).status,"wrong");
assert.equal(play([],1).extras,6);
assert.equal(play([1,2]).status,"partial");
assert.equal(play([1]).issues[0].bar,0);
const other={...perfect,ref:{...ref,docId:"different"}};
const history=[{id:"B",at:4,rows:[stop]},{id:"C",at:3,rows:[silent]},
  {id:"A",at:2,rows:[other,five]}];
assert.equal(perfect.accuracy-previous(history,pieceKey(ref)).accuracy,17);
for(const change of [{tempo:90},{reading:false},{edition:"new"}])
  assert.equal(previous(history,pieceKey({...ref,...change})),null);
assert.equal(historyOf(history,history).length,3);
const a={refs:[ref],at:1,history:history.slice(0,1)},b={...a,at:2,history:history.slice(1)};
assert.deepEqual(mergeProgram(null,a,b),mergeProgram(null,b,a));
assert.deepEqual(mergeProgram(null,a,b).history,history);
assert(mergeProgram(null,a,{...b,refs:[other.ref]}).other);
const send=submission({programId:"one",line:[{...ref,score:piece}],history,steps:[]});
assert.equal(JSON.stringify(send).includes("startBeat"),false);
const sample=fragment(piece,1,0);
assert.equal(sample.tempo,80);assert.equal(sample.notes.length,4);assert.equal(sample.end,8);
assert.equal(fragment(piece,1,3,true).reading,false);
assert.deepEqual(layout({...piece,reading:false}).keys,[3,5]);
assert(!layout({...piece,reading:false,notes:notes.concat({...notes[0],pitch:61})}).ready);
const day="2026-12-31";
const steps=[1,2,3].map(i=>({attempt:"s"+i,result:"win",id:"A",slot:1,bar:1,at:i+4,day}));
assert.equal(stepsOf(steps,steps.slice().reverse()).length,3);
assert.equal(progress(steps,"A",1,1).due,"2027-01-01");
assert.equal(progress([...steps,{...steps[1],attempt:"new",at:8,result:"fail"}],"A",1,1).wins,0);
const check=followUp({history:[{id:"D",at:10,rows:[perfect]},...history],steps});
assert.deepEqual([check.trained,check.checked,check.clean],[1,1,1]);
assert.equal(civilDay(new Date("2026-12-31T23:02Z"),"Europe/Oslo"),"2027-01-01");

for(const count of [1,2,32]){
  const entries=Array.from({length:count},(_,i)=>i*3);
  const goal={entries,reading:true};
  const task={full:"A",tempo:100},target=targetFor(goal,task,100);
  const reference=entries.map((bar,id)=>({bar,id,pitch:72,hand:"right",beat:bar*4}));
  const decision=judgeControl({complete:true,target:100,qualified:true},
    {mode:"practice",hand:"both",reference,notes:[]},target);
  let plan=recordControl({goal},decision,{hits:100,expected:132,accuracy:76,insight:{}},day,1,"one");
  assert.equal(entryQueue(plan,day).length,count);
  const first=pendingEntry(plan,day);
  let drill;
  for(let i=0;i<3;i++){
    const issue=pendingEntry(plan,day);
    drill=nextDrill(drill,issue,true,day,i+2);
    plan=storeDrill(plan,drill);
  }
  assert.equal(entryQueue(plan,day).length,count-1);
  if(count>1)assert.equal(pendingEntry(plan,day).bar,3);
  const month="2027-01-";
  for(const d of ["01","03","07"]){
    const issue=pendingEntry(plan,month+d);
    assert.equal(issue.bar,first.bar);assert.equal(issue.due,month+d);
    drill=nextDrill(drill,issue,true,month+d,10+Number(d));
    plan=storeDrill(plan,drill);
  }
  assert.equal(entryQueue(plan,month+"09").length,count-1);
  const old=nextDrill(null,first,true,day,50);
  const miss=nextDrill(old,{...first,wins:1},false,day,51);
  for(const pair of [[old,miss],[miss,old]])assert.equal(betterDrill(...pair,[]).wins,0);
  assert.equal(pendingEntry(plan,day,"new edition"),null);
}
const held=[{pitch:48,startBeat:3,durationBeats:3,hand:"left"},{pitch:62,startBeat:4,durationBeats:1,hand:"left"}];
assert.equal(reach(held).widest,14);
assert.equal(hardestBar({bars:[{a:0,b:4},{a:4,b:8}]},held,0,1).bar,1);
assert.equal(reach([{...held[0],durationBeats:1,pedal:true},held[1]]).widest,0);
const forms=checkForms(pieces22);
assert.equal(forms.length,12);
assert(forms.every(r=>r.extra===0&&r.hits===r.expected));
function quality(scores,minimum){
  assert(scores.every(r=>!r.extra&&r.hits===r.expected));
  const exact=scores.reduce((sum,row)=>sum+row.truth.filter(p=>row.matches.some(q=>String(p)===String(q))).length,0);
  assert(exact>=minimum);
}
quality(forms,11);
quality(checkForms(reserve22),12);
quality(checkForms([...pieces,...pieces19,...pieces20,...pieces21]),33);
for(const row of studies22()){
  const track=followScore(row.notes);
  for(const e of row.events){
    if(e.up){track.release(e.pitch);continue;}
    const pos=track.position(),got=track.attack([e.pitch],e.time);
    if(e.wait){assert(got.choices?.length);assert.equal(track.position(),pos);}
    else if(e.index==null)assert(!got);
    else assert.equal(got.index,e.index);
  }
}
