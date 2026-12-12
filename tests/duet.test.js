import assert from "node:assert/strict";
import { createTimeMap } from "../apps/web/src/musical-time.js";
import { createTransport } from "../apps/web/src/transport.js";
import { initialBars,duetScore,findPair,noteSeconds,otherHand,clampVolume } from "../apps/web/src/studio/duet-score.js";
import { duetSound } from "../apps/web/src/studio/duet-sound.js";

const timeMap=createTimeMap({
  tempoEvents:[{beat:0,bpm:120},{beat:2,bpm:60},{beat:6,bpm:120}],
  meterEvents:[{beat:0,numerator:4,denominator:4},{beat:4,numerator:6,denominator:8}],
});
function note(hand,startBeat,durationBeats=1) {
  return {hand,startBeat,durationBeats,pitch:hand==="left"?48:60,velocity:90};
}
const notes=[note("right",0),note("right",3,2),note("right",4),note("right",7),
  note("left",0),note("left",5,5),note("left",19)];
const doc={
  song:{pedalEvents:[{beat:4.25,value:127},{beat:6,value:78},{beat:9,value:0}]},
  timeMap,barCount:()=>timeMap.barCount(20),barIndexAtBeat:b=>timeMap.barAtBeat(b).bar,
  endBeat:()=>20,beatAtBarIndex:timeMap.beatAtBar,allNotes:()=>notes,
  onsetsIn:(from,to,hand)=>notes.filter(n=>n.startBeat>=from && n.startBeat<to && n.hand===hand),
};

assert.equal(otherHand("left"),"right");
assert.equal(otherHand("right"),"left");
assert.deepEqual([NaN,-5,0,65,120].map(clampVolume),[60,0,0,65,100]);
assert.deepEqual(initialBars(doc,{id:"__full__"},5),{first:1,last:4});
assert.deepEqual(initialBars(doc,{id:"__full__"},20),{first:6,last:6});
assert.deepEqual(initialBars(doc,{id:"__bars__",startBeat:4,endBeat:7},0),{first:1,last:1});
assert.equal(duetScore(doc,2,1),null);
assert.equal(duetScore(doc,.5,1),null);
assert.equal(duetScore(doc,-1,1),null);
assert.equal(duetScore(doc,1,7),null);
assert.equal(duetScore(doc,6,6).end,20);
assert.equal(duetScore(doc,2,2).playable,false);
const head=duetScore(doc,0,0);
assert.equal(head.duration,3);
assert.equal(head.fraction(2),1/3);
assert.equal(head.fraction(-1),0);
assert.equal(head.fraction(6),1);
const score=duetScore(doc,1,1);
assert.ok(score.playable);
assert.deepEqual(score.right,[notes[2]]);
assert.deepEqual(score.left,[notes[5]]);
assert.equal(score.duration,2.5);
assert.equal(noteSeconds(notes[2],doc,7,.5),5); // key release plus pedal to bar boundary
assert.equal(noteSeconds(notes[5],doc,7,.75),2); // held across a tempo and bar line
assert.equal(noteSeconds(notes[1],doc,4,1),1);
assert.deepEqual(findPair(doc,1,1),{first:1,last:1});
assert.equal(findPair({...doc,allNotes:()=>score.left},0),null);
const extension=findPair({...doc,allNotes:()=>[notes[6],notes[3]]},6);
assert.deepEqual(extension,{first:2,last:6});

// Schedule the two simultaneous onsets through the same clock used at runtime.
// Only the partner gets a voice, regardless of track order or generation.
const transport=createTransport({timeMap,tempoScale:.8});
transport.setNotes([...head.right,...head.left]);
transport.start({beat:0,now:3});
const {events}=transport.tick(3,{maxBeat:4});
assert.equal(events.length,2);
const voices=[],stopped=[],updates=[];
const master={};
const context={
  currentTime:3,createGain:()=>({
    context,connect:to=>assert.equal(to,master),
    gain:{value:1,setTargetAtTime:(value,at)=>updates.push([value,at])},
  }),
};
const sound=duetSound({
  context,output:()=>master,
  scheduleNoteAt:(pitch,opts)=>voices.push({pitch,...opts}),
  releaseVoices:opts=>stopped.push(opts),
},doc);
sound.mix(40);
sound.schedule(events,"right",.8,4);
assert.equal(voices.length,1);
assert.deepEqual([voices[0].pitch,voices[0].startTime,voices[0].durationSec],[48,3,.625]);
assert.equal(voices[0].destination.gain.value,.4);
sound.mix(50,true);
sound.mix(50);
assert.deepEqual(updates,[[0,3],[.5,3]]);
sound.schedule(events,"both",.8,4);
sound.schedule(events,"left",.8,0);
assert.equal(voices.length,1);
sound.schedule(events,"left",.8,4);
assert.equal(voices[1].pitch,60);
assert.equal(voices[1].destination,voices[0].destination);
sound.schedule(events,"left",.8,4,true);
assert.equal(voices.length,4);
assert.notEqual(voices[2].generation,voices[0].generation);
assert.equal(voices[2].destination,null);
assert.equal(voices[3].destination,voices[0].destination);
sound.release();
assert.deepEqual(stopped,[{generation:voices[0].generation}]);
