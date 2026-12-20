// A different order of delivery, a second copy of an event, and a later
// successful run must not change the first comparable answer.
import assert from "node:assert/strict";
import {followUp} from "../../apps/web/src/studio/recital-week.js";
import {civilDay} from "../../apps/web/src/studio/review-calendar.js";

const hour=3600000,now=Date.parse("2026-11-03T06:00:00Z");
const A={history:[],steps:[]},B={history:[],steps:[]};
for(let i=0;i<10;i++){
  const start=now-(i<8?9:4)*24*hour;
  const ref={docId:crypto.randomUUID(),edition:"1",reading:false,title:"Luna",tempo:100};
  const row={ref,title:ref.title,status:"full",issues:[{bar:1}]};
  const id=crypto.randomUUID();
  A.history.push({id,at:start-5000,rows:[row]});
  let parent=null;
  for(const [n,phase] of ["short1","short2","context"].entries()){
    const attempt=crypto.randomUUID();
    A.steps.push({id,slot:0,bar:1,attempt,result:"win",at:start+n-2,day:civilDay(new Date(start),"UTC"),
      proof:{phase,parent,due:null,hand:"both",tempo:n===2?100:80,target:100,first:0,last:2,reading:false,assisted:false}});
    parent=attempt;
  }
  B.history.push(A.history.at(-1));
  if(i===4)B.steps.push({...A.steps.at(-1),attempt:crypto.randomUUID(),result:"hint",at:start+hour,
    proof:{...A.steps.at(-1).proof,phase:"recall",parent,due:civilDay(new Date(start+24*hour),"UTC")}});
  if(i>5)continue;
  // Case 0 crosses a daylight saving transition. Exactly 168 hours still counts.
  const at=start+(i===0?168:48)*hour;
  B.history.push({id:crypto.randomUUID(),at,rows:[i===5?row:{...row,issues:[]}]});
  B.history.push({id:crypto.randomUUID(),at:at+hour,rows:[{...row,issues:[]}]});
}
for(const [local,remote] of [[A,B],[B,A]]){
  const sync={...local,others:[remote],catalogue:[{history:[...remote.history].reverse(),steps:[...remote.steps].reverse()}]};
  const r=followUp(sync,now);
  assert.deepEqual([r.trained,r.checked,r.recalls,r.independent,r.expired,r.unverified],[10,6,6,4,2,0]);
  assert.equal(r.results.filter(x=>x.waiting).length,2);
  assert.equal(r.results.filter(x=>x.label==="С подсказкой").length,1);
  assert.equal(r.results.filter(x=>x.label==="Ошибка вернулась").length,1);
}
console.log("Two delivery orders, repeated data, 6/10 checked, 4/6 independent, 2 waiting, 2 expired OK");
