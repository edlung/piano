import assert from "node:assert/strict";
import {continueWeek,follows,mergeWeeks,newWeek,restoreWeek,recordWeek,weekProgress} from "../apps/web/src/studio/week-record.js";
import {nextWeek,compareControls,weekStats} from "../apps/web/src/studio/week-coach.js";
import {reconcile} from "../apps/web/src/studio/reconcile.js";

const layout={score:"duo",parts:new Map([[0,3],[1,2],[3,3],[5,1]]),playable:[0,1,3,5]};
const fresh=(created,tempo=90)=>newWeek(layout,Array.from({length:7},(_,i)=>({
  first:0,last:i>3?1:0,mode:i===1?"wait":"practice",hand:i===1?"left":"both",
  tempo:i===6?tempo:tempo-5,title:"Day "+i,
})),"2026-12-13",created);

function pass(plan,index,accuracy=96,rhythm=90,minimum=plan.tasks[index].tempo) {
  const task=plan.tasks[index];
  return recordWeek(plan,{expected:16,accuracy,extras:0,
    insight:{...task,score:plan.score,rhythm:task.mode==="wait"?null:rhythm,
      week:{id:plan.id,index,minimum}}},plan.created+index+1);
}
function earn(plan) {
  for(let i=0;i<7;i++) plan=pass(plan,i);
  return plan;
}
const first=earn(fresh(1)),partial=pass(fresh(10),0);
assert.equal(nextWeek(partial,layout),null);
assert.equal(continueWeek(fresh(20),partial).history,undefined);
const second=continueWeek(fresh(20),first);
assert.equal(first.history,undefined);
assert.equal(second.history.length,1);
assert.ok(follows(second,first));
assert.equal(second.history[0].marks[0].last,undefined);
assert.equal(second.history[0].focus,undefined);
assert.deepEqual(weekProgress(second),{completed:0,next:0});
assert.deepEqual(weekStats(second.history[0]),{accuracy:96,rhythm:90,tempo:90});
assert.deepEqual(restoreWeek(JSON.parse(JSON.stringify(second)),layout),second);
assert.deepEqual(continueWeek(fresh(30),second).history,second.history);
assert.equal(restoreWeek({...second,history:[partial,null,{...first,score:"wrong"},{...first,created:21},second]},layout).history,undefined);
assert.deepEqual(restoreWeek({...second,history:[{...first,history:[first]},first]},layout),second);
assert.equal(restoreWeek(second,{...layout,score:"edited"}),null);
assert.equal(continueWeek(fresh(30),{...first,score:"foreign"}).history,undefined);
const improved=pass(first,6,100,98);
const joined=mergeWeeks(second,improved,layout);
assert.deepEqual(mergeWeeks(improved,second,layout),joined);
assert.deepEqual(mergeWeeks(joined,second),joined);
assert.equal(joined.history.length,1);
assert.equal(joined.history[0].marks[6].best.accuracy,100);
assert.equal(joined.id,second.id);
const project=week=>({documentId:"piece",revision:7,provenance:{lesson:{
  sessions:[],study:{version:1,score:"duo",week},journal:{version:1,score:"duo",events:[],recitals:[]},
}}});
assert.deepEqual(reconcile(project(second),project(improved)).provenance.lesson.study.week,joined);
assert.deepEqual(reconcile(project(improved),project(second)).provenance.lesson.study.week,joined);
assert.equal(reconcile(project(second),project(fresh(25))),null);
let many=first;
for(let i=1;i<=16;i++) many=earn(continueWeek(fresh(i*10),many));
assert.equal(many.history.length,12);
assert.equal(many.history[0].created,150);
assert.equal(many.history[11].created,40);
assert.ok(!many.history.some(h=>h.history));
assert.deepEqual(restoreWeek(many),many);
assert.ok(JSON.stringify(many).length<30000);

const advice=nextWeek(first,layout);
assert.equal(advice.kind,"faster");
assert.equal(advice.tasks[6].tempo,95);
assert.equal(first.tasks[6].tempo,90);
const nextArea=nextWeek(earn(fresh(10,100)),layout);
assert.equal(nextArea.kind,"phrase");assert.equal(nextArea.bar,3);
const single={...layout,playable:[0,1]};
assert.equal(nextWeek(earn(fresh(10,100)),single).kind,"steady");
const less=(i,fields)=>({...first,marks:first.marks.map((m,j)=>i!==j?m:{best:{...m.best,...fields}})});
const notes=nextWeek(less(1,{accuracy:81}),layout);
assert.equal(notes.kind,"notes");assert.equal(notes.tasks[0].mode,"wait");
assert.equal(notes.tasks[0].hand,"left");assert.equal(notes.tasks[6].tempo,90);
const pulse=nextWeek(less(5,{rhythm:69}),layout);
assert.equal(pulse.kind,"rhythm");assert.equal(pulse.tasks[0].tempo,80);
assert.equal(pulse.tasks[0].last,1);
assert.equal(nextWeek(less(6,{rhythm:84}),layout).kind,"rhythm");
const direct=compareControls(first,improved);
assert.equal(direct.accuracy,4);assert.equal(direct.rhythm,8);
const faster=compareControls(first,earn(fresh(10,95)));
assert.equal(faster.tempo,5);assert.equal(faster.accuracy,null);assert.equal(faster.rhythm,null);
const changed=compareControls({...first,tasks:first.tasks.map(t=>({...t,first:1}))},first);
assert.equal(changed.same,false);assert.equal(changed.tempo,null);
assert.equal(weekStats(less(1,{rhythm:0})).rhythm,90);
