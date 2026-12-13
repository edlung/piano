import assert from "node:assert/strict";
import {createDocumentController} from "../apps/web/src/document-controller.js";
import {writeArrangementMidi} from "../apps/web/src/midi-writer.js";
import {parseMidi} from "../apps/web/src/midi.js";
import {timelineTrackToSong} from "../apps/web/src/audio-import.js";
import {buildProjectSnapshot,restoreProjectState} from "../apps/web/src/project-store.js";
import {assessReference,readReference,maxReferenceBytes} from "../apps/web/src/studio/reference-score.js";
import {changeAttack,confirmAttack,reviewQueue} from "../apps/web/src/studio/attack-review.js";
import {reconcile} from "../apps/web/src/studio/reconcile.js";

const note=(id,pitch,start)=>({id,pitch,start,velocity:75,duration:.6,hand:"right"});
const a=note("p",60,0),b=note("b",64,1),c=note("c",72,2);
const track={name:"studio",notes:[a,b,c],analysis:{tempo:120,duration:4,comparison:{
  primaryOnly:["p","f"],filteredPrimary:[note("f",78,1.3)],suspect:["f"],
  alternateOnly:[{...c,addedId:c.id},note("t",55,4),note("bad",190,2)],
}}};
function create(input=track) {
  const doc=createDocumentController();
  doc.adopt(timelineTrackToSong(input));doc.beginDocument("audio_import");
  doc.rebuild({fromSource:true});
  return doc;
}
const doc=create();
const queue=()=>reviewQueue(doc.song,doc.baseArrangement);
assert.deepEqual(queue().map(n=>[n.pitch,n.remove,n.done]),[[60,true,false],[78,false,false],[72,true,false],[55,false,false]]);
assert.equal(queue()[1].filtered,true);
assert.equal(queue()[2].added,true);
const untouched=doc.baseArrangement.rightHand;
doc.edit(base=>confirmAttack(base,queue()[0]),{immutable:true});
assert.equal(doc.baseArrangement.rightHand,untouched);
doc.edit(base=>{base.rightHand[0].pitch=55;return base;});
assert.equal(untouched[0].pitch,60);
doc.undo();
assert.equal(queue()[0].done,true);
doc.edit(base=>changeAttack(base,queue()[1]));
assert.equal(queue()[1].id,"f");
assert.equal(queue()[1].changed,true);
doc.edit(base=>changeAttack(base,queue()[2]));
assert.equal(queue()[2].remove,false);
assert.equal(queue()[2].done,true);
doc.edit(base=>changeAttack(base,queue()[2]));
assert.equal(queue()[2].done,true);
assert.equal(queue()[2].changed,false);
doc.undo();doc.undo();assert.equal(queue()[2].done,false);
doc.edit(base=>changeAttack(base,queue()[3]));
assert.equal(queue()[3].pitch,55);
assert.equal(queue()[3].done,true);
assert.equal(doc.allNotes().length,5);
assert.equal(doc.song.notes.length,3);
const saved=JSON.parse(JSON.stringify(buildProjectSnapshot(doc.snapshotFields())));
const restored=restoreProjectState(saved);
assert.deepEqual(reviewQueue(restored.song,restored.baseArrangement).map(n=>n.done),[true,true,false,true]);
const alternative=structuredClone(saved);
alternative.baseArrangement.reviewedAttacks={};
for(const p of [alternative,saved]) {
  p.provenance.lesson={study:{score:"x"},journal:{events:[]},sessions:[]};
}
assert.equal(reconcile(saved,alternative,true),null);
doc.undo();doc.undo();doc.undo();
assert.ok(queue().every(n=>!n.done));

const bytes=(notes,tempoEvents=[{beat:0,bpm:120}])=>writeArrangementMidi({tempoEvents},
  {leftHand:[],rightHand:notes.map(([pitch,startBeat])=>({pitch,startBeat,durationBeats:.4,velocity:92}))});
const ref=readReference(bytes([[60,0],[64,1],[79,1.5],[62,3]],[{beat:0,bpm:120},{beat:1,bpm:60}]).buffer);
const inspect=()=>assessReference(doc,ref);
assert.deepEqual(inspect().report.after,{matched:2,missing:2,extra:1});
assert.deepEqual(inspect().errors.map(n=>[n.pitch,Math.round(n.beat*10)/10,n.remove]),[[72,2,true],[79,2,false],[62,5,false]]);
for(let i=0;i<3;i++) doc.edit(base=>changeAttack(base,inspect().errors[0]));
assert.deepEqual(inspect().report.after,{matched:4,missing:0,extra:0});
assert.deepEqual(inspect().report.before,{matched:2,missing:2,extra:1});
doc.undo();
assert.equal(inspect().report.after.missing,1);
assert.equal(assessReference(doc,ref,-5000).report,null);
assert.equal(assessReference(doc,ref,-110).outside,1);

const compare=(notes,seconds)=>assessReference(create({...track,notes}),seconds.map(time=>({time,end:time+.1,pitch:60})));
assert.equal(compare([a],[.1]).report.after.matched,1);
assert.equal(compare([a],[.10001]).report.after.matched,0);
assert.equal(compare([a],[.01,.03]).report.after.missing,1);
assert.equal(compare([a,note("second",60,.16)],[.08]).errors[0].id,"p");
assert.equal(compare([a,note("second",60,.16)],[.08,.16]).report.after.matched,2);
assert.throws(()=>readReference(new ArrayBuffer(0)),/прочитать/);
assert.throws(()=>readReference(new ArrayBuffer(maxReferenceBytes+1)),/МБ/);
assert.throws(()=>readReference(bytes([[5,0]]).buffer),/фортепианных/);
const fractional=bytes([[62,400]],[{beat:0,bpm:97.34}]).buffer;
assert.equal(parseMidi(fractional).tempoEvents[0].bpm,97);
assert.ok(Math.abs(readReference(fractional)[0].time-400*60/97.34)<.001);
