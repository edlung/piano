import assert from "node:assert/strict";
import {makeEtude,markEtude} from "../apps/web/src/studio/technique.js";
import {timingEvidence,teacherAdvice,weekProgramme} from "../apps/web/src/studio/teacher.js";
import {checkRhythm,earProblem,updateEar} from "../apps/web/src/studio/ear.js";
import {compatible,takeStats} from "../apps/web/src/studio/take-compare.js";
import {chordProposal,applyGroup} from "../apps/web/src/studio/chord-review.js";
import {reviewQueue} from "../apps/web/src/studio/attack-review.js";
import {fragmentRange} from "../apps/web/src/studio/fragment.js";
import {syncFailure,retryMs} from "../apps/web/src/studio/sync.js";
import {traceBuffer} from "../apps/web/src/motion/touch-trace.js";
import {fingerHints} from "../apps/web/src/motion/playing-aids.js";
import {parseMidi} from "../apps/web/src/midi.js";
import {writeArrangementMidi} from "../apps/web/src/midi-writer.js";
import {createFaithfulArrangement} from "../apps/web/src/arrangement.js";

const attacks=[{id:"l",hand:"left",startBeat:3},{id:"r",hand:"right",startBeat:3},
  {id:"s",hand:"right",startBeat:3},{id:"miss",hand:"left",startBeat:8}];
const evidence=timingEvidence(attacks,new Map([["l",-.15],["r",.12],["s",.08]]),b=>Math.floor(b/4),b=>b/2);
assert.deepEqual(evidence,[{index:0,early:1,late:0,pairs:1,gap:-125}]);
const now=new Date(2026,11,13,12);
const pass={tempo:80,accuracy:90,at:now.toISOString(),insight:{score:"a",hand:"both",mode:"practice",rhythm:92,
  bars:[{count:3,index:0,late:1,missed:0,left:1,right:0,extra:0}],timing:evidence}};
const course={layout:{playable:[0,1],parts:new Map([[0,3],[1,2]]),score:"a"},choice:{anchor:0,hand:"both",tempo:80},sessions:[pass]};
assert.equal(teacherAdvice(course).times,0);
course.sessions.push(pass);
const tip=teacherAdvice(course);
assert.deepEqual([tip.kind,tip.tempo,tip.hand,tip.times],["leftFirst",60,"both",2]);
const days=weekProgramme(course,tip,now);
assert.equal(days.length,7);
assert.equal(days[0].date.getDay(),1);
assert.equal(days[6].today,true);
assert.equal(days[6].completed,2);
for(const changed of [{score:"other"},{mode:"wait"},{timing:[]},{hand:"right"}]) {
  const sessions=[pass,{...pass,insight:{...pass.insight,...changed}}];
  assert.equal(teacherAdvice({...course,sessions}).times,0);
}
for(const changed of [{partial:true},{tempo:85}])
  assert.equal(teacherAdvice({...course,sessions:[pass,{...pass,...changed}]}).times,0);
const fixed={...pass,insight:{...pass.insight,timing:[],bars:[{...pass.insight.bars[0],late:0,left:0}]}};
assert.equal(teacherAdvice({...course,sessions:[pass,pass,fixed]}).times,0);
assert.equal(teacherAdvice({...course,sessions:[fixed,fixed]}).tempo,85);

