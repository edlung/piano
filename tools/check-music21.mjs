import {pieces} from "./astra_songs/studies18.mjs";
import {pieces19} from "./astra_songs/studies19.mjs";
import {pieces20} from "./astra_songs/studies20.mjs";
import {pieces21,takes21} from "./astra_songs/studies21.mjs";
import {checkForms} from "./astra_songs/form18.mjs";
import {followScore} from "../apps/web/src/studio/follower.js";
import assert from "node:assert/strict";

for(const [version,list] of [["1.8",pieces],["1.9",pieces19],["2.0",pieces20],["2.1",pieces21]]){
  for(const {id,hits,expected,extra,truth,matches} of checkForms(list)){
    console.log([version,id,hits,expected,extra,JSON.stringify(truth),JSON.stringify(matches)].join("\t"));
  }
}
let ok=0,total=0,wait=0,unsafe=0;
for(const {name,kind,events,notes} of takes21()){
  let valid=true;
  const f=followScore(notes);
  for(const {pitch,time,expected} of events){
    const pos=f.position();
    const step=f.attack([pitch],time);
    if(kind==="ambiguous"&&expected===6){
      if(step?.choices?.includes(6)&&step.choices.includes(0)&&pos===6&&f.position()===6)wait++;
      else unsafe++;
      break;
    }
    if(expected===null?step!==null||f.position()!==pos:step?.index!==expected)valid=false;
  }
  if(kind!=="ambiguous"){
    total++;if(valid&&f.position()===notes.length)ok++;else console.log("off",name);
  }
}
console.log({ok,total,wait,unsafe});
if(!process.argv.includes("--baseline")){
  assert.equal(wait,6);assert.equal(unsafe,0);assert(ok/total>=.95);
}
