// Memory-only round trip across the boundary of a single legacy page.
import {randomUUID as uid} from "node:crypto";
import assert from "node:assert/strict";
import {packHistory,unpackHistory} from "../../apps/web/src/studio/programme-periods.js";
import {expand} from "../../apps/web/src/studio/flow-summary.js";
import {mergeFragments} from "../../apps/web/src/studio/fragment-events.js";
const ref={docId:uid(),edition:"e",tempo:100,reading:false};
const line=[{title:"Passage",remote:null,...ref,score:{tempo:100,reading:false}}];
const run=uid(),at=Date.parse("2026-12-20T12:00Z");
const flow=expand([{hand:"both",bar:1,missed:1,beats:1,first:6,back:1,streak:1,again:true,
  longest:1,longestBar:1,longestBeats:1,stable:8,stableBar:1}]);
const row={ref:{...ref,title:"Passage"},accuracy:88,rhythm:98,status:"full",expected:16,hits:14,extras:0,
  issues:[{kind:"miss",bar:1,hand:"right",mandatory:true}],flow};
const history=[{id:run,rows:[row],at}],bookings={[run+"/0/1"]:"2026-12-22"};
const fragments=[],target={line,history:[]};
for(let i=1;i<=65536;i++){
  const uidParent=fragments.at(-1)?.uid;
  fragments.push({uid:uid(),ref,day:"2026-12-20",at:at+i,kind:i%2?"flowStart":"flowWin",tempo:100,
    hand:"both",first:0,last:2,index:0,bridge:false,hold:false,parents:uidParent?[uidParent]:[],when:"",
    anchor:1,guide:5,returnTo:{mode:"chain",first:0,last:2,hand:"right"}});
  if(![2047,2048,2049,65536].includes(i))continue;
  const packed=packHistory({line,history,steps:[],fragments,bookings});
  const text=JSON.stringify(packed);
  const restored=unpackHistory(JSON.parse(text),target);
  assert.equal(restored.fragments.length,i);
  assert.equal(mergeFragments(fragments,restored.fragments).length,i);
  assert.deepEqual(restored.fragments.at(-1),fragments.at(-1));
  assert.deepEqual(restored.bookings,bookings);
  assert.deepEqual(restored.history[0].rows[0].flow,flow);
  assert(!/startBeat|velocity|pitch|timingErrorsByNote/.test(text));
  if(i>2048){
    const bad=JSON.parse(text);
    bad.parts.splice(1,1);
    assert.throws(()=>unpackHistory(bad,target));
  }
  console.log(i,"events",Buffer.byteLength(text),"bytes, cue, return target, booking and report intact");
}
