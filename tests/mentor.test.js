import assert from "node:assert/strict";
import { detectPitch } from "../apps/web/src/studio/microphone.js";
import { progression,recurring,reviewDates,simplify,technique,weekly } from "../apps/web/src/studio/mentor.js";
import { compareTake } from "../apps/web/src/studio/takes.js";

const tone=f=>Float32Array.from({length:1024},(_,i)=>.4*Math.sin(2*Math.PI*f*i/11025));
assert.equal(detectPitch(tone(0),11025),null);
for(const [hz,midi] of [[110,45],[261.63,60],[440,69],[880,81]]) assert.equal(detectPitch(tone(hz),11025),midi);

const exercise=progression();
assert.equal(exercise.length,16);
assert.equal(simplify(exercise,1).length,8);
assert.equal(simplify(exercise,2).length,12);
assert.deepEqual(progression(60,true).slice(0,3).map(n=>n.startBeat),[0,1,2]);
const notes=progression(60,true).map((n,id)=>({...n,id:String(id)}));
const skills=technique(notes,{timingErrorsByNote:new Map([["0",0],["1",.28]])},"practice");
const now=new Date(2026,11,12,12);
const session={at:now.toISOString(),seconds:65,documentId:"moon",title:"Moon",accuracy:95,insight:{mode:"practice",technique:skills}};
const rows=[session,session,session];
assert(recurring(rows).some(t=>t.from===60 && t.pitch===64 && t.repeat===3));
assert(recurring(rows).some(t=>t.finger && t.errors>0));
assert.equal(weekly(rows,now).days.at(-1).seconds,195);
assert.equal(weekly(rows,now).suggestion.level,3);
assert.equal(reviewDates(rows,now.getTime())[0].due,7);
assert.equal(reviewDates([...rows,{...session,accuracy:65}],now.getTime())[0].due,1);
assert.deepEqual(compareTake({reference:[1,2,3],notes:[{delta:-.02},{delta:.04},{delta:null}]}),
  {played:2,missed:1,extra:1,ms:30});
