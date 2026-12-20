// DEV only. The confidence decision sees music and 2.6 guesses, never truth labels.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {detectForm,features} from "../../apps/web/src/studio/song-form.js";
import {checkForms} from "../../tools/astra_songs/form18.mjs";
import {pieces} from "../../tools/astra_songs/studies18.mjs";
import {pieces19} from "../../tools/astra_songs/studies19.mjs";
import {pieces20} from "../../tools/astra_songs/studies20.mjs";
import {pieces21} from "../../tools/astra_songs/studies21.mjs";
import {pieces22} from "../../tools/astra_songs/studies22.mjs";
import {reserve22} from "../../tools/astra_songs/reserve22.mjs";
import {holdout23} from "../../tools/astra_songs/studies23.mjs";
import {holdout24} from "../../tools/astra_songs/studies24.mjs";
import {holdout25} from "../../tools/astra_songs/studies25.mjs";
import {holdout26} from "../../tools/astra_songs/studies26.mjs";
import {holdout27} from "../../tools/astra_songs/studies27.mjs";

const archive=detect=>checkForms([...pieces,...pieces19,...pieces20,...pieces21,...pieces22,...reserve22],detect);
function tryCut(score,policy){
  const found=detectForm(score).map(b=>({...b}));
  const bars=score.bars.map(features);
  // A harmonic change at just one of the two plausible downbeats in BOTH repeats.
  // The recommendation to listen is independent of the guess of the better cut.
  function arrival(a){
    const root=i=>bars[i]?.root;
    const change=k=>root(a+k)!=null&&root(a+k-1)!=null&&root(a+k)!==root(a+k-1);
    return change(3)===change(4)?null:change(3)?3:4;
  }
  for(const [i,p] of found.entries()){
    const [q,r,s]=found.slice(i+1,i+4);
    if(!p.theme||!s||!q.theme||p.theme!==r.theme||q.theme!==s.theme||p.theme===q.theme||
       q.first!==p.last+1||r.first!==p.first+7||s.first!==r.last+1||q.last!==r.first-1||
       s.last!==r.first+6||![3,4].includes(q.first-p.first)||s.first-r.first!==q.first-p.first)continue;
    const cut=arrival(p.first),prompt=cut&&arrival(r.first)===cut;
    if(policy!=="all"&&!prompt)continue;
    const n=policy==="detect"?cut:7-(q.first-p.first);
    p.last=p.first+n-1;q.first=p.last+1;
    r.last=r.first+n-1;s.first=r.last+1;
  }
  return found;
}
function metrics(rows){
  let total=0,exact=0,hit=0,extra=0;
  for(const {truth,matches} of rows){
    const left=matches.slice(),pending=[];
    for(const pair of truth){
      total++;
      const i=left.findIndex(m=>String(m)===String(pair));
      if(i===-1)pending.push(pair);
      else{exact++;hit++;left.splice(i,1);}
    }
    for(const [a,b] of pending){
      const i=left.findIndex(([x,y])=>Math.abs(x-a)<=1&&Math.abs(y-b)<=1);
      if(i>=0){hit++;left.splice(i,1);}
    }
    extra+=left.length;
  }
  return {total,exact,hit,extra};
}
function listen(group,base){
  const trial=group(s=>tryCut(s,"offer")),all=group(s=>tryCut(s,"all"));
  let possible=0,offered=0,fixes=0;
  for(const [i,row] of base.entries()){
    if(String(row.matches)!==String(row.truth)&&String(all[i].matches)===String(row.truth))possible++;
    if(String(row.matches)===String(trial[i].matches))continue;
    offered++;
    if(String(trial[i].matches)===String(row.truth))fixes++;
  }
  return {possible,offered,fixes,unnecessary:offered-fixes};
}
let promote=true,suggest=true;
for(const [group,threshold] of [[archive,82],[holdout23,20],[holdout24,20],[holdout25,20],[holdout26,22],[holdout27,null]]){
  const base=group(detectForm),a=metrics(base),b=metrics(group(s=>tryCut(s,"detect")));
  const need=threshold??Math.ceil(.9*a.total);
  promote&&=b.exact>=need&&b.hit===a.total&&!b.extra;
  console.log(group.name,JSON.stringify({base:a,candidate:b,need}));
  if(group===holdout26||group===holdout27){
    const file=group===holdout26?"../roadmap-2.6/baseline.json":"./baseline.json";
    assert.deepEqual(base,JSON.parse(readFileSync(new URL(file,import.meta.url),"utf8")));
    const q=listen(group,base);
    console.log(group.name,"auditions",JSON.stringify(q));
    suggest&&=group===holdout26?q.fixes===2&&q.unnecessary<=2:
      q.possible>=10&&q.fixes*2>=q.offered&&q.fixes*5>=q.possible*4;
  }
}
console.log({promote,suggest});
if(process.argv.includes("--promote"))assert(promote&&suggest);
