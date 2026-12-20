import assert from "node:assert/strict";
import {judgeControl,targetFor,recentGoal,recordControl} from "../apps/web/src/studio/performance-goal.js";
import {evaluateTake} from "../apps/web/src/studio/performance.js";
import {mergeClock,left,spent,durationText} from "../apps/web/src/studio/practice-clock.js";
import {mergeBooks} from "../apps/web/src/studio/book-merge.js";
import {pack,unpack} from "../apps/web/src/studio/take-transfer.js";
import {withPlan,restoredBook} from "../apps/web/src/piano-migration.js";
import {reach} from "../apps/web/src/studio/arrangement-trial.js";
import {checkForms} from "../tools/astra_songs/form18.mjs";
import {pieces19} from "../tools/astra_songs/studies19.mjs";
import {pieces20} from "../tools/astra_songs/studies20.mjs";
import {followScore} from "../apps/web/src/studio/follower.js";

const task={full:"A",mode:"local",level:0,span:9,tempo:80};
const goal=targetFor({entries:[2,2,9,-1]},task,8);
assert.deepEqual(goal.entries,[2]);
const free=targetFor(null,task,8);
const info={mode:"practice",hand:"both",rhythm:90,recital:{target:80,stable:true,paused:false}};
const result={insight:info,hits:15,expected:16,accuracy:94,extras:0};
const review={mode:"practice",hand:"both",reference:[
  {id:"one",pitch:48,beat:7.8,bar:1,hand:"left",length:2},
  {id:"two",pitch:60,beat:8,bar:2,hand:"left"},
  {id:"three",pitch:72,beat:8,bar:2,hand:"right"}],
  notes:[{expectedId:"two",delta:.025}],pedal:[{beat:7,value:127}]};
for(const split of [1,2,3]){
  const take=evaluateTake(result,info,80,true);
  const missed=judgeControl(take,review,goal);
  assert(missed.complete&&!missed.qualified);
  assert.equal(missed.missedBar,2);assert.match(missed.reason,/C5/);
  assert(judgeControl(take,review,targetFor(null,{...task,split},8)).qualified);
  assert.equal(free.id,targetFor(null,{...task,split},8).id);
}
review.notes.push({expectedId:"three",delta:.195});
assert.match(judgeControl(evaluateTake(result,info,80,true),review,goal).reason,/поздний/);
review.notes[1].delta=.04;
const good=judgeControl(evaluateTake(result,info,80,true),review,goal);
assert(good.qualified);
for(const change of [{hand:"right"},{duet:{}},{support:true},{memory:true},{rhythm:null},
  {recital:{...info.recital,paused:true}},{recital:{...info.recital,stable:false}}]){
  assert.equal(judgeControl(evaluateTake(result,{...info,...change},80,true),review,goal).qualified,false);
}
let plan;
for(const [i,day] of ["01","01","02"].entries()){
  plan=recordControl(plan,good,result,"2026-11-"+day,10+i,"id"+i);
  assert.equal(recentGoal(plan).confirmed,i===2);
  assert.equal(recentGoal(plan,targetFor({reading:true,entries:[2]},task,8).id).wins.length,0);
}
assert(!JSON.stringify(plan).includes("expectedId"));
const row={id:"one",at:1000,tempo:80,hand:"both",goal:goal.id,pedal:review.pedal,
  owner:"hidden",document:"private",notes:review.notes.map(n=>({...n,pitch:60,bar:2,velocity:90,time:1,length:.5})),
  reference:review.reference.map(n=>({...n,velocity:85,time:1,length:.8}))};
const copy=pack(row);
assert(!JSON.stringify(copy).includes("hidden"));assert(!JSON.stringify(copy).includes("private"));
assert.equal(unpack(copy).notes[1].expectedId,2);
assert.equal(unpack({...copy,notes:[[400,200,0,1,1,1,0]]}),null);
assert.equal(unpack({...copy,pedal:[[0,NaN]]}),null);
const clock={id:"x",at:100,minutes:5,spans:[{id:"a",from:1000,to:61000}]};
const peer={...clock,at:110,spans:[{id:"b",from:41000,to:73000}]};
const merged=mergeClock(peer,clock);
assert.equal(durationText(left(merged)),"3:48");
assert.equal(spent(mergeClock(merged,peer)),72);
assert.deepEqual(merged,mergeClock(clock,peer));
assert(mergeClock({...clock,closed:true},merged).closed);
const base={format:1,source:"a",mode:"local",level:0,span:8,config:{tempo:80},variants:[],practice20:{edition:goal.id}};
const one={...base,practice20:{...plan,clock}};
const two={...base,practice20:{...base.practice20,clock:peer,shared:[copy]}};
for(const [a,b] of [[one,two],[two,one]]){
  const book=mergeBooks(base,a,b);assert(book);
  assert.equal(spent(book.practice20.clock),72);
  assert.equal(book.practice20.results.length,3);assert.equal(book.practice20.shared.length,1);
  assert.deepEqual(restoredBook({...withPlan({},book),piano17:{...base,practice20:undefined}}).practice20,book.practice20);
}
const route={key:"K",full:"edition",section:"phrase",entry:"entry",stage:"whole",runs:1,at:50};
const remote={...two,journeys:[route]};
const local={...one,journeys:[{...route,at:60,qualified:true}]};
const both=mergeBooks(base,local,remote);
assert(both&&both.journeys[0].qualified);assert.equal(both.journeys[0].runs,1);
assert.deepEqual(both.journeys,mergeBooks(base,remote,local).journeys);
assert.equal(mergeBooks(base,{...base,practice20:{goal:{reading:false}}},{...base,practice20:{goal:{reading:true}}}),false);
assert.equal(recentGoal({results:[{qualified:true}]}).wins.length,0);
assert.deepEqual(reach([{pitch:48,startBeat:0},{pitch:55,startBeat:0},{pitch:67,startBeat:1}]),{widest:7,max:2,jumps:1});
for(const {pieces,min} of [{pieces:pieces19,min:6},{pieces:pieces20,min:7}]){
  const stats=checkForms(pieces);
  assert(stats.every(p=>!p.extra));assert(stats.reduce((n,p)=>n+p.hits,0)>=min);
}
const tracker=followScore([{at:0,keys:[41,60]},{at:5,keys:[62]},{at:6,keys:[63]}]);
assert.equal(tracker.attack([41],.1).index,0);
assert.equal(tracker.attack([60],.14),null);
assert.equal(tracker.attack([62],5.1).index,1);
assert.equal(tracker.attack([63],6.1).done,true);
