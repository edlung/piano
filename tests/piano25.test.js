import assert from "node:assert/strict";
import {helpTargets} from "../apps/web/src/studio/concert-help.js";
import {completionTime} from "../apps/web/src/studio/programme-events.js";
import {sections,sectionScore} from "../apps/web/src/studio/keyboard-route.js";
import {advice,passed,seamReport,transitions} from "../apps/web/src/studio/fragment-joins.js";
import {excerpt} from "../apps/web/src/studio/stage-pair.js";
import {stageResult} from "../apps/web/src/studio/stage-play.js";
import {createEvaluationSession,judgeNoteOn} from "../apps/web/src/live-evaluator.js";
import {EXAMPLES} from "../apps/web/src/examples.js";
import {parseMidi} from "../apps/web/src/midi.js";
import {createTimeMap} from "../apps/web/src/musical-time.js";
import {mergeFragments,forItem,readFragments,carryForward,achieved,positionOf,nextPart,streak} from "../apps/web/src/studio/fragment-events.js";
import {pieceKey,reference} from "../apps/web/src/studio/programme-events.js";
import {followUp} from "../apps/web/src/studio/recital-week.js";
import {packHistory,unpackHistory} from "../apps/web/src/studio/programme-periods.js";
import {alternativeLengths} from "../apps/web/src/studio/phrase-alternatives.js";
import {exchange} from "../apps/web/src/studio/programme-sync.js";

let count=0,parts=0,edges=0,separate=0,rests=0,attacks=0;
function evaluate(piece,miss=false,late=0){
  const map=createTimeMap(piece),group=createEvaluationSession();
  for(const n of piece.notes){
    if(miss&&n===piece.notes.at(-1))continue;
    const time=map.beatToSeconds(n.startBeat)+(n.pitch===64?late*piece.tempo/100:0);
    judgeNoteOn(group,piece.notes,{beat:map.secondsToBeat(time),pitch:n.pitch});
  }
  return stageResult(piece,group,true);
}
function demo(row){
  const m=row.createMidi(),p=parseMidi(m.buffer.slice(m.byteOffset,m.byteOffset+m.byteLength));
  p.notes.sort((a,b)=>a.startBeat-b.startBeat||a.pitch-b.pitch);
  for(const [i,n] of p.notes.entries()){n.hand=n.trackRole==="bass"?"left":"right";n.id=i+1;}
  return {...p,entries:[],reading:false,tempo:100,start:0,end:Math.max(...p.notes.map(n=>n.startBeat+n.durationBeats))};
}
for(const row of EXAMPLES){
  const p=demo(row);
  const route=sections(p),links=transitions(p,route);
  parts+=route.length;attacks+=route.flatMap(r=>r.notes).length;
  edges+=new Set(links.map(e=>e.last)).size;
  separate+=new Set(links.filter(e=>e.hand!=="both"&&!links.some(t=>t.last===e.last&&t.cue.includes("пауз"))).map(e=>e.last)).size;
  rests+=links.filter(e=>e.cue.includes("пауз")).length;
  for(const link of links){
    assert(link.ready&&link.notes.length);
    assert(!link.partner?.some(n=>link.notes.includes(n)));
    const clip=sectionScore(p,link,100);
    assert(passed(evaluate(clip)),row.id+" clean "+link.last+" "+JSON.stringify(evaluate(clip)));
    assert(!passed(evaluate(clip,true)),row.id+" missed");
    count++;
  }
}
assert.deepEqual([parts,attacks,edges,separate,rests,count],[27,603,13,9,3,25]);
const crossing={bridge:true,split:4,notes:[{id:1,startBeat:3,durationBeats:2}],pedalEvents:[{beat:2,value:127}]};
const signal={midi:new Set([1]),lifts:new Map([[1,4.7]]),pedalSeen:true,pedalAtSplit:true};
assert(seamReport(crossing,{}).partial);
assert(seamReport(crossing,{...signal,pedalAtSplit:false}).miss);
assert(seamReport(crossing,{...signal,lifts:new Map([[1,3.9]])}).miss);
assert.match(seamReport(crossing,signal).message,/удержание/);
const score=demo(EXAMPLES.find(e=>e.id==="scale-c"));
const route=sections(score),clip=sectionScore(score,route[0],60);
const late=evaluate(clip,false,.18);
assert.equal(late.hits,5);assert(!passed(late));assert.match(advice(late),/Правая.*180 мс/);
assert(passed(evaluate(clip)));
const audio=excerpt({duration:3,bars:[0,1,2].map(bar=>({bar,start:bar,end:bar+1})),
  ref:[{time:.8,length:.1},{time:1,length:.1}],played:[{time:1,length:.1},{time:2,length:.1}]},1);
