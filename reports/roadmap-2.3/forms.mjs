import {readFileSync} from "node:fs";
import {detectForm} from "../../apps/web/src/studio/song-form.js";
import {holdout23} from "../../tools/astra_songs/studies23.mjs";
import {checkForms} from "../../tools/astra_songs/form18.mjs";
import {pieces} from "../../tools/astra_songs/studies18.mjs";
import {pieces19} from "../../tools/astra_songs/studies19.mjs";
import {pieces20} from "../../tools/astra_songs/studies20.mjs";
import {pieces21} from "../../tools/astra_songs/studies21.mjs";
import {pieces22} from "../../tools/astra_songs/studies22.mjs";
import {reserve22} from "../../tools/astra_songs/reserve22.mjs";
import assert from "node:assert/strict";

function metrics(list){
  let expected=0,hit=0,extra=0,exact=0;
  for(const {truth,matches} of list){
    expected+=truth.length;
    const left=matches.slice();
    const pending=[];
    for(const pair of truth){
      const n=left.findIndex(m=>String(m)===String(pair));
      if(n<0)pending.push(pair);
      else{exact++;hit++;left.splice(n,1);}
    }
    for(const [i,j] of pending){
      const n=left.findIndex(([a,b])=>Math.abs(a-i)<=1&&Math.abs(b-j)<=1);
      if(n>=0){hit++;left.splice(n,1);}
    }
    extra+=left.length;
  }
  return {expected,hit,extra,exact};
}
const old=metrics(checkForms([...pieces,...pieces19,...pieces20,...pieces21,...pieces22,...reserve22]));
const baseline=JSON.parse(readFileSync(new URL("./baseline.json",import.meta.url),"utf8"));
const fresh=holdout23(detectForm);
assert.deepEqual(fresh.map(t=>t.truth),baseline.map(t=>t.truth));
const before=metrics(baseline),now=metrics(fresh);
console.log({old,before,now});
assert(old.hit===84&&old.exact>=78&&old.extra===0);
assert(!now.extra&&now.hit>=before.hit&&now.exact>=.9*now.expected);
