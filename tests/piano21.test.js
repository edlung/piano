import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {recentGoal,recordControl,targetFor} from "../apps/web/src/studio/performance-goal.js";
import {mergeBooks} from "../apps/web/src/studio/book-merge.js";
import {mergeClock,spent} from "../apps/web/src/studio/practice-clock.js";
import {entryTask,nextDrill,pendingEntry} from "../apps/web/src/studio/entry-focus.js";
import {scheduleFor} from "../apps/web/src/studio/concert-calendar.js";
import {simplifyBars} from "../apps/web/src/studio/light-phrase.js";
import {stageResult,stageScore} from "../apps/web/src/studio/stage-play.js";
import {clientVersion} from "../apps/web/src/studio/version.js";
import {createTimeMap} from "../apps/web/src/musical-time.js";
import {createEvaluationSession,judgeNoteOn} from "../apps/web/src/live-evaluator.js";
import {checkForms} from "../tools/astra_songs/form18.mjs";
import {pieces21} from "../tools/astra_songs/studies21.mjs";
import {withPlan,restoredBook} from "../apps/web/src/piano-migration.js";
import {estimateMessage} from "../apps/web/src/audio-import.js";

assert.equal(clientVersion,JSON.parse(readFileSync("package.json","utf-8")).version);
assert.match(estimateMessage({ready:true,duration:25,requiredMiB:60,snapshotMiB:1024}),/1024 МиБ/);
const goal={chosen:true,date:"2027-01-01",reading:true,entries:[2]};
const control={source:"s",full:"fullA",level:1,mode:"local",tempo:80,config:{tempo:80},span:9};
const edition=targetFor(goal,control,4).id;
const take={goal:edition,target:80,reading:true,complete:true,qualified:true};
const result={hits:8,expected:8,accuracy:100,insight:{mode:"practice",hand:"both",rhythm:96},extras:0};
const base={format:1,source:"s",mode:"local",level:1,span:9,config:{tempo:80},variants:[],
  practice20:{edition,control,goal}};
let book=base.practice20;
for(let i=1;i<=200;i++){
  const pass=i<=2;
  const bad={...take,qualified:false,missedBar:2,entry:{finger:"right"},reason:"C5"};
  const day=i===1?"2026-12-29":pass?"2026-12-30":"2026-12-31";
  book=recordControl(book,pass?take:bad,pass?result:{...result,hits:7,accuracy:88},day,i,"attempt-"+i);
  if(i>=2)assert.equal(recentGoal(book).confirmedOn,"2026-12-30");
}
assert.equal(book.results.length,80);
assert.equal(book.proofs.length,3);
assert(!recentGoal(book,"new version").confirmed);
assert.equal(recentGoal({results:book.results}).confirmed,false);
assert.equal(targetFor({...goal,date:"2028-01-01"},control,4).id,edition);
assert.notEqual(targetFor(goal,{...control,tempo:85},4).id,edition);
const day="2026-12-31";
const {issue}=entryTask({...base,practice20:book},4,day);
assert.equal(pendingEntry({...book,results:book.results.map(t=>({...t,reading:false})),proofs:[]},day).reason,"Такт 3 · вступление наизусть");
assert.equal(issue.bar,2);assert.equal(issue.hand,"right");
const state=nextDrill(null,issue,true,day,300);
const context=nextDrill(state,{...issue,wins:1},true,day,400);
const program={refs:[{docId:"sample",edition}],history:[],at:500};
const a={...base,practice20:{...book,drill:state,program}};
const b={...base,practice20:{...book,drill:context}};
for(const [x,y] of [[a,b],[b,a]]){
  const merged=mergeBooks(base,x,y).practice20;
  assert.deepEqual(merged.program,program);assert.equal(merged.results.length,80);
  assert(recentGoal(merged).confirmed);
  assert(pendingEntry(merged,day).context);
  const tomorrow=nextDrill(context,pendingEntry(merged,day),true,day,410);
  assert("due" in tomorrow);
  assert.equal(tomorrow.due,"2027-01-01");
  assert.equal(pendingEntry({...merged,drill:tomorrow},day),null);
  const next=pendingEntry({...merged,drill:tomorrow},tomorrow.due);
  assert(next.due);
  const firstTry=nextDrill(tomorrow,next,false,tomorrow.due,420);
  assert.equal(firstTry.first.pass,false);
  assert.equal(nextDrill(firstTry,{...issue,context:true},true,tomorrow.due,440).first.pass,false);
}
const old=withPlan({},a);
delete old.piano17.practice20.proofs;
delete old.piano17.practice20.program;
const restored=restoredBook(old);
assert(recentGoal(restored.practice20).confirmed);
assert.deepEqual(restored.practice20.program,program);
for(const [days,date] of [[14,"2026-12-18"],[3,"2026-12-29"],[1,day],[0,"2027-01-01"],[-1,"2027-01-02"]]){
  const plan=scheduleFor(book,date,420,600);
  assert.equal(plan.days,days);
  if(days===1||days===0)assert.equal(plan.kind,"stage");
  if(Number(days)<0)assert.equal(plan.kind,"later");
}
assert.equal(scheduleFor(book,day,420,300).kind,"short");
assert.equal(scheduleFor(book,day,240,300,true).kind,"entry");
assert.equal(scheduleFor({...book,goal:{}},day,240,300,true),null);

const spans=Array.from({length:1025},(_,i)=>({id:"s"+i,from:i*2000,to:i*2000+1000,source:"duet"}));
const clock={id:"c",minutes:20,at:123,spans};
assert.equal(spent(mergeClock(clock,{...clock,spans:spans.slice(5)})),1025);
const map=createTimeMap({tempoEvents:[{beat:0,bpm:120},{beat:4,bpm:72}]});
const bars=Array.from({length:4},(_,i)=>({i,a:i*4,b:i*4+4}));
const notes=bars.flatMap(({a,i})=>[
  {id:"m"+i,pitch:72,hand:"right",startBeat:a,durationBeats:.8,velocity:90,role:"melody"},
  {id:"b"+i,pitch:48,hand:"left",startBeat:a,durationBeats:.8,velocity:70,role:"bass"},
  {id:"c"+i,pitch:52,hand:"left",startBeat:a+1,durationBeats:i===2?3.2:.5,velocity:46,generated:true,role:"arranged_chord"},
]);
const version={notes,level:2,span:9,revision:1};
const selection={first:0,last:2,hand:"left"};
const modified=simplifyBars({bars,map},version,selection,[{edit:{selection,changes:[{bar:1}]}}]);
assert.deepEqual(modified.edit.changes.map(e=>e.bar),[2]);
assert.deepEqual(modified.notes.map(n=>n.id).sort(),notes.filter(n=>n.id!=="c1").map(n=>n.id).sort());
assert.equal(version.notes.length,12);
assert.throws(()=>simplifyBars({bars,map},version,{...selection,last:8}));
const doc={timeMap:map,barCount:()=>4,beatAtBarIndex:i=>4*i,endBeat:()=>16};
const piece=stageScore(doc,notes,80,true,[2]);
const s=createEvaluationSession();
for(const n of piece.notes)judgeNoteOn(s,piece.notes,{pitch:n.pitch,beat:n.startBeat});
assert.equal(stageResult(piece,s,true).accuracy,100);
assert(!stageResult(piece,s,false).complete);
const stats=checkForms(pieces21);
assert.equal(stats.length,12);
assert(stats.every(x=>x.hits===x.expected&&!x.extra));