assert.deepEqual(audio.regions,{ref:{first:0,last:1},played:{first:1,last:2}});
const uid=()=>crypto.randomUUID();
const item={remote:null,title:"Scale",docId:uid(),edition:"a",score};
const ref={docId:item.docId,edition:"a",tempo:100,reading:false};
const key=pieceKey(reference(item));
const mark=(i,d=0)=>({uid:uid(),at:1+d*86400000,ref,day:"2026-12-"+(20+d),kind:"win",
  first:route[i].first,last:route[i].last,hand:"both",bridge:false,index:i,hold:false,parents:[],when:"",tempo:60});
const a=mark(0),b=mark(1),all=mergeFragments([a,b],[b,a]);
assert.deepEqual(all,mergeFragments([b],[a]));assert.equal(all.length,2);
assert.equal(positionOf(all,route,100).conflicts.length,2);
const c={...mark(2),parents:all.map(e=>e.uid)};
const log=mergeFragments(all,[c]);
const pos=positionOf(log,route,100);
assert.deepEqual([pos.done,pos.target,pos.conflicts.length],[3,0,0]);
assert.equal(nextPart(route,log,2,100,60),0);
assert(!achieved([{...a,kind:"legacy"}],route[0],60).target);
const slow=mark(0,1);
assert.equal(streak([a,slow],route[0],60),"win");
assert(achieved([a,slow],route[0],60).confirmed);
assert(!achieved([a,mark(0)],route[0],60).confirmed);
const changed=structuredClone(item);changed.edition="b";changed.score.notes[0].pitch++;
const kept=carryForward(log,item,changed);
assert.equal(forItem(kept,changed).length,2);
const held=structuredClone(item);held.score.notes[0].durationBeats=5;
assert.equal(forItem(carryForward(log,held,changed),changed).length,1);
const state={programId:uid(),name:"Home",line:[item],history:[],steps:[],fragments:log};
assert.equal(followUp(state).trained,0);
const target={...a,tempo:100};
const after={id:uid(),at:80,rows:[{ref,issues:[],status:"full"}]};
const atGoal={...state,fragments:[target],history:[after]};
const checked=followUp(atGoal);
assert.deepEqual([checked.trained,checked.checked,checked.independent],[1,1,1]);
assert.equal(completionTime({others:[{steps:[{at:80}]}]},80),81);
assert.equal(completionTime({others:[{steps:[{at:900}]}]},80),80);
const hint={...target,uid:uid(),kind:"hint",at:78};
assert.equal(followUp({...atGoal,others:[{fragments:[hint]}]}).independent,0);
assert.equal(followUp({...atGoal,others:[{fragments:[{...hint,at:81}]}]}).independent,1);
assert.equal(followUp({...atGoal,others:[{fragments:[{...hint,at:80}]}]}).unverified,1);
assert.equal(followUp({...atGoal,others:[{fragments:[{...hint,ref:{...ref,edition:"b"}}]}]}).independent,1);
const allowReading={...ref,reading:true};
const recall={row:{ref:allowReading},issue:{bar:2},work:{due:"2026-12-22",assisted:false}};
const pending=helpTargets(state,[recall],()=>[],{results:[]},300);
assert.equal(pending(allowReading,1,2).length,1);
assert.equal(pending(ref,1,2).length,0);
assert.equal(pending(allowReading,3,3).length,0);
recall.work.assisted=true;
assert.equal(pending(allowReading,1,2).length,0);
const bundle=packHistory(state);
assert.equal(unpackHistory(bundle,state).fragments.length,3);
assert.equal(unpackHistory({format:"piano-history-24",history:[],steps:[]},state).fragments.length,0);
for(const patch of [{pitch:62},{time:14},{audio:"private"},{last:100},{tempo:0},{day:"2026-02-30"},{parents:[a.uid]}])
  assert.throws(()=>readFragments([{...a,...patch}],new Set([key])));
assert.deepEqual(alternativeLengths(1,4,7),[3,4]);
const remote={...state,id:state.programId,fragments:[b]};
const combined=await exchange(async(url,opts)=>{
  const body=JSON.parse(opts.body);
  assert.deepEqual(body.fragments.map(e=>e.uid),[a.uid]);
  assert(!/startBeat|pitch|audio|velocity/.test(opts.body));
  return {items:[{id:state.programId,history:[],steps:[]}],fragments:{[state.programId]:[a]}};
},{catalogue:[remote]},{...state,fragments:all},()=>true);
assert.deepEqual(mergeFragments(combined.items[0].fragments),all);
console.log("2.5.0",edges,"joins",count,"exercises, tempi, rollback, offline and privacy OK");
