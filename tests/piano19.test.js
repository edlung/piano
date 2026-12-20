import assert from "node:assert/strict";
import {entryCheck} from "../apps/web/src/studio/entry-check.js";
import {assessStep} from "../apps/web/src/studio/journey-plan.js";
import {timingAtLines} from "../apps/web/src/studio/passages.js";
import {civilDay,addDays,statusFor,updateReview,memoryChange} from "../apps/web/src/studio/review-calendar.js";
import {sectionStamp,nextPair,routeOf,routeContext} from "../apps/web/src/studio/section-route.js";
import {createTimeMap} from "../apps/web/src/musical-time.js";
import {mergeBooks} from "../apps/web/src/studio/book-merge.js";
import {mapScore,composer} from "../apps/web/src/studio/piano-score.js";
import {propose,applyEdits} from "../apps/web/src/studio/piano-edits.js";
import {schedulePin,assignments} from "../apps/web/src/studio/study-agenda.js";
import {plannedEdition} from "../apps/web/src/studio/today-studio.js";

const map=createTimeMap({tempoEvents:[{beat:0,bpm:120},{beat:8,bpm:60}],
  meterEvents:[{beat:0,numerator:4,denominator:4},{beat:8,numerator:3,denominator:4}]});
const reference=[
  {bar:0,beat:3.75,id:0,pitch:48,hand:"left",length:4},
  {bar:2,beat:8.25,id:1,pitch:48,hand:"left"},{bar:2,beat:8.26,id:2,pitch:72,hand:"right"},
  {bar:2,beat:8.28,id:3,pitch:68,hand:"right"},{bar:2,beat:8.5,id:4,pitch:70,hand:"right"},
];
const take={hand:"both",mode:"practice",reference,notes:reference.map(n=>({expectedId:n.id,delta:.012}))};
for(const [i,text] of [[1,"бас"],[2,"мелодия"],[3,"неполный"]]){
  const grade=entryCheck({...take,notes:take.notes.filter(n=>n.expectedId!==i)},1);
  assert.equal(grade.ok,false);assert.ok(grade.text.includes(String(text)));
}
assert.ok(entryCheck(take,1).ok);
assert.ok(entryCheck({...take,notes:take.notes.slice(0,4)},1).ok);
assert.ok(entryCheck({...take,notes:take.notes.map((n,i)=>({...n,delta:(i-2)*.055}))},2).ok);
assert.match(entryCheck({...take,notes:take.notes.map(n=>({expectedId:n.expectedId}))},2).text,/не оценён/);
for(const delta of [-.101,.102]){
  const grade=entryCheck({...take,notes:take.notes.map(n=>({...n,delta}))},1);
  assert.ok(!grade.ok);assert.ok(grade.text.includes(delta<0?"ранний":"поздний"));
}
for(const override of [{partial:true},{hand:"left"},{mode:"demo"},{mode:"wait"}])
  assert.ok(!entryCheck({...take,...override},1).ok);
const task={first:0,last:3,split:2,tempo:100,stage:"bridge"};
const perfect={hits:8,expected:8,accuracy:100,extras:0,insight:{mode:"practice",hand:"both"}};
const incomplete={...perfect,hits:7,accuracy:88};
assert.ok(!assessStep(task,incomplete,100).passed);
assert.ok(!assessStep(task,incomplete,100,false,false,{ok:false}).passed);
assert.ok(assessStep(task,perfect,100,false,false,entryCheck(take,2)).passed);
for(const extra of [{duet:{}},{support:"help"},{memory:{}}])
  assert.ok(!assessStep(task,{...perfect,insight:{...perfect.insight,...extra}},100).passed);
const boundary=[{id:"a",pitch:60,startBeat:7.5,durationBeats:.5},{id:"b",pitch:72,startBeat:8,durationBeats:1}];
const timing=timingAtLines(boundary,new Map([["a",.1],["b",.1]]),b=>map.barAtBeat(b).bar,b=>map.beatToSeconds(b),"practice");
assert.equal(timing[0].ms,50);

const day="2026-03-28";
assert.equal(civilDay(new Date("2026-03-28T23:30:00Z"),"Europe/Oslo"),"2026-03-29");
assert.equal(civilDay(new Date("2026-03-29T22:00:00Z"),"Europe/Oslo"),"2026-03-30");
assert.equal(addDays("2026-10-25",1),"2026-10-26");
const passed={done:true,step:"done",passed:true,tempo:90,atMemory:true};
const attempt={id:"a",hand:"both",tempo:90,accuracy:100,day,independent:true,passed:true};
const due={tempo:90,step:"done",due:"2026-03-27"};
assert.equal(statusFor(due,day),"Сегодня");
const tomorrow=updateReview(due,passed,attempt,day);
assert.equal(statusFor(tomorrow,day),"Выполнено");
assert.equal(tomorrow.due,"2026-03-29");
assert.equal(updateReview({...due,cadence:"weekly"},passed,attempt,day).due,"2026-03-31");
assert.equal(updateReview({...due,cadence:"often",interval:2},passed,attempt,day).due,"2026-04-01");
assert.equal(updateReview({...due,cadence:"constructor"},passed,attempt,day).due,tomorrow.due);
assert.deepEqual(updateReview(tomorrow,passed,attempt,tomorrow.due),tomorrow);
assert.deepEqual(updateReview(tomorrow,passed,{...attempt,id:"b"},day),tomorrow);
const later=updateReview(tomorrow,passed,{...attempt,id:"b",day:tomorrow.due},tomorrow.due);
assert.equal(later.due,"2026-04-01");
assert.equal(updateReview(later,passed,{...attempt,id:"c",day:later.due},later.due).due,"2026-04-08");
assert.equal(updateReview({...due,manual:true,due:"2026-05-12"},passed,attempt,day).due,"2026-05-12");
for(const override of [{independent:false},{tempo:80}])
  assert.ok(!updateReview(due,passed,{...attempt,...override},day).finished);
