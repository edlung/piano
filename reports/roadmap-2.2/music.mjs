// Diagnostic examples for v2.1.0, without databases, keys or network requests.
import {readFileSync} from "node:fs";
import {targetFor,judgeControl,recordControl} from "../../apps/web/src/studio/performance-goal.js";
import {pendingEntry,nextDrill,betterDrill} from "../../apps/web/src/studio/entry-focus.js";
import {mergeBooks} from "../../apps/web/src/studio/book-merge.js";
import {followScore,groupsFor} from "../../apps/web/src/studio/follower.js";
import {playability} from "../../apps/web/src/studio/piano-score.js";
import {reach} from "../../apps/web/src/studio/arrangement-trial.js";

function entries(){
  const goal={chosen:true,entries:[2,5],reading:true};
  const control={full:"p",source:"s",mode:"local",level:1,span:9,tempo:100};
  const target=targetFor(goal,control,10);
  const reference=Array.from({length:10},(_,bar)=>[48,72].map((pitch,i)=>({
    id:bar*2+i,beat:bar*4,pitch,hand:i?"right":"left",bar
  }))).flat();
  const notes=reference.filter(n=>n.id!==5&&n.id!==10).map(n=>({expectedId:n.id,delta:0}));
  const review={mode:"practice",hand:"both",reference,notes};
  const take=judgeControl({complete:true,target:100,qualified:true},review,target);
  const result={hits:18,expected:20,accuracy:90,extras:0,insight:{mode:"practice",hand:"both",rhythm:100}};
  const day="2026-12-20";
  const plan=recordControl({goal,control},take,result,day,1,"one");
  const start=pendingEntry(plan,day);
  for(let i=1;i<=3;i++)plan.drill=nextDrill(plan.drill,pendingEntry(plan,day),true,day,10+i);
  const tomorrow=plan.drill.due;
  plan.drill=nextDrill(plan.drill,pendingEntry(plan,tomorrow),true,tomorrow,20);
  const left=pendingEntry(plan,tomorrow);
  console.log("missed bars",take.missed.map(t=>t+1),"first",start.bar+1,
    "after first drill",left?left.bar+1:null);
  const old=nextDrill(null,start,true,day,100);
  const newer=nextDrill(old,{...start,wins:1},false,day,200);
  const a={format:1,source:"s",level:1,config:{tempo:100},practice20:{...plan,drill:old}};
  const b={...a,practice20:{...plan,drill:newer}};
  const c={...a,practice20:{...plan,drill:undefined}};
  console.log("independent branches with different drill snapshots",
    [mergeBooks(c,a,b),mergeBooks(c,b,a)].map(x=>x?.practice20?.drill?.wins));
  console.log("consecutive wins before and after miss",old.wins,newer.wins,
    "merged in both orders",betterDrill(old,newer,plan.results).wins,betterDrill(newer,old,plan.results).wins);
}
function programs(){
  const refs=[{title:"Luna",remote:"s",docId:"s",edition:"p",tempo:100,reading:true}];
  const ref=JSON.stringify(refs);
  const base={format:1,source:"s",mode:"local",level:1,span:9,config:{tempo:100},variants:[],
    practice20:{program:{refs,history:[],at:0}}};
  const run=at=>({...base,practice20:{program:{refs,at,history:[{line:ref,at,rows:[
    {title:"Luna",complete:true,hits:6,expected:6,accuracy:100}
  ]}]}}});
  const a=run(10),b=run(20);
  const count=row=>row===false?"conflict":row.practice20.program.history.length;
  console.log("same order, different runs",count(mergeBooks(base,a,b)),count(mergeBooks(base,b,a)),
    "repeat delivery",count(mergeBooks(base,a,a)));
}
function duet(){
  for(const gap of [1,.50,.30,.25,.20,.16]){
    const rows=[{pitch:60,startBeat:0},{pitch:64,startBeat:0},{pitch:64,startBeat:gap}];
    const positions=[];
    for(const roll of [.06,.09,.12]){
      const tracker=followScore(groupsFor(rows,t=>t));
      tracker.attack([60],0);tracker.attack([64],roll);
      positions.push(tracker.position());
    }
    console.log("E4 due in",Math.round(gap*1000),"ms, positions at 60/90/120 ms",positions);
  }
}
function studio(){
  const rows=readFileSync("reports/roadmap-2.1/forms.tsv","utf8").trim().split("\n").slice(1);
  const total=[0,0,0,0],off=[];
  for(const row of rows){
    const fields=row.split("\t"),truth=JSON.parse(fields[7]),found=JSON.parse(fields[9]);
    total[0]+=truth.length;total[1]+=Number(fields[4]);
    for(const [i,j,n] of truth){
      if(found.some(([a,b])=>a===i&&b===j))total[2]++;
      if(found.some(([a,b,l])=>a===i&&b===j&&l===n))total[3]++;
      else off.push(fields[1]);
    }
  }
  console.log("expected, tolerance, exact starts, exact starts and length",total,"affected",[...new Set(off)]);
  const notes=[{pitch:48,startBeat:0,durationBeats:3},{pitch:62,startBeat:1,durationBeats:1}];
  const line=notes.map((n,i)=>({...n,hand:"left",id:String(i),velocity:80}));
  const {errors}=playability(line,{beatToSeconds:beat=>beat/2},2,9);
  console.log("left hand C3 held under D4, onset statistics",reach(line),"checks",errors.map(e=>e.reason));
}
entries();programs();duet();studio();
