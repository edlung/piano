import assert from "node:assert/strict";
import {studies,composeStudy} from "../tools/astra_songs/studies17.mjs";
import {astraScores,astraWork} from "../apps/web/src/studio/astra-score.js";
import {detectForm} from "../apps/web/src/studio/song-form.js";
import {recommend} from "../apps/web/src/studio/recommend.js";
import {progressFor,lessonPlan} from "../apps/web/src/studio/phrase-course.js";
import {shapeVersion} from "../apps/web/src/studio/arranger-style.js";
import {balancedPair} from "../apps/web/src/studio/blind-listen.js";

let detected=0,expected=0;
for(const study of studies){
  const {song,map,total,notes,repeats}=composeStudy(study);
  const d={song,timeMap:map,barCount:()=>total,allNotes:()=>notes,
    beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar};
  const local=astraScores(d);
  assert.equal(recommend(local).mode,"local");
  const parts=detectForm(local.local);
  const again=parts.filter(p=>p.occurrence>0);
  const hits=repeats.filter(i=>again.some(p=>Math.abs(p.first-i)<=1)).length;
  expected+=repeats.length;detected+=hits;
  if(!repeats.length)assert.deepEqual(again,[]);
  assert.equal(again.length,hits);
  // Synthetic timing perturbation, not a measurement of a remote model.
  const ms=b=>Math.round(map.beatToSeconds(b)*1000);
  const truth=notes.filter(n=>n.hand==="right");
  song.analysis={astra:{windows:1,events:truth.map(n=>[n.pitch,ms(n.startBeat)+65,100,"lead"])}};
  const scores=astraScores(d);
  const chosen=recommend(scores).mode;
  const work=astraWork(scores[chosen],1,9);
  while(!work.advance()){}
  const base=work.result();
  const lead=base.notes.filter(n=>n.hand==="right");
  const attacks=lead.filter((n,i)=>n.pitch===truth[i]?.pitch&&Math.abs(ms(n.startBeat)-ms(truth[i].startBeat))<=50);
  console.log(study.id,chosen,"timing",attacks.length,truth.length,lead.length,"repeats",hits,repeats.length);
  assert.equal(attacks.length,truth.length);
  assert.equal(lead.length,truth.length);
  for(const density of [0,1,2]){
    const v=shapeVersion(scores[chosen],base,{style:"pair",density,left:7,styles:[{first:4,last:7,style:"jazz"}]},parts);
    assert.deepEqual(v.notes.filter(n=>n.hand==="right"),lead);
    const [a,b]=balancedPair([base.notes,v.notes],map,0,song.durationBeats);
    assert(a.length&&b.length&&[...a,...b].every(n=>n.velocity>=1&&n.velocity<=127));
  }
  const session={first:0,last:3,courses:[],config:{tempo:60}};
  const plan=lessonPlan(session,base,scores[chosen].bars,"basic");
  const ok={expected:8,accuracy:100,extras:0};
  const left=progressFor(plan,ok);
  assert.equal(left.step,"left");
  const both=progressFor(left,ok);
  assert.equal(both.step,"both");
  const againBoth=progressFor(both,ok);
  assert.equal(againBoth.step,"both");
  assert.equal(progressFor(againBoth,{...ok,extras:4}).step,"both");
  const memory=progressFor(againBoth,ok);
  assert(memory.faster&&memory.step==="memory");
  assert(!progressFor(memory,{...ok,insight:{memory:{stage:4,assisted:true}}}).done);
  assert(progressFor(memory,{...ok,insight:{memory:{stage:4,assisted:false}}}).done);
  assert.equal(lessonPlan({...session,courses:[memory]},base,scores[chosen].bars,"basic").step,"memory");
  assert.equal(lessonPlan({...session,courses:[memory]},base,scores[chosen].bars,"concert").step,"right");
}
assert(detected>=expected*.8&&expected>0);
