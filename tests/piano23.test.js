import assert from "node:assert/strict";
import {progress,phaseFor,nextTempo,slowTempo} from "../apps/web/src/studio/review-progress.js";
import {followUp,reviewQueue} from "../apps/web/src/studio/concert-review.js";
import {stepsOf,submission} from "../apps/web/src/studio/programme-events.js";
import {exchange} from "../apps/web/src/studio/programme-sync.js";
import {layout} from "../apps/web/src/studio/stage-keys.js";
import {captureStage} from "../apps/web/src/studio/stage-feedback.js";
import {stageScore} from "../apps/web/src/studio/stage-play.js";
import {createTimeMap} from "../apps/web/src/musical-time.js";
import {parseMidi} from "../apps/web/src/midi.js";
import {EXAMPLES} from "../apps/web/src/examples.js";
import {mappedParts,splitRanges,boundaries} from "../apps/web/src/studio/phrase-boundaries.js";
import {sameTheme} from "../apps/web/src/studio/song-form.js";
import {restoredBook,withPlan} from "../apps/web/src/piano-migration.js";

const id=crypto.randomUUID(),day="2026-12-20";
const review=events=>progress(events,id,0,1);
function event(events,result="win",extra={},date=day,at=events.length+1){
  const w=review(events);
  const proof={parent:w.parent,phase:phaseFor(w),due:w.due||null,first:0,last:w.wins>=2?2:1,
    hand:"both",target:100,tempo:w.wins>=2?100:80,reading:w.wins<2,assisted:w.assisted,...extra};
  return {id,attempt:crypto.randomUUID(),slot:0,bar:1,result,day:date,at,proof};
}
const first=event([]),shared=[first];
const a=event(shared),b=event(shared,"win",{},day,99);
const short=[first,a,b];
for(const list of [short,[b,first,a],stepsOf(short,short),[a,b],[a,first,a]]){
  assert.equal(review(list).wins,list.includes(first)?2:0);
  assert.equal(review(list).due,"");
}
const both=(e)=>review([...short,e]);
assert.equal(both(event(short,"win",{tempo:90})).wins,2);
assert.equal(both(event(short,"win",{hand:"left"})).wins,2);
assert.equal(both(event(short,"win",{phase:"short2"})).wins,2);
const failed=[...short,event(short,"fail")];
assert.equal(review(failed).pace,80);
let practice=failed;
for(const speed of [80,85,90,95]){
  practice=[...practice,event(practice,"win",{phase:"practice",tempo:speed})];
  assert.equal(review(practice).pace,speed+5);
  assert.equal(review(practice).wins,2);
}
assert.equal(nextTempo(97,98),98);assert.equal(slowTempo(42),40);
assert.equal(review([...failed,event(failed,"win",{phase:"practice",tempo:80,hold:true})]).pace,80);
const trained=[...practice,event(practice)];
const date="2026-12-21";
assert.equal(review(trained).due,date);
const hint=event(trained,"hint",{assisted:true},date);
const deferred=event([...trained,hint],"defer",{},date);
assert.equal(review([...trained,hint,deferred]).defer,"2026-12-22");
const clean=event(trained,"win",{},date,1);
assert.equal(review([...trained,clean]).due,"2026-12-23");
const conflict=[...trained,clean,hint];
for(const list of [conflict,conflict.slice().reverse()]){
  const w=review(list);
  assert(w.conflict&&w.first.assisted&&!w.first.pass);
  assert.equal(w.due,"2026-12-22");
}
const delayed=[...conflict,event(conflict,"win",{},"2026-12-23")];
assert(review(delayed).answer.pass&&review(delayed).answer.repeat&&review(delayed).answer.late);
assert(review([...delayed,event(delayed,"win",{},"2026-12-27")]).finished);

