import assert from "node:assert/strict";
import {mergeHistory,loadHistory,saveHistory} from "../apps/web/src/practice-history.js";
import {nextReview} from "../apps/web/src/studio/lesson-path.js";
import {unionEvents,eventsFor,dayTotals,combineJournal} from "../apps/web/src/studio/journal.js";
import {programme} from "../apps/web/src/studio/repertoire.js";
import {boundaries,timingAtLines,recurringBoundary} from "../apps/web/src/studio/passages.js";
import {reconcile} from "../apps/web/src/studio/reconcile.js";
import {reviewDates} from "../apps/web/src/studio/mastery.js";

const layout={parts:new Map([[0,3],[1,1],[2,3]]),score:"A"};
const base={bar:1,side:"left",accuracy:75,due:-1,score:"A"};
assert.equal(nextReview(layout,[{...base,score:"B"},{...base,side:"right"},{...base,bar:3}]),undefined);
assert.equal(nextReview(layout,[base,{...base,bar:2,accuracy:70}]).bar,2);
assert.equal(nextReview(layout,[base,{...base,bar:2,due:0,accuracy:30}]).bar,1);

const at=Date.parse("2026-03-29T22:15:00Z");
const first={at:new Date(at).toISOString(),title:"Etude",documentId:"a",tempo:100,accuracy:90,seconds:30};
const second={...first,documentId:"b"};
const data=new Map();
const storage=/** @type {Storage} */(/** @type {unknown} */({
  getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),
}));
assert.equal(mergeHistory(storage,[first,second,first]).length,2);
const events=eventsFor([first,second,{...first,attemptId:"c"},{...first,at:new Date(at-3600000).toISOString()}]);
const union=unionEvents([events,events,[null,[],["x",at,-2],["y",0,5]]],at);
assert.equal(union.length,4);
const week=dayTotals(union,"Europe/Oslo",at);
assert.equal(week[6].date,"2026-03-30");
assert.equal(week[6].count,3);
assert.equal(week[5].count,1);
assert.equal(dayTotals(union,"UTC",at)[6].count,4);
const lesson={mode:"practice",score:"A",hand:"left",bars:[{index:1,count:1,missed:0}]};
assert.equal(reviewDates([{...first,insight:{...lesson,passage:{short:true}}}]).length,0);
assert.equal(reviewDates([{...first,insight:lesson}]).length,1);

const notes=[{id:1,startBeat:3,durationBeats:1},{id:2,startBeat:3.01,durationBeats:.97},
  {id:3,startBeat:4,durationBeats:.8},{id:4,startBeat:6,durationBeats:1}];
const bar=b=>Math.floor(b/4),time=b=>b<=4?b*.5:2+(b-4);
const errors=new Map([[1,0],[2,0],[3,.12],[4,0]]);
const mark=timingAtLines(notes,errors,bar,time,"practice");
assert.deepEqual(mark,[{bar:0,ms:120}]);
assert.deepEqual(timingAtLines(notes,errors,bar,time,"wait"),[]);
assert.deepEqual(timingAtLines(notes,new Map(),bar,time,"practice"),[]);
assert.equal(boundaries([{...notes[0],durationBeats:.12},notes[2]],bar).length,0);
const score={...first,insight:{...lesson,transitions:mark}};
assert.equal(recurringBoundary([score]),undefined);
assert.equal(recurringBoundary([score,{...score,tempo:80}]),undefined);
assert.equal(recurringBoundary([score,score]).bar,0);
assert.equal(recurringBoundary([score,score,{...score,insight:{...lesson,transitions:[{bar:0,ms:10}]}}]),undefined);

const meta={score:"A",goal:{active:true,tempo:80,changed:20},seconds:40,events,recitals:[{id:1,at}]};
const merged=combineJournal({...meta,events:[]},{...meta,goal:{tempo:90,changed:15}});
assert.equal(merged.goal.tempo,80);
assert.equal(merged.recitals.length,1);
assert.equal(combineJournal({score:"B" },meta).recitals.length,0);
const pieces=[{title:"A",journal:{...meta,seconds:901}},{title:"B",journal:{...meta,bridge:{bar:2}}},
  {title:"C",journal:{...meta,review:[{when:at-1,bar:0}]}}];
for(const minutes of [5,10,20]) {
  const tasks=programme(pieces,minutes,at);
  assert.deepEqual(tasks.map(r=>r.title),["C","B","A"]);
  assert.equal(tasks.reduce((s,t)=>s+t.minutes,0),minutes);
  assert.equal(tasks.at(-1).full,false);
}
assert.deepEqual(programme([],10,at),[]);

function project(n) {
  const now=Date.now();
  return {documentId:"score",revision:n,song:{title:"A"},arrangement:{leftHand:[{pitch:50}],rightHand:[]},
    provenance:{lesson:{sessions:[{...first,attemptId:"id"+n}],
      journal:{score:"A",events:[["id"+n,now,20,1]]},
      study:{score:"A",cells:[[n,0,now,100,90,1]],routes:{memory:{at:n,options:null}}}}}};
}
const a=project(1),b=project(2);
const joined=reconcile(a,b);
assert.equal(joined.revision,3);
assert.equal(joined.provenance.lesson.journal.events.length,2);
assert.equal(joined.provenance.lesson.study.cells.length,2);
assert.equal(joined.provenance.lesson.study.routes.memory.at,2);
assert.equal(reconcile(a,{...b,arrangement:{leftHand:[{pitch:52}]}}),null);
assert.equal(reconcile(a,{...b,documentId:"other"}),null);
assert.equal(reconcile(a,a),null);

// Quota exhaustion is scoped to a single account, as are ordinary writes.
const auth=new Map();
Reflect.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>auth.get(k)}});
auth.set("piano_auth_token","test session");
auth.set("piano_auth_user",JSON.stringify({user_id:"a"}));
assert.equal(loadHistory(storage).length,0);
saveHistory(storage,[first]);
auth.set("piano_auth_user",JSON.stringify({user_id:"b"}));
assert.equal(loadHistory(storage).length,0);
auth.clear();
assert.equal(loadHistory(storage).length,2);
Reflect.deleteProperty(globalThis,"localStorage");
