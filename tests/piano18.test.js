import assert from "node:assert/strict";
import {checkForms} from "../tools/astra_songs/form18.mjs";
import {lessonPlan} from "../apps/web/src/studio/phrase-course.js";
import {assignments,pinFor,schedulePin,savedNotes} from "../apps/web/src/studio/study-agenda.js";
import {assessStep,neighbours,stepRange} from "../apps/web/src/studio/journey-plan.js";
import {mergeBooks} from "../apps/web/src/studio/book-merge.js";
import {withPlan,restoredBook} from "../apps/web/src/piano-migration.js";
import {reconcile} from "../apps/web/src/studio/reconcile.js";
import {finding,comparable} from "../apps/web/src/studio/phrase-feedback.js";
import {disputed,returnAttack} from "../apps/web/src/studio/attack-repair.js";
import {takeStats} from "../apps/web/src/studio/take-compare.js";
import {sameRecording} from "../apps/web/src/studio/reimport.js";
import {writeArrangementMidi} from "../apps/web/src/midi-writer.js";
import {handsFor} from "../apps/web/src/studio/piano-score.js";
import {createTimeMap} from "../apps/web/src/musical-time.js";

const forms=checkForms();
let hits=0,truth=0,extra=0;
for(const row of forms){
  hits+=row.hits;truth+=row.expected;extra+=row.extra;
  if(!row.expected)assert.equal(row.extra,0);
}
assert.ok(hits/(hits+extra)>=.9&&hits/truth>=.8);
const bars=Array.from({length:14},(_,i)=>({i,a:i*4,b:i*4+4}));
const notes=bars.flatMap(({a,i})=>[48,72].map(pitch=>({id:i+"-"+pitch,pitch,hand:pitch>60?"right":"left",
  startBeat:a,velocity:80,durationBeats:i===5&&pitch===72?5:1})));
notes.splice(13,1);
const v={notes,revision:2,span:9,level:1};
const tags=[{first:0,last:5,title:"Куплет"},{first:6,last:13,title:"Припев"}];
const book={format:1,source:"x",voicing:18,level:1,span:9,mode:"local",first:0,last:3,config:{tempo:75},
  courses:[],assignments:[],journeys:[],variants:[{id:"1-9",edits:[]}],tags};
const plan=lessonPlan(book,v,bars,"1-9");
const pin=pinFor(book,{...plan,step:"left"},v,bars);
const saved=schedulePin(book,pin,"2026-12-21");
const held=assignments(saved,14)[0];
assert.deepEqual(savedNotes(held,bars).map(n=>n.pitch),[48,72,48,72,48,72,48,72]);
assert.equal(savedNotes({...held,notes:[[800,0,1,1,2]]},bars).length,0);
const other={...book,first:6,last:13};
const savedTwice=schedulePin(saved,pinFor(other,lessonPlan(other,v,bars,"1-9"),v,bars),"2026-12-21");
assert.equal(savedTwice.assignments[1].title,"Припев");
const crowded={...savedTwice,pinned:held,courses:Array.from({length:25},(_,i)=>({key:"different-"+i,step:"done"}))};
const changed=beat=>({...v,revision:3,notes:notes.map(n=>n.startBeat===beat?{...n,velocity:50}:n)});
assert.equal(lessonPlan(crowded,changed(44),bars,"1-9").step,"left");
assert.equal(lessonPlan(crowded,changed(4),bars,"1-9").step,"right");
const edited={...saved,first:11,last:11,variants:[{id:"1-9",edits:[{bar:12}]}]};
const next={...saved,first:6,last:13,assignments:[{...held,step:"both"}]};
const postponed={...saved,assignments:[{...held,due:"2026-12-24"}]};
for(const [a,b] of [[edited,next],[next,edited]]){
  const result=mergeBooks(saved,a,b);
  assert.deepEqual(result.variants,edited.variants);
  assert.equal(result.assignments[0].step,"both");
  assert.deepEqual(mergeBooks(saved,result,b).assignments,result.assignments);
}
const moved=mergeBooks(saved,next,postponed);
assert.equal(moved.assignments[0].step,"both");assert.equal(moved.assignments[0].due,"2026-12-24");
assert.equal(mergeBooks(saved,edited,{...edited,variants:[{id:"1-9",edits:[{bar:12,gain:2}]}]}),false);
assert.equal(mergeBooks(saved,next,book),false); // deletion versus a completed step
assert.equal(mergeBooks(saved,edited,{...saved,at:4500}).variants[0].edits.length,1);
const old=withPlan({},savedTwice);
delete old.piano17.assignments;
assert.equal(restoredBook(old).assignments.length,2);
const project=(piano17,at)=>({revision:3,documentId:"same",song:{title:"A"},provenance:{piano17,lesson:{
  sessions:[],study:{score:"x",cells:[]},journal:{score:"x",events:[["attempt",at,20,1]]}}}});
