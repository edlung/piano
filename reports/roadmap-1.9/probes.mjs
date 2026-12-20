// Run from the repository root with node reports/roadmap-1.9/probes.mjs.
// Observations, not acceptance assertions about a future release.
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {composer,mapScore} from "../../apps/web/src/studio/piano-score.js";
import {propose,applyEdits} from "../../apps/web/src/studio/piano-edits.js";
import {lessonPlan} from "../../apps/web/src/studio/phrase-course.js";
import {mergeBooks} from "../../apps/web/src/studio/book-merge.js";
import {assessStep} from "../../apps/web/src/studio/journey-plan.js";
import {boundaries} from "../../apps/web/src/studio/passages.js";

const map=createTimeMap({tempoEvents:[{beat:0,bpm:158}]});
const bars=Array.from({length:8},(_,i)=>({a:i*4,b:i*4+4,i}));
const notes=bars.flatMap(({a})=>[48,72].map(pitch=>({
  id:a+"-"+pitch,pitch,hand:pitch===48?"left":"right",velocity:90,startBeat:a,durationBeats:1,
})));
const score=mapScore({song:{},timeMap:map,barCount:()=>bars.length,allNotes:()=>notes,
  beatAtBarIndex:i=>4*i,barIndexAtBeat:b=>Math.floor(b/4)});
const work=composer(score,1,9);
while(!work.advance()){}
const version={...work.result(),revision:1};
const settings={mode:"local",level:1,span:9,config:{tempo:100},courses:[],first:0,last:1};
const id="1-9";
const base={...settings,source:"study",format:1,variants:[{id,edits:[],dismissed:[]}]};
function quieter(first){
  const selection={first,last:first,hand:"left"};
  const changes=propose(score,version,selection,"Тише");
  const edited=applyEdits(score,version,selection,changes);
  return {edited,book:{...base,variants:[{id,edits:[{selection,changes}],dismissed:[]}]}};
}
const a=quieter(0),b=quieter(7);
const key=(v,last)=>lessonPlan({...settings,last},v,bars,id).key;
console.log("Unchanged phrase 1–2 after editing 8",key(version,1)===key(b.edited,1));
console.log("Unchanged full score key",key(version,7)===key(b.edited,7));
console.log("Merge separate bars 1 and 8",!!mergeBooks(base,a.book,b.book),!!mergeBooks(base,b.book,a.book));
console.log("Merge edit and selection",!!mergeBooks(base,a.book,{...base,first:3,last:4}));
const task={first:0,split:2,last:3,tempo:100,stage:"bridge"};
const strict=boundaries(version.notes.slice(0,8),n=>Math.floor(n/4)).some(p=>p.bar===task.split-1);
const result={expected:8,hits:7,accuracy:88,extras:0,insight:{mode:"practice",hand:"both",transitions:[]}};
console.log("Timing pair across written rest",strict);
console.log("7/8 after rest, transition credited",assessStep(task,result,100,false,strict).passed);
