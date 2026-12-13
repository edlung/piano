import assert from "node:assert/strict";
import {newWeek,restoreWeek,weekProgress,recordWeek,mergeWeeks,weekTask,reasonFor} from "../apps/web/src/studio/week-record.js";
import {reconcile} from "../apps/web/src/studio/reconcile.js";

const layout={score:"full",playable:[0,2,3],parts:new Map([[0,3],[2,2],[3,1]])};
const days=Array.from({length:7},(_,i)=>({
  title:"Day "+(i+1),first:0,last:i===6?3:0,tempo:i===6?100:80,mode:i===1?"wait":"practice",
  hand:i===1?"left":"both",today:true,completed:17,
}));
const fresh=newWeek(layout,days,"2026-12-30",100);
assert.deepEqual(weekProgress(fresh),{completed:0,next:0});
assert.ok(!("completed" in fresh.tasks[0]));
assert.equal(weekTask(fresh,1).leadIn,false);
assert.equal(weekTask(fresh,2).leadIn,true);
assert.equal(weekTask(fresh,2,false).leadIn,false);
assert.equal(weekTask(fresh,7),null);
const change=(index,patch)=>({...fresh,tasks:fresh.tasks.map((t,i)=>index===i?{...t,...patch}:t)});
for(const bad of [
  null,{}, {...fresh,score:"edited"},{...fresh,day:"2026-02-30"},{...fresh,created:Infinity},
  {...fresh,tasks:null},{...fresh,tasks:new Array(7)},change(0,{hand:"feet"}),change(2,{first:2,last:2,hand:"left"}),
  change(1,{first:1,last:1}),change(3,{tempo:130}),change(4,{mode:"demo"}),change(6,{mode:"wait"}),
]) assert.equal(restoreWeek(bad,layout),null);
assert.deepEqual(restoreWeek({...fresh,marks:[{best:{at:100,accuracy:100}}],focus:{at:123,index:7}},layout),fresh);

function pass(i,edits={}) {
  const {first,last,mode,hand,tempo}=fresh.tasks[i];
  return {accuracy:95,expected:20,extras:0,insight:{first,last,mode,hand,score:"full",rhythm:mode==="wait"?null:80,
    week:{id:fresh.id,index:i,minimum:tempo}},...edits};
}
function revised(i,edits) {
  const row=pass(i);
  return {...row,insight:{...row.insight,...edits}};
}
for(const invalid of [
  pass(0,{partial:true}),pass(0,{expected:0}),pass(0,{accuracy:110}),revised(0,{week:null}),
  revised(0,{first:2}),revised(0,{hand:"left"}),revised(0,{mode:"wait"}),revised(0,{score:"different"}),
  revised(0,{week:{id:"another",index:0,minimum:95}}),revised(0,{memory:{}}),revised(0,{lesson:{}}),
]) assert.equal(recordWeek(fresh,invalid),null);
for(const {row,why} of [
  {row:pass(0,{accuracy:79}),why:"80 %"},
  {row:pass(1,{extras:1}),why:"Лишних"},
  {row:revised(0,{rhythm:64}),why:"65 %"},
  {row:pass(6,{accuracy:89}),why:"90 %"},
  {row:revised(6,{rhythm:74}),why:"75 %"},
  {row:revised(6,{week:{id:fresh.id,index:6,minimum:95}}),why:"100 %"},
]) {
  const i=row.insight.week.index;
  const plan=recordWeek(fresh,row,200);
  assert.deepEqual(weekProgress(plan),{completed:0,next:i});
  assert.ok(reasonFor(i,plan.tasks[i],plan.marks[i].last).includes(why));
}
const passA=recordWeek(fresh,pass(0),200);
const passB=recordWeek(fresh,pass(1),250);
const missed=recordWeek(passA,pass(0,{accuracy:5}),300);
assert.deepEqual(weekProgress(missed),{completed:1,next:1});
assert.equal(missed.marks[0].best.accuracy,95);
assert.equal(missed.marks[0].last.accuracy,5);
const both=mergeWeeks(missed,passB,layout);
assert.deepEqual(weekProgress(both),{completed:2,next:2});
assert.deepEqual(mergeWeeks(passB,missed,layout),both);
assert.deepEqual(mergeWeeks(both,passA,layout),both);
assert.deepEqual(mergeWeeks(both,both,layout),both);
assert.deepEqual(weekProgress(fresh),{completed:0,next:0});
let complete=both;
for(let i=2;i<7;i++) complete=recordWeek(complete,pass(i),300+i);
assert.deepEqual(weekProgress(complete),{completed:7,next:-1});
const following=newWeek(layout,days,"2027-01-06",400);
assert.deepEqual(mergeWeeks(following,complete,layout),following);
assert.deepEqual(mergeWeeks(complete,following,layout),following);

const project=week=>({documentId:"same",revision:8,song:{title:"Suite"},provenance:{lesson:{
  sessions:[],study:{version:1,score:"full",week},journal:{version:1,score:"full",events:[],recitals:[]},
}}});
const joined=reconcile(project(missed),project(passB));
assert.equal(joined.revision,9);
assert.deepEqual(joined.provenance.lesson.study.week,both);
assert.equal(reconcile(project(complete),project(following)),null);
assert.equal(reconcile(project(passA),project(passA)),null);
assert.equal(reconcile(project(passA),{...project(passB),documentId:"unrelated"}),null);
