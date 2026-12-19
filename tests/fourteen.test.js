import assert from "node:assert/strict";
import {baseline,advanceDay,seal,fit} from "../apps/web/src/studio/daily-plan.js";
import {optionalPractice} from "../apps/web/src/studio/itinerary.js";
import {evaluateTake,familiar} from "../apps/web/src/studio/performance.js";
import {programme} from "../apps/web/src/studio/repertoire.js";
import {sections,isLink} from "../apps/web/src/studio/sections.js";
import {mergeSpeeds,measureSpeed,speedFor,readyToRaise} from "../apps/web/src/studio/speed-record.js";
import {pacedTask,backToControl} from "../apps/web/src/studio/tempo-steps.js";
import {combineJournal} from "../apps/web/src/studio/journal.js";

const profile={level:"new",style:"classic",goal:"piece",minutes:30,marks:{}};
function sheet(count,rest=-1,mixed=false) {
  const beats=[0];
  for(let b=0;b<count;b++)beats.push(beats.at(-1)+(mixed && b>=8?3:4));
  const beatAtBarIndex=i=>beats[i]??beats.at(-1);
  const barIndexAtBeat=t=>beats.filter(b=>b<=t).length-1;
  const notes=Array.from({length:beats.at(-1)},(_,startBeat)=>({startBeat,durationBeats:.98,id:startBeat,hand:"right"}))
    .filter(n=>barIndexAtBeat(n.startBeat)!==rest);
  return {beatAtBarIndex,barIndexAtBeat,endBeat:()=>beats.at(-1),barCount:()=>count,
    onsetsIn:(a,b)=>notes.filter(n=>n.startBeat>=a && n.startBeat<b),
    timeMap:{barLengthAtBeat:b=>beatAtBarIndex(barIndexAtBeat(b)+1)-beatAtBarIndex(barIndexAtBeat(b)),
      secondsPerBeatAt:()=>.5,beatToSeconds:b=>.5*b}};
}
const row={...baseline(profile,30),route:{ref:"legacy-0000000000000000"},score:"32-ab",first:0,last:3,tempo:85};
function walk(doc) {
  const rows=[];
  let next={...row,last:Math.min(3,doc.barCount()-1)};
  while(!next.closed && rows.length<100) {
    rows.push(next);
    next=advanceDay(next,true,profile,doc);
  }
  assert.equal(rows.at(-1).block,"recital");
  assert.equal(rows.filter(s=>s.block==="recital").length,1);
  return rows;
}
for(const count of [1,8,32,64]) {
  const path=walk(sheet(count));
  const links=path.filter(isLink).map(r=>r.first+1);
  assert.deepEqual(links,Array.from({length:Math.floor((count-1)/8)},(_,i)=>8*(i+1)));
  if(count>=32)assert(path.some(s=>s.first===0 && s.last===15 && s.block==="control"));
}
assert(!walk(sheet(32,8)).some(s=>isLink(s) && s.first===7));
assert.deepEqual(walk(sheet(32,-1,true)).filter(isLink).map(s=>s.first),[7,15,23]);
const map=sections(sheet(32),[{first:0,last:7,tempo:100},{first:15,last:16,tempo:100}],100,{bar:23});
assert.deepEqual(map.map(x=>x.link),["Ещё не проверяли","Проверен","Задержка",null]);
assert.equal(map[0].covered,8);
assert.equal(sections(sheet(32,8),[],100,null)[0].link,null);

const info={hand:"both",mode:"practice",recital:{stable:true,target:100},rhythm:90};
const grade=(hits,expected,extras=0,opts={})=>evaluateTake({hits,expected,extras,accuracy:Math.round(100*hits/expected)},
  {...info,...opts},100,true);
assert.equal(grade(0,8).silent,true);
assert(!grade(0,8,3).complete && !grade(0,8,3).silent);
assert.equal(grade(1,8).label,"Сыграно 1 из 8 нот");
assert(!grade(1,8).complete && !grade(1,8).qualified);
assert(grade(1,1,0,{rhythm:null}).notes && !grade(1,1,0,{rhythm:null}).qualified);
assert(grade(8,8).qualified && grade(9,10).qualified && !grade(8,8,1).qualified);

const list=Array.from({length:12},(_,i)=>({title:"Piece "+i,documentId:String(i),journal:{
  goal:{active:true,tempo:100},score:"2-"+i,seconds:4,bars:2,covered:0}}));
for(const minutes of [5,10,15,20,30]) {
  const plan=programme(list,minutes,Date.now(),["11","3"]);
  assert.equal(plan.length,3);
  assert.equal(plan[0].documentId,"11");
  assert.equal(plan.reduce((n,t)=>n+t.minutes,0),minutes);
  assert(plan.every(t=>!t.full && Math.abs(t.minutes-minutes/3)<1));
}
assert(!familiar({recitals:[{complete:true,accuracy:13,tempo:100}]},100));
assert(familiar({recitals:[{complete:true,accuracy:95,tempo:100}]},100));
assert(!familiar({recitals:[{complete:true,accuracy:95,tempo:85}]},100));
const music=sheet(2);
const recital={...row,minutes:5,steps:1,elapsed:4,block:"recital",mode:"practice",tempo:100,last:1};
const extra=optionalPractice(music,recital,advanceDay(recital,true,profile,music));
assert.equal(extra.minutes*60-extra.elapsed,296);
assert.equal(extra.id,recital.id);
assert.equal(extra.closed,false);
assert(!seal(extra,"manual").route.promise);
assert(advanceDay(extra,true,profile,music).closed);
assert.equal(fit(sheet(90),{...recital,elapsed:180,last:89}).block,"review");

const control={...row,mode:"practice",tempo:100,block:"control"};
const step=pacedTask(control,85,"right");
const good={accuracy:99,expected:8,extras:0,insight:{hand:"right",first:0,last:3,score:step.score,mode:"practice",
  rhythm:92,flow:95}};
const first=measureSpeed(step,good,null,false,1000);
const second=measureSpeed(step,good,first,false,2000);
assert(!readyToRaise(first,85,1500) && readyToRaise(second,85,3000));
assert(!readyToRaise(second,85,4*86400000));
assert.equal(measureSpeed(step,good,second,true).streak,0);
for(const change of [{hand:"left"},{support:"miss"},{varied:true},{rhythm:null},{mode:"wait"},{score:"2-new"},{first:1}]){
  const record=measureSpeed(step,{...good,insight:{...good.insight,...change}},first,false,1500);
  assert.equal(record.streak,0);
}
assert.equal(mergeSpeeds([first],[second])[0].comfortable,85);
assert.equal(speedFor(combineJournal({score:step.score},{score:"other",speeds:[second]}),step),undefined);
assert.equal(backToControl({...step,elapsed:15}).elapsed,15);
assert.equal(backToControl(step).tempo,100);
console.log("1.4 grading, optional rhythm, section links and paced practice passed");
