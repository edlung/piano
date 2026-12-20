// Test stronger boundary evidence in isolation against the precommitted control.
import {holdout26} from "../../tools/astra_songs/studies26.mjs";
import {holdout25} from "../../tools/astra_songs/studies25.mjs";
import {alternativeLengths} from "../../apps/web/src/studio/phrase-alternatives.js";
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
const source=original.replace("    const fit=contrast+",`
    // Listen for a pause before a new phrase, resolution to the opening harmony,
    // and a new attack on the first beat after a pickup. Require both cycles.
    const pickup=i>0&&patterns[i-1].pulses.length===1&&patterns[i-1].pulses[0][0]>0;
    function evidence(p){
      const next=patterns[p+k],prev=patterns[p+k-1];
      const rest=!prev.pulses.length||prev.pulses.at(-1)[0]<10;
      const tonic=patterns[p].root!=null&&next.root===patterns[p].root&&prev.root!==next.root;
      const down=next.pulses[0]?.[0]===0;
      const breath=down&&prev.pulses.length&&prev.pulses.at(-1)[0]<=12;
      return (tonic&&down?(pickup?.55:.25):0)+(rest?.36:0)+(breath?.16:0)+(tonic&&down&&rest?.16:0);
    }
    const bonus=!ending&&n%4!==0?Math.min(evidence(i),evidence(j)):0;
    const fit=contrast+bonus+`);
assert.notEqual(source,original);
const candidate=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const collection=[...pieces,...pieces19,...pieces20,...pieces21,...pieces22,...reserve22];
const old=metrics(checkForms(collection,candidate.detectForm));
const prior=metrics(holdout23(candidate.detectForm));
const base24=JSON.parse(readFileSync(new URL("../roadmap-2.4/baseline.json",import.meta.url),"utf8"));
const base25=JSON.parse(readFileSync(new URL("../roadmap-2.5/baseline.json",import.meta.url),"utf8"));
const group24=metrics(holdout24(candidate.detectForm));
const fresh=holdout25(candidate.detectForm);
assert.deepEqual(fresh.map(x=>[x.id,x.truth]),base25.map(x=>[x.id,x.truth]));
assert.deepEqual(holdout25(detectForm),base25);
assert.deepEqual(holdout24(detectForm),base24);
const ambiguous=base24.filter(row=>String(row.truth)!==String(row.matches));
assert.equal(ambiguous.length,3);
for(const row of ambiguous){
  const [start,,n]=row.matches[0];
  assert( alternativeLengths(start,start+n-1,start+6).includes(row.truth[0][2]));
}
const before=metrics(base25),now=metrics(fresh);
const shipped=metrics(checkForms(collection));
console.log({shipped,old,prior,group24,before,now});
const baseline=JSON.parse(readFileSync(new URL("./baseline.json",import.meta.url),"utf8"));
assert.deepEqual(holdout26(detectForm),baseline);
const result=holdout26(candidate.detectForm);
const control=metrics(baseline),experiment=metrics(result);
function choices(data){
  let offered=0,correct=0,extra=0;
  for(const row of data){
    const variants=[row.matches];
    for(const [a,b,n] of row.matches){
      if(b-a!==7||!row.matches.some(m=>m[0]===a+n&&m[1]===b+n&&m[2]+n===7))continue;
      const other=alternativeLengths(a,a+n-1,a+6).find(m=>m!==n);
      if(other)variants.push([[a,b,other],[a+other,b+other,7-other]]);
    }
    if(variants.length>1){
      offered++;
      if(!variants.slice(1).some(v=>String(v)===String(row.truth)))extra++;
    }
    correct+=Math.max(...variants.map(matches=>metrics([{truth:row.truth,matches}]).exact));
  }
  return {offered,correct,extra};
}
console.log({control,experiment,currentOptions:choices(baseline),candidateOptions:choices(result)});
const passes=experiment.exact>=.9*experiment.expected&&experiment.hit>=control.hit&&!experiment.extra&&old.hit===84&&old.exact>=82&&!old.extra&&prior.exact===20&&!prior.extra&&
  group24.exact>=20&&group24.hit===22&&!group24.extra&&!now.extra&&now.hit>=before.hit&&now.exact>=20;
console.log(passes?"Candidate eligible":"Candidate remains in DEV");
if(process.argv.includes("--promote"))assert(passes,"Release criteria not met");