const timeMap=createTimeMap({tempoEvents:[{beat:0,bpm:120},{beat:4,bpm:90}]});
const doc={timeMap,barCount:()=>3,endBeat:()=>12,beatAtBarIndex:i=>i*4};
const notes=[0,4,8].flatMap(startBeat=>[48,72].map((pitch,i)=>({pitch,velocity:80,startBeat,durationBeats:1,hand:i?"right":"left"})));
const score=stageScore(doc,notes,100,true,[1]);
const ref={title:"Luna",remote:"a".repeat(32),docId:crypto.randomUUID(),edition:"v1",tempo:100,reading:true};
const issue={bar:1,kind:"miss",note:4,hand:"right",mandatory:true};
const row={status:"full",ref,hits:5,expected:6,extras:0,accuracy:83,rhythm:92,issues:[issue]};
const state={programId:crypto.randomUUID(),revision:1,name:"Вечер",line:[{...ref,score}],
  history:[{id,at:1,rows:[row]}],steps:trained};
assert.equal(followUp({...state,steps:short}).trained,0);
const perfect={id:crypto.randomUUID(),at:500,rows:[{...row,hits:6,accuracy:100,issues:[]}]};
const complete={...state,history:[perfect,...state.history]};
assert.equal(followUp(complete).clean,1);
assert.equal(reviewQueue(complete,300,date)[0].work.due,date);
assert.equal(followUp({...complete,history:[{...perfect,at:8*86400000},...state.history]}).checked,0);

const long={...state,history:[...state.history,...Array.from({length:1999},(_,i)=>({...perfect,id:crypto.randomUUID(),at:1000+i}))]};
const known=submission(long);
const late={...long,steps:[...trained,hint],catalogue:[known]};
let pages=0;
const answer=await exchange(async(url,opts)=>{
  const {item,cursors}=JSON.parse(opts.body);
  assert.equal(cursors[state.programId].h,2000);
  if(!pages++){
    assert.equal(item.history.length,0);assert.equal(item.steps.length,1);
    assert(Buffer.byteLength(opts.body)<=4096);
    assert(!/startBeat|velocity|pitch/.test(opts.body));
    console.log("2000 runs + one hint · request bytes",Buffer.byteLength(opts.body));
  }else assert.equal(item,null);
  return {items:[{...known,history:[],steps:pages===1?[hint]:[]}],more:pages===1};
},late,late,()=>true);
assert.equal(answer.items[0].steps.length,trained.length+1);
assert.equal(answer.items[0].history.length,2000);
await assert.rejects(exchange(()=>{throw Error("unexpected request");},late,late,()=>false),/Profile changed/);

const available=[];
for(const demo of EXAMPLES){
  const data=demo.createMidi();
  const {notes}=parseMidi(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
  const view=layout({notes,reading:false});
  if(!view.ready)continue;
  available.push(demo.id);
  assert(notes.every(n=>view.starts.some(start=>start<=n.pitch&&n.pitch<start+12)));
}
assert.deepEqual(available,["twinkle","ode"]);
assert(layout({notes:[59,60,71,72].map(pitch=>({pitch})),reading:false}).ready);
assert(!layout({notes:[36,48,72].map(pitch=>({pitch})),reading:false}).ready);
const sample=captureStage(score,timeMap);
for(const [i,n] of notes.entries()){
  const t=timeMap.beatToSeconds(n.startBeat);
  sample.attack(n.pitch,70+i,t,{note:n},true);
  sample.release(n.pitch,t+.4);
}
sample.pedal(true,.2);sample.pedal(false,.8);
const take=sample.finish();
assert.equal(take.expression.hold,400);
assert.equal(take.expression.balance,1);
assert.equal(take.expression.pedal.presses,1);
const touch=captureStage(score,timeMap);touch.attack(72,80,.3,{note:notes[1]},false);
assert.equal(touch.finish().expression,null);

const inferred=[{theme:"A",first:0,last:5},{theme:"A",first:8,last:13}];
const split=splitRanges([],inferred,3,14);
const manual=mappedParts(inferred,split);
assert.deepEqual(sameTheme(manual,3,3),[{first:11,last:11}]);
const changed=splitRanges(split,[inferred[0]],4,14);
assert.deepEqual(sameTheme(mappedParts(inferred,changed),3,3),[]);
assert.deepEqual(boundaries([{first:1,last:9},{first:2,last:11}],14),[]);
const old={source:1,sections23:changed};
const saved=withPlan({},old);
assert.deepEqual(restoredBook({...saved,piano17:{source:1}}).sections23,changed);
assert.equal(restoredBook({...saved,piano17:{source:2}}).sections23,undefined);