const at=Date.now();
const merge=reconcile(project(edited,at),project(next,at),false,saved);
assert.equal(merge.provenance.lesson.journal.events.length,1);
assert.equal(merge.provenance.piano17.assignments[0].step,"both");
assert.equal(merge.provenance.piano17.variants[0].edits.length,1);
assert.equal(reconcile(project(edited,at),project(next,at)),null);
assert.equal(reconcile(project(edited,at),{...project(next,at),documentId:"other"},false,saved),null);

const student=project(next,at);
student.provenance.lesson.study={score:"temporary",cells:[[0,0,1]]};
const shared=reconcile(student,project(edited,at),false,saved);
assert.equal(shared.provenance.lesson.study.score,"x");assert.deepEqual(shared.provenance.lesson.study.cells,[]);
assert.equal(shared.provenance.piano17.assignments[0].step,"both");
const pair=neighbours([],tags,6,13,14);
assert.deepEqual(pair,{first:0,split:6,last:13});
const task={...pair,stage:"bridge",tempo:75};
assert.deepEqual(stepRange(task,14),{first:4,last:7});
const played={expected:7,hits:7,extras:0,accuracy:100,insight:{hand:"both",mode:"practice",transitions:[{bar:5,ms:6}]}};
const joined=assessStep(task,played,75,false,true).task;
assert.ok(joined.bridge);assert.deepEqual(stepRange(joined,14),{first:0,last:13});
const whole=assessStep(joined,played,75).task;
assert.equal(whole.stage,"whole");assert.ok(whole.joined);
const success={...played,insight:{...played.insight,recital:{complete:true}}};
assert.equal(assessStep(whole,success,75).task.runs,1);
for(const override of [{hand:"left"},{duet:true},{mode:"demo"},{mode:"wait"},{recital:{complete:false}},{memory:{stage:1}}]){
  assert.ok(!assessStep(whole,{...success,insight:{...success.insight,...override}},75).passed);
}
assert.ok(!assessStep(task,played,85).passed);
assert.ok(!assessStep(task,played,75,true).passed);
assert.ok(!assessStep(task,{...played,hits:0},75).passed);
assert.ok(!assessStep(task,{...played,insight:{...played.insight,transitions:[]}},75,false,true).passed);
const midi=()=>writeArrangementMidi({tempoEvents:[{beat:0,bpm:110}]},handsFor(notes));
const original=midi();
const crossing=handsFor(notes).rightHand.filter(n=>n.startBeat<28&&n.startBeat+n.durationBeats>24);
assert.equal(crossing.length,1);assert.equal(crossing[0].durationBeats,5);
assert.deepEqual(original,midi());

const base={owner:"abc",document:"doc",hand:"right",first:0,last:3,mode:"practice",tempo:90,kind:"right",edition:"a",
  reference:[{id:1,time:0,bar:0,pitch:72,length:.4,beat:0,hand:"right",velocity:72}]};
const hit={expectedId:1,bar:0,delta:0,time:0,pitch:72,offset:0};
const row={...base,id:1,notes:[hit]};
assert.match(finding({...row,notes:[]}).text,/Нет входных/);
for(const [offset,kind] of [[.4,"late"],[-.3,"early"]]){
  const prior={...row,id:2,notes:[{...hit,offset}]};
  assert.equal(finding(prior).kind,kind);assert.match(finding(row,prior).text,/теперь/);
  for(const change of [{tempo:80},{first:1},{last:4},{edition:"b"},{hand:"both"},{partial:true},{kind:"memory"},{owner:"other"}]){
    assert.equal(comparable({...prior,...change},row),false);
    assert.doesNotMatch(finding(row,{...prior,...change}).text,/теперь/);
  }
}
const extraNote={pitch:65,time:.2,bar:0};
assert.equal(finding({...row,notes:[hit,extraNote]}).kind,"extra");
assert.equal(finding({...row,notes:[{...extraNote,bar:2}]}).kind,"miss");
assert.equal(takeStats({...row,notes:[{...hit,midi:true,velocity:80}]}).pedal,null);
const filtered={pitch:75,start:1.5,duration:.5,hand:"right",velocity:64};
const song={analysis:{comparison:{filteredPrimary:[filtered]}},tempoEvents:[{beat:0,bpm:110}]};
const simple={...v,notes:notes.slice(0,2)};
const score={bars,map:createTimeMap(song)};
const restored=returnAttack(score,simple,0,disputed(song,simple,bars[0])[0]);
assert.equal(disputed(song,restored,bars[0]).length,0);assert.equal(simple.notes.length,2);
assert.throws(()=>returnAttack(score,simple,0,{...filtered,duration:5}));
assert.ok(sameRecording({digest:"x",start:10,end:30},{digest:"x",start:10,end:30}));
assert.ok(!sameRecording({digest:"x",start:10,end:30},{digest:"x",start:0,end:30}));
assert.ok(!sameRecording(null,null,{url:"a"},{url:"b"}));
