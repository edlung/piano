import assert from "node:assert/strict";
import {dailySummary,loadHistory} from "../apps/web/src/practice-history.js";
import {activityWeek} from "../apps/web/src/motion/desk.js";
import {eventFor,eventId} from "../apps/web/src/studio/diary.js";
import {monthData} from "../apps/web/src/studio/monthly.js";
import {advanceDay,baseline,duration,fit,phraseEnd,piece,planFor,remaining} from "../apps/web/src/studio/daily-plan.js";
import {comparison,recurrent,evidence} from "../apps/web/src/studio/repetition.js";

const profile={style:"classic",level:"new",goal:"piece",minutes:15,marks:{}};
const doc={
  arrangement:{},song:{title:"Etude"},barCount:()=>150,endBeat:()=>600,
  beatAtBarIndex:i=>i*4,barIndexAtBeat:b=>Math.floor(b/4),
  onsetsIn:(start,end)=>Array.from({length:end-start},(_,i)=>({startBeat:start+i,durationBeats:1,hand:"left"})),
  timeMap:{barLengthAtBeat:()=>4,secondsPerBeatAt:b=>b<4?.5:1,beatToSeconds:b=>b<4?b*.5:b-2},
};
const choice={anchor:0,tempo:100,hand:"both",score:"150-abc"};
const first=baseline(profile,5);
const week={id:crypto.randomUUID(),tasks:[{first:1,last:2,mode:"practice",tempo:95,hand:"both"}],
  marks:Array.from({length:7},()=>({best:null}))};
const plan={choice,layout:{playable:[0,1]},chosenBy:"default"};
const app={doc,guide:{current:()=>plan,lastChoice:()=>first.changed+1},state:{},checkpoints:{week:()=>week},library:{linked:()=>null}};
assert.equal(phraseEnd(doc,0),3);
assert.equal(phraseEnd({...doc,onsetsIn:()=>[0,1,5].map(startBeat=>({startBeat,durationBeats:1}))},0),0);
assert.equal(duration(doc,{first:0,last:1,lead:true,tempo:50}),16);
const long={...first,block:"control",last:120,mode:"practice",lead:true};
const repeat=fit(doc,long);
assert.equal(repeat.block,"review");
assert.equal(repeat.deferred,true);
assert.equal(repeat.week,null);
assert.ok(duration(doc,repeat)<=remaining(first));
assert.equal(fit(doc,{...first,elapsed:299}),null);
assert.equal(advanceDay(first,false,profile).steps,0);
assert.equal(advanceDay(repeat,true,profile).closed,true);
assert.equal(advanceDay(first,true,profile).block,"control");
assert.equal(planFor(app,profile,5,null).task.week,week.id);
assert.equal(planFor(app,profile,5,long).task,long);
plan.chosenBy="manual";
assert.equal(planFor(app,profile,5,long).task.block,"phrase");
for(const [aim,block] of [["ear","ear"],["time","warm"],["piece","phrase"]]){
  const task=piece({...first,aim},app,choice);
  assert.equal(task.block,block);
  assert.equal(task.lead,aim==="time");
  if(task.lead)assert.equal(task.hand,"left");
}
assert.equal(week.marks.filter(m=>m.best).length,0);
const empty={doc:{},state:{}};
assert.equal(planFor(empty,profile,5,null).task.index,1);

const controlled={...first,first:0,last:3,block:"control",elapsed:17,mode:"practice",lead:true};
for(const minutes of [5,10,15,20,30]) {
  const more=advanceDay({...controlled,minutes},true,profile,doc);
  assert.deepEqual([more.first,more.last,more.steps,more.elapsed,more.closed,more.minutes],[4,7,1,17,false,minutes]);
  assert.equal(advanceDay({...controlled,minutes,elapsed:minutes*60},true,profile,doc).closed,true);
  const retry=advanceDay(more,false,profile,doc);
  assert.deepEqual(retry,more);
}
const exhausted=advanceDay({...controlled,first:149,last:149},true,profile,doc);
assert.equal(exhausted.block,"review");
assert.equal(advanceDay(exhausted,true,profile,doc).closed,true);
assert.equal(advanceDay({...controlled,week:week.id},true,profile,doc).closed,true);
const at=Date.parse("2025-03-30T22:05:00Z");
const row={title:"File.mid",documentId:"/private/etude",tempo:100,dayGoal:10,seconds:500,
  at:new Date(at).toISOString(),accuracy:95,insight:{score:"12-abc",mode:"practice",rhythm:80}};
const event=eventFor(row);
assert.doesNotMatch(JSON.stringify(event),/File|private|etude|title|documentId/);
assert.equal(event.id,eventId(event.id));
assert.equal(eventFor({...row,partial:true}).accuracy,null);
assert.equal(eventFor({...row,partial:true,insight:null,scoreVersion:"1-xy"}).score,"1-xy");
const older=["yesterday",at-600000,305,1,undefined,5];
const today=[event.id,at,500,1,95,10];
const data=monthData([[older,today],[today]],"Europe/Oslo",30,at+1);
assert.equal(data.active,2);
assert.equal(data.finished,2);
assert.equal(data.days.at(-2).missing,1);
assert.equal(data.days.at(-1).goal,10);
assert.equal(data.goals,1);
assert.equal(data.accuracy,95);
assert.equal(monthData([[older,today]],"UTC",30,at+1).active,1);
const old={seconds:20,at:row.at};
const rows=loadHistory({
  getItem:()=>JSON.stringify([old,row,{at:"invalid"}]),
  length:1,clear(){},key:()=>null,setItem(){},removeItem(){},
});
assert.equal(rows.length,2);
assert.equal(dailySummary(rows,{now:new Date(at)}).at(-1).averageAccuracy,95);
const stats=activityWeek(rows,new Date(at),"Europe/Oslo");
assert.equal(stats.days.at(-1).key,"2025-03-31");
assert.equal(stats.accuracy,95);

const notes=[{id:1,hand:"right",pitch:62,startBeat:1}];
const votes=mode=>evidence(notes,new Map([[1,.24]]),mode,()=>0,b=>b*.5);
assert.deepEqual(votes("wait"),[]);
const insight={...row.insight,first:0,last:1,hand:"both",observations:votes("practice")};
const late={...row,insight};
const clear={...row,insight:{...insight,observations:[]}};
assert.equal(recurrent([late,clear,late]).kind,"late");
assert.equal(recurrent([late,clear,clear,late]),null);
assert.equal(recurrent([late,{...late,tempo:90}]),null);
assert.equal(recurrent([late,{...late,insight:{...insight,support:"late"}}]),null);
assert.equal(recurrent([late,{...late,insight:{...insight,score:"12-xyz"}}]),null);
assert.match(comparison([late],{...clear,accuracy:100}),/Точность \+5/);
assert.match(comparison([late],{...clear,tempo:105}),/Первый замер.*100 → 105/);
assert.doesNotMatch(comparison([late],{...clear,insight:{...insight,hand:"right"}}),/Точность|Ритм/);
