import assert from "node:assert/strict";
import {performances} from "./astra_songs/studies20.mjs";
import {followScore} from "../apps/web/src/studio/follower.js";
let correct=0,ambiguous=0,total=0;
for(const row of performances()){
  const t=followScore(row.notes);
  const hits=[];
  for(const e of row.events){
    const step=t.attack(e.keys,e.time);
    if(step?.choices){
      assert.equal(row.kind,"ambiguous");assert.equal(e.target,6);
      assert(step.choices.includes(6)&&step.choices.includes(0));
      assert.equal(t.position(),6);ambiguous++;break;
    }
    if(e.target==null){assert.equal(step,null);continue;}
    if(e.target>=6)hits.push(step?.index===e.target);
    if(step)assert(step.factor>=.72&&step.factor<=1.28);
  }
  if(row.kind!=="ambiguous"){
    total++;
    if(hits.length>=2&&hits[1]&&hits.slice(2).every(Boolean))correct++;
  }
}
console.log({correct,total,ambiguous});
assert.equal(ambiguous,6);assert(correct/total>=.9);
