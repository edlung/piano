import {followScore} from "../apps/web/src/studio/follower.js";
import {pieces22,studies22} from "./astra_songs/studies22.mjs";
import {checkForms} from "./astra_songs/form18.mjs";
import assert from "node:assert/strict";
const end=process.argv.includes("--all");
const forms=checkForms(pieces22.slice(0,end?12:8));
for(const row of forms)console.log("form",row.id,row.hits,row.expected,row.extra,JSON.stringify(row.truth),JSON.stringify(row.matches));
for(const holdout of end?[false,true]:[false]){
  let correct=0,total=0,ask=0,unsafe=0;
  const elapsed=[];
  for(const row of studies22().filter(r=>r.holdout===holdout)){
    const tracker=followScore(row.notes);
    let valid=true;
    for(const step of row.events){
      if(step.up){tracker.release?.(step.pitch);continue;}
      const pos=tracker.position(),t=performance.now();
      const got=tracker.attack([step.pitch],step.time);
      if(!step.wait)elapsed.push(performance.now()-t);
      if(step.wait){
        if(got?.choices?.includes(0)&&got.choices.includes(6)&&pos===6&&tracker.position()===6)ask++;
        else unsafe++;
      }else if(step.index==null?got||tracker.position()!==pos:got?.index!==step.index)valid=false;
    }
    if(!row.ambiguous){total++;if(valid&&tracker.position()===row.notes.length)correct++;
      else console.log("off",row.kind,row.seed);}
  }
  console.log(holdout?"holdout":"train",{total,correct,ask,unsafe,p95:elapsed.sort((a,b)=>a-b)[Math.ceil(elapsed.length*.95)-1]});
  if(!process.argv.includes("--baseline")){
    assert.equal(unsafe,0);assert(correct/total>=.95);
  }
}
