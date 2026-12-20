// Synthetic onsets. The clicks use a fake audio clock. No microphone or speakers.
import assert from "node:assert/strict";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {flowReport} from "../../apps/web/src/studio/flow-report.js";
import {pulseGrid,pulseGuide} from "../../apps/web/src/studio/flow-pulse.js";

const notes=beats=>beats.map((startBeat,i)=>({id:i+1,startBeat,hand:"right",pitch:64+i,durationBeats:.12}));
const score={start:0,end:12,tempo:100,first:0,last:2,
  meterEvents:[{beat:0,numerator:4,denominator:4}],tempoEvents:[{beat:0,bpm:90}]};
const report=(beats,miss)=>flowReport({...score,notes:notes(beats)},
  {timingErrorsByNote:new Map(beats.flatMap((_,i)=>miss.includes(i+1)?[]:[[i+1,0]]))});
const tail=report([0,1,2,3],[2]);
assert.equal(tail.first,3);
assert.equal(tail.stable,null);
assert.match(tail.text,/Мало вступлений/);
assert.equal(report([0,1,2,2,2,3,4],[2,4]).stable,null);
assert.equal(report([0,1,2,2.12,2.24],[2]).stable,3);
assert.equal(report([0,5,10,11],[]),null);
const long=report([0,1,2,3,4,5,6,7,8,9,10],[2,6,7,8]);
assert.deepEqual([long.bar,long.longestBar,long.longest,long.stable],[0,1,3,3]);

// Pickup into a 3/4 measure. A silent measure is followed by a 6/8 entrance on beat 2.
for(const tempo of [60,100,120]){
  const piece={...score,start:2,end:10,mode:"flow",anchor:1,sound:true,guide:true,motion:false,tempo,
    notes:notes([2,7.5,8,9.5]),tempoEvents:[{beat:0,bpm:90},{beat:5,bpm:120}],
    meterEvents:[...score.meterEvents,{beat:4,numerator:3,denominator:4},{beat:7,numerator:6,denominator:8}]};
  const map=createTimeMap(piece),grid=pulseGrid(piece,map,2.4).filter(e=>e.time>=0);
  const onset=b=>(map.beatToSeconds(b)-map.beatToSeconds(2))*100/tempo;
  const times=[2,3,4,5,6,7,7.5,8,8.5,9,9.5];
  assert.equal(grid.length,times.length);
  for(const [i,b] of times.entries()){
    assert(Math.abs(grid[i].time-onset(b))<1e-6);
    assert.equal(grid[i].accent,[4,7,8.5].includes(b));
  }
  const voices=[],audio={playClick(accent,time){
    const v={accent,time,disconnect(){this.disconnected=true;},stop(){this.stopped=true;}};
    voices.push(v);return v;
  }};
  const label={},next={},guide=pulseGuide(piece,map,audio,2.4,label,next);
  guide.tick(-.05,20,2);
  assert.equal(label.textContent,"Пауза. Вход в такте 3");
  assert.equal(next.textContent,"Вступите на доле 2");
  assert.equal(voices.length,1);
  assert.equal(voices[0].time,20);
  guide.tick(onset(7.5),20,7.5);
  assert.match(label.textContent,/Доля 2/);
  guide.stop();
  assert(voices.every(v=>v.disconnected&&v.stopped));
  const before=voices.length,quiet=pulseGuide({...piece,guide:false,sound:false},map,audio,2.4,label,next);
  quiet.tick(0,20,2);quiet.stop();
  assert.equal(voices.length,before);
  assert.equal(label.textContent,"Наизусть");
}
console.log("Partial chords, arpeggios, short ending, longest gap, pickup, meter and tempo changes, mute and stop OK");
