import {holdout24} from "../../tools/astra_songs/studies24.mjs";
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
// Keep the experimental source out of the application. Only assemble it here in DEV.
const original=readFileSync(new URL("../../apps/web/src/studio/song-form.js",import.meta.url),"utf8");
const source=original.replace("    const fit=contrast+(closing?.08:.32)*Number(k%4===0)","    // After a pickup, the four-bar grid is a weak guide to the internal\n    // boundary of an uneven repeat. Favour a downbeat return to the opening\n    // harmony on both passes when neither ending has been varied.\n    const pickup=i>0&&patterns[i-1].pulses.length===1&&patterns[i-1].pulses[0][0]>0;\n    const returns=p=>patterns[p].root!=null&&patterns[p+k].root===patterns[p].root&&\n      patterns[p+k-1].root!==patterns[p].root&&patterns[p+k].pulses[0]?.[0]===0;\n    const cadence=pickup&&!ending&&n%4!==0&&returns(i)&&returns(j);\n    const fit=contrast+.55*Number(cadence)+(closing?.08:.32)*Number(k%4===0)");
assert.notEqual(source,original);
const candidate=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const collection=[...pieces,...pieces19,...pieces20,...pieces21,...pieces22,...reserve22];
const old=metrics(checkForms(collection,candidate.detectForm));
const prior=metrics(holdout23(candidate.detectForm));
const baseline=JSON.parse(readFileSync(new URL("./baseline.json",import.meta.url),"utf8"));
const fresh=holdout24(candidate.detectForm);
assert.deepEqual(fresh.map(t=>[t.id,t.truth]),baseline.map(t=>[t.id,t.truth]));
const before=metrics(baseline),now=metrics(fresh);
console.log({old,prior,before,now});
const passes=old.hit===84&&old.exact>=82&&old.extra===0&&prior.exact===20&&!prior.extra&&
  !now.extra&&now.hit>=before.hit&&now.exact>=.9*now.expected;
console.log(passes?"Candidate eligible":"DEV only. Release uses 2.3 detector.");
const shipped=metrics(checkForms(collection));
assert.deepEqual(holdout24(detectForm),baseline);
assert(shipped.hit===84&&shipped.exact>=80&&shipped.extra===0);
assert(metrics(holdout23(detectForm)).exact===20);
if(process.argv.includes("--promote"))assert(passes,"Candidate has not passed the release criteria");
