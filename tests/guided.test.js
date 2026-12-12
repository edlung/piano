import assert from "node:assert/strict";
import { createAttemptWindow } from "../apps/web/src/attempt-window.js";
import { dayKey } from "../apps/web/src/practice-history.js";
import { buildLesson,layoutFor,lessonStamp,progressFor,qualifying,shelfSessions,tasksFor,validChoice } from "../apps/web/src/studio/lesson-path.js";

const now=new Date(2026,11,12,10);
const notes=[{pitch:50,startBeat:4,durationBeats:1,hand:"left"},
  {pitch:67,startBeat:4.5,durationBeats:1,hand:"right"},
  {pitch:70,startBeat:12,durationBeats:1,hand:"right"}];
const map={beatToSeconds:b=>b/2};
const doc={version:1,song:{title:"Этюд"},documentId:"study",timeMap:map,
  allNotes:()=>notes,barIndexAtBeat:b=>Math.floor(b/4),barCount:()=>5};
const layout=layoutFor(doc);
assert.equal(layoutFor(doc),layout);
assert.deepEqual(layout.playable,[1,3]);
const attempt={documentId:"study",title:"Этюд",at:now.toISOString(),accuracy:50,tempo:100,
  insight:{mode:"practice",hand:"both",first:1,last:3,bars:[
    {index:1,count:2,missed:1,left:1,right:0,late:0,extra:0}]}};
const plan=(rows,pref=null,when=now)=>buildLesson(doc,rows,100,pref,when);
const first=plan([attempt]);
assert.equal(first.choice.anchor,1);
assert.equal(first.tasks[0].hand,"left");
assert.deepEqual(first.tasks.map(t=>t.last),[1,1,3]);
assert.equal(first.completed,0);
const result=(task,minimum=task.tempo,accuracy=100)=>({...attempt,tempo:task.tempo,accuracy,
  insight:{bars:[{index:1,count:1,missed:0,left:0,right:0,late:0,extra:0}],score:layout.score,
    mode:task.mode,hand:task.hand,first:task.first,last:task.last,
    goalTempo:task.goalTempo,lesson:lessonStamp(task,minimum)}});
const warm=result(first.next);
const rows=[attempt,warm];
const later=plan(rows);
assert.equal(later.completed,1);
assert.equal(later.next.step,1);
assert.equal(later.choice.hand,"left","a perfect step must not erase the chosen hand");
assert.equal(plan([...rows,{...warm,accuracy:32}]).completed,1);
assert.equal(plan([{...warm,partial:true}]).completed,0);
assert.equal(plan([{...warm,documentId:"different"}]).completed,0);
assert.equal(plan(rows,null,new Date(2026,11,13,0,1)).completed,0);
assert.equal(qualifying(result(later.next,90,79),later.next),false);
assert.equal(qualifying(result(later.next,90,80),later.next),true);
assert.equal(qualifying(result(later.next,70),later.next),false);
assert.equal(qualifying(result(later.next,NaN),later.next),false);
const cfg={...later.choice,day:dayKey(now),custom:true,changed:now.getTime()+1000,anchor:3,tempo:40,hand:"right"};
assert.equal(validChoice({...cfg,hand:"left"},layout),false);
assert.equal(validChoice({...cfg,anchor:2},layout),false);
assert.equal(validChoice({...cfg,tempo:125},layout),false);
assert.equal(plan(rows,cfg).completed,0);
assert.equal(plan(rows,cfg).next.first,3);
assert.equal(plan(rows,{...cfg,anchor:9}).completed,1);
assert.equal(plan(rows,{...cfg,changed:now.getTime()-1}).completed,1);
const graded=[...rows,result(later.next),result(later.tasks[2])];
assert.equal(plan(graded).completed,3);
assert.equal(plan(graded).next,undefined);
assert.equal(plan([...graded,result(later.tasks[2],100,0)]).completed,3);
assert.equal(plan(graded,{...cfg,anchor:1,hand:"left",tempo:100,leadIn:false}).completed,3);
const longDay=[...graded,...Array.from({length:28},(_,i)=>({...attempt,at:new Date(now.getTime()+1000+i).toISOString()}))];
const exported=shelfSessions(doc,[...longDay,{...warm,documentId:"other"}],now);
assert.equal(exported.length,24);
assert.equal(exported.at(-1),longDay.at(-1));
assert.equal(plan(exported).completed,3);
assert.deepEqual(shelfSessions(doc,longDay,new Date(2026,11,13)),longDay.slice(-24));
const single={...doc,allNotes:()=>[notes[1]],barCount:()=>2};
const simple=layoutFor(single);
const tasks=tasksFor({...cfg,score:simple.score,anchor:1},simple);
assert.deepEqual(tasks.map(t=>t.tempo),[40,40,40]);
assert.equal(progressFor(tasks,[result(tasks[2])]).completed,1);
assert.equal(progressFor(tasks,[result(tasks[2]),result(tasks[2])]).completed,1);
assert.equal(progressFor(tasks,[result(tasks[1]),result(tasks[2])]).completed,2);
assert.equal(plan([{...warm,insight:{...warm.insight,lesson:{score:layout.score,anchor:-1,step:-1}}}]).completed,0);
const timer=createAttemptWindow();
timer.begin(notes,{startBeat:4,endBeat:20},4);
timer.tempo(map,4,100);
timer.tempo(map,6,50);
timer.tempo(map,9,100);
assert.equal(timer.minimumTempo,50);
timer.begin(notes,{startBeat:4,endBeat:20},4);
timer.tempo(map,4,70);
timer.tempo(map,4,90);
assert.equal(timer.minimumTempo,90);
notes[0].pitch=51;doc.version++;
assert.notEqual(layoutFor(doc).score,layout.score);
assert.equal(plan(graded).completed,0);
console.log("Guided practice tests passed.");