for(const kind of ["scale","broken","chords","leaps","pulse","independent","swell"]) {
  const notes=makeEtude(kind,67,"both");
  const bytes=writeArrangementMidi({tempoEvents:[{beat:0,bpm:80}]},{
    leftHand:notes.filter(n=>n.hand==="left"),rightHand:notes.filter(n=>n.hand==="right")});
  const song=parseMidi(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),"test.mid");
  markEtude(song,{notes,kind});
  const score=createFaithfulArrangement(song);
  for(const side of ["left","right"]) {
    const part=score[side+"Hand"];
    assert.ok(part.length>0);
    const digits=fingerHints(part);
    assert.deepEqual(part.map(n=>digits.get(n.id)),notes.filter(n=>n.hand===side).map(n=>n.finger));
  }
}
assert.deepEqual(makeEtude("jump",60,"both",{hand:"left",from:52,pitch:55}).slice(0,3).map(n=>n.pitch),[52,55,52]);
assert.equal(makeEtude("scale",62,"left").some(n=>n.hand==="right"),false);
for(const kind of ["note","interval","chord","melody","rhythm"]) for(const level of [1,2,3]) {
  for(const edge of [0,.999]) {
    const problem=earProblem(kind,level,()=>edge);
    assert.ok(problem.events.every(n=>n.pitch>=21 && n.pitch<=108 && Number.isFinite(n.time)));
    assert.ok(problem.answer.every(text=>problem.choices.includes(text)));
    if(kind==="rhythm") {
      assert.ok(checkRhythm(problem.events,problem.events.map(n=>n.time+17)).pass);
      assert.ok(!checkRhythm(problem.events,problem.events.map(()=>0)).pass);
    }
  }
}
let stats={level:1,correct:0,total:0,streak:0};
for(const passed of [true,true,true]) stats=updateEar(stats,passed);
assert.equal(stats.level,2);
assert.equal(updateEar(updateEar(stats,false),false).level,1);
const row={id:"a",document:"doc",owner:"local",hand:"both",mode:"practice",tempo:80,
  reference:[{pitch:60,beat:0,time:0,bar:0,length:1}],notes:[{delta:.03},{delta:null}]};
const other={...row,id:"b"};
assert.ok(compatible(row,other));
for(const change of [{document:"other"},{owner:"else"},{tempo:75},{hand:"left"},{partial:true},
  {reference:[{...row.reference[0],pitch:62}]}]) assert.ok(!compatible(row,{...other,...change}));
assert.deepEqual(takeStats(row),{hits:1,extra:1,ms:30,velocity:null,length:null,pedal:null});
assert.deepEqual(takeStats({...row,notes:[{midi:true,released:true,length:.24,velocity:72,delta:-.04}],
  pedal:[{beat:1,value:127},{beat:2,value:0}]}),{hits:1,extra:0,ms:40,velocity:72,length:240,pedal:.5});
const trace=traceBuffer();
for(let i=0;i<60;i++) trace.attack(48,72,i,null);
trace.release(48,59.5);
assert.equal(trace.events.length,48);
assert.equal(trace.events.at(-1).end,59.5);
trace.clear();assert.equal(trace.events.length,0);
assert.deepEqual(fragmentRange(15,45,12),{from:25,to:37});
assert.deepEqual(fragmentRange(15,45,30),{from:33,to:45});
assert.equal(fragmentRange(0,2,0),null);
const base={leftHand:[],rightHand:[{id:"do",pitch:60,startBeat:1,durationBeats:1,velocity:80},
  {id:"harm",pitch:72,startBeat:1,durationBeats:.1,velocity:26}]};
const song={notes:base.rightHand,analysis:{errorRisk:{harm:90},comparison:{primaryOnly:["harm"],alternateOnly:[
  {pitch:64,start:1.05,duration:.6,velocity:68},{pitch:67,start:2,duration:.6,velocity:70}]}}};
const queue=reviewQueue(song,base);
const group=chordProposal(queue,queue[0],b=>b/2,base.rightHand);
assert.equal(group.length,2);
const applied=applyGroup(base,group);
assert.deepEqual(applied.rightHand.map(n=>n.pitch),[60,64]);
assert.deepEqual(base.rightHand.map(n=>n.pitch),[60,72]);
assert.equal(reviewQueue(song,applied).filter(n=>!n.done).length,1);
assert.equal(applyGroup({...base,rightHand:base.rightHand.slice(1)},[group[0]]),null);
assert.deepEqual([401,403,404,408,409,413,422,429,503,undefined].map(syncFailure),
  ["login","paused","paused","retry","conflict","paused","paused","retry","retry","retry"]);
assert.deepEqual([0,1,2,3,4,5,100].map(retryMs),[5000,10000,20000,40000,80000,120000,120000]);