const next={...attempt,day:tomorrow.due};
assert.match(memoryChange([attempt],next),/Подтверждено/);
for(const override of [{independent:false},{day},{tempo:75},{hand:"right"}])
  assert.doesNotMatch(memoryChange([attempt],{...next,...override}),/Подтверждено/);

const bars=Array.from({length:8},(_,i)=>({a:map.beatAtBar(i),b:map.beatAtBar(i+1),i}));
const notes=bars.flatMap(({a,i})=>[48,72].map(pitch=>({id:i+"-"+pitch,pitch,hand:pitch===48?"left":"right",
  startBeat:a,durationBeats:1,velocity:90})));
const tags=[{first:0,last:0},{first:1,last:1},{first:2,last:4},{first:5,last:7}];
const route=routeOf(tags,[{first:0,last:7}],8);
const joined={first:0,split:1,last:1};
assert.deepEqual(nextPair(joined,route),{first:0,split:2,last:4});
assert.equal(nextPair({...joined,last:7},route),null);
const session={mode:"local",level:1,span:9,source:"demo",config:{tempo:100},tags};
const setup=(values,saved=[],tempo=100)=>routeContext({...session,config:{tempo}},{notes:values},bars,map,
  "full",saved,[]);
const first=setup(notes).make(joined);
const marked=[{...first,bridge:true,joined:true}];
const quiet=notes.map(n=>({...n,velocity:60}));
const changed=notes.map(n=>({...n,pitch:n.startBeat>12?n.pitch+1:n.pitch}));
assert.ok(setup(quiet,marked).rows[0].dynamicsChanged);
assert.ok(setup(changed,marked).make(joined).joined);
assert.ok(!setup(changed,marked,90).make(joined).joined);
assert.equal(setup(changed,marked,90).rows[0].tempo,100);
assert.notEqual(sectionStamp(notes,bars,map,1,1),
  sectionStamp([{...notes[0],durationBeats:6},...notes.slice(1)],bars,map,1,1));
assert.notEqual(sectionStamp(notes,bars,map,2,4),
  sectionStamp(notes,bars,createTimeMap({tempoEvents:[{beat:0,bpm:120}]}),2,4));
const doc={song:{},timeMap:map,barCount:()=>8,beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar,
  allNotes:()=>notes,endBeat:()=>bars[7].b};
const base={...session,format:1,assignments:[],variants:[{id:"1-9",edits:[],dismissed:[]}]};
const pin={...session,first:0,last:1,title:"A",notes:[[60,0,1,80,1]],step:"done",tempo:100,key:"a"};
const schedule=schedulePin(schedulePin(base,pin,day),pin,day);
assert.equal(assignments(schedule,8).length,1);
const differentId=schedulePin(base,pin,day);
assert.equal(mergeBooks(base,differentId,schedule).assignments.length,1);
const finished=(id)=>({...schedule,assignments:[{...schedule.assignments[0],finished:day,result:id,history:[{id,day}]}]});
const revised={...schedule,assignments:[{...schedule.assignments[0],cadence:"spaced"}]};
const combined=mergeBooks(schedule,finished("a"),revised);
assert.equal(combined.assignments[0].cadence,"spaced");
assert.equal(combined.assignments[0].result,"a");
const concurrent=mergeBooks(schedule,finished("a"),finished("b"));
assert.equal(concurrent.assignments.length,1);
assert.equal(concurrent.assignments[0].history.length,2);
const planned=plannedEdition({...doc,provenance:{piano17:schedule}},day,5,true);
assert.match(planned.text,/наизусть/);assert.ok(planned.projected>5);
assert.ok(plannedEdition({...doc,provenance:{piano17:schedule}},day,.01,true).short);
const score=mapScore(doc),work=composer(score,1,9);
while(!work.advance()){}
const v={...work.result(),revision:1};
function branch(i,count){
  const selection={first:i,last:i,hand:"left"};
  let now=v;
  const edits=[];
  for(let j=0;j<count;j++){
    const changes=propose(score,now,selection,"Тише");
    edits.push({selection,changes});now=applyEdits(score,now,selection,changes);
  }
  return {...base,first:i,last:i,variants:[{id:"1-9",edits,dismissed:[]}]};
}
const a=branch(0,1),b=branch(7,2);
const ab=mergeBooks(base,a,b),ba=mergeBooks(base,b,a);
assert.ok(ab);assert.deepEqual(ab,ba);
let version=v;
for(const e of ab.variants[0].edits)version=applyEdits(score,version,e.selection,e.changes);
assert.equal(version.revision,4);
const conflict=branch(0,1);conflict.variants[0].edits[0].changes[0].add[0].velocity=25;
assert.equal(mergeBooks(base,a,conflict),false);
