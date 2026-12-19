import assert from "node:assert/strict";
import {baseline,advanceDay,fit,seal,startAgain,planFor,duration} from "../apps/web/src/studio/daily-plan.js";
import {programme} from "../apps/web/src/studio/repertoire.js";
import {enqueue,moveTo,afterSlot,prepareSlot} from "../apps/web/src/studio/itinerary.js";
import {evaluateTake,combineStage,confirmed} from "../apps/web/src/studio/performance.js";
import {combineJournal} from "../apps/web/src/studio/journal.js";
import {boundaries} from "../apps/web/src/studio/passages.js";
import {diskText} from "../apps/web/src/studio/device.js";

const profile={goal:"piece",style:"classic",level:"new",minutes:5,marks:{}};
function piece(count=8,rests=[]) {
  return {arrangement:{},barCount:()=>count,beatAtBarIndex:i=>i*4,barIndexAtBeat:b=>Math.floor(b/4),
    endBeat:()=>count*4,song:{title:"A"},documentId:"study",
    onsetsIn:(a,b)=>Array.from({length:Math.min(b,count*4)-a},(_,i)=>({startBeat:a+i,hand:"right",durationBeats:1}))
      .filter(n=>!rests.includes(Math.floor(n.startBeat/4))),
    timeMap:{beatToSeconds:b=>b*.5,barLengthAtBeat:()=>4,secondsPerBeatAt:()=>.5}};
}
const doc=piece();
const plan={choice:{anchor:0,score:"8-a",tempo:90,hand:"both"},layout:{playable:[0,1,2,3,4,5,6,7],parts:new Map([[0,2]])},due:true};
const app={doc,state:{},guide:{current:()=>plan,lastChoice:()=>0},library:{linked:()=>null},checkpoints:{week:()=>null}};
const base={...baseline(profile,5),route:{ref:"legacy-0123456789abcdef"},block:"control",mode:"practice",
  first:0,last:3,score:"8-a",lead:true,elapsed:20};
const step=(row,music=doc)=>advanceDay(row,true,profile,music);
const next=step(base);
assert.equal(next.tempo,85);
const closed=seal(next,"manual");
const tomorrow=planFor(app,profile,10,closed).task;
assert.deepEqual([tomorrow.first,tomorrow.last,tomorrow.tempo,tomorrow.target,tomorrow.elapsed,tomorrow.steps],[4,7,85,100,0,0]);
assert.notEqual(tomorrow.id,closed.id);
assert.equal(planFor(app,profile,10,next).task.elapsed,20);
assert.equal(planFor(app,profile,10,closed,true).task.first,0);
assert.equal(startAgain(base,5).elapsed,0);
assert.equal(step({...base,elapsed:300}).route.promise.first,4);
const joined=step(step(tomorrow));
assert.deepEqual([joined.block,joined.first,joined.last,joined.route.join],["control",0,7,true]);
assert.equal(step(joined).block,"recital");
assert.equal(step(step(joined)).closed,true);
assert.equal(step({...base,last:0},piece(1)).block,"recital");
const gap=step(base,piece(12,[4]));
assert.equal(gap.first,5);
assert.equal(step(step(gap,piece(12,[4])),piece(12,[4])).route.join,false);
assert.deepEqual(boundaries([{startBeat:2,durationBeats:.25},{startBeat:3,durationBeats:1}],b=>b<3?0:1),[]);
assert.equal(boundaries([{startBeat:2,durationBeats:1},{startBeat:3,durationBeats:1}],b=>b<3?0:1).length,1);
let row={...base,minutes:30};
for(let n=0;n<40 && row.block!=="recital";n++)row=step(row,piece(32));
assert.deepEqual([row.block,row.first,row.last],["recital",0,31]);

const info={recital:{target:100,stable:true},hand:"both",mode:"practice",rhythm:75};
const result={accuracy:90,extras:0,hits:36,expected:40};
const grade=(stats={},options={},tempo=100,whole=true)=>evaluateTake({...result,...stats},{...info,...options},tempo,whole);
assert.equal(grade().qualified,true);
assert.equal(grade({hits:0}).silent,true);
assert.equal(grade({hits:0,extras:4}).complete,false);
assert.equal(grade({accuracy:89}).qualified,false);
assert.equal(grade({}, {rhythm:74}).qualified,false);
assert.equal(grade({extras:1}).qualified,false);
assert.equal(grade({accuracy:80,hits:16,expected:20}).complete,true);
assert.equal(grade({accuracy:80,hits:16,expected:20}).qualified,false);
assert.equal(grade({}, {rhythm:null}).notes,true);
assert.equal(grade({}, {rhythm:null}).qualified,false);
for(const options of [{hand:"left"},{mode:"wait"},{memory:{assisted:true}},{duet:{}},
  {support:true},{recital:{...info.recital,paused:true}},{recital:{...info.recital,stable:false}}])
  assert.equal(grade({},options).complete,false);
assert.equal(grade({}, {},85).complete,false);
assert.equal(grade({}, {},100,false).complete,false);
const at=Date.parse("2026-03-28T12:00:00Z");
const win={at,tempo:100,accuracy:99,rhythm:91,qualified:true};
const stage=combineStage({wins:[win]},{wins:[{...win,at:at+60000}]});
assert.equal(confirmed(stage.wins[0],"Europe/Oslo"),false);
const repeat=combineStage(stage,{wins:[{...win,at:at+86400000,accuracy:90}]});
assert.equal(confirmed(repeat.wins[0],"Europe/Oslo"),true);
assert.equal(repeat.wins[0].accuracy,99);
assert.equal(combineStage(repeat,{wins:[{...win,qualified:false}]}).wins[0].accuracy,99);
assert.equal(combineJournal({score:"new"},{score:"old",stage}).stage.wins.length,0);

const items=["a","b","c","d"].map((id,i)=>({documentId:id,title:id,journal:{
  goal:{active:true,tempo:100},score:"8-"+id,seconds:i===1?180:30,recitals:[{complete:false,tempo:100}]}}));
for(const minutes of [5,10,15,20,30]) {
  for(const n of [1,3,4]) {
    const tasks=programme(items.slice(0,n),minutes,at,["c"]);
    assert.equal(tasks.reduce((a,b)=>a+b.minutes,0),minutes);
    assert.equal(tasks.length,Math.min(3,n));
    assert.ok(tasks.every(t=>!t.finished && (!t.full || t.whole<=t.minutes*60)));
    if(n>1)assert.equal(tasks[0].title,"c");
  }
}
const line=items.slice(0,3).map(t=>({score:t.journal.score,tempo:100,hand:"both",first:0,last:7,seconds:90,full:true}));
const first=prepareSlot(app,enqueue(base,line));
assert.equal(first.route.until,110);
const reordered=moveTo({...first,elapsed:36},2);
assert.equal(reordered.elapsed,36);
assert.equal(reordered.route.line[1].seconds,74);
assert.equal(reordered.score,"8-c");
assert.equal(moveTo(reordered,1,true).score,"8-a");
assert.equal(afterSlot(doc,{...first,closed:true},true).score,"8-b");
const large=piece(90);
const limited={...first,last:89,elapsed:180,route:{...first.route,until:300}};
assert.ok(duration(large,limited)>120);
assert.equal(fit(large,limited).block,"review");
assert.equal(step(fit(large,limited),large).route.promise.block,"recital");
assert.match(diskText({freeMiB:6000,snapshotMiB:5999,reserveMiB:2048,snapshotReady:true,available:true}),/запас 1 МиБ/);
console.log("Continuation, full take, two-day confirmation, queue and capacity checks passed");
