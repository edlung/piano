// Counts unique internal transitions where the 2.4 phone route starts a new part.
// No keyboard remapping during a phrase. A hand on its own is not both hands.
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {parseMidi} from "../../apps/web/src/midi.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {stageResult} from "../../apps/web/src/studio/stage-play.js";
import {createEvaluationSession,judgeNoteOn} from "../../apps/web/src/live-evaluator.js";
import {sections,sectionScore} from "../../apps/web/src/studio/keyboard-route.js";
import {layout} from "../../apps/web/src/studio/stage-keys.js";

const fits=notes=>layout({notes,reading:false}).ready;
const ids=["scale-c","jacques","ode","twinkle","elise","clair"];
console.log("piece notes parts full | transitions by start bar of next part (one-based)");
for(const id of ids){
  const m=EXAMPLES.find(e=>e.id===id).createMidi();
  const score=parseMidi(m.buffer.slice(m.byteOffset,m.byteOffset+m.byteLength));
  for(const n of score.notes)n.hand=n.trackRole==="bass"?"left":"right";
  const map=createTimeMap(score);
  const index=n=>map.barAtBeat(n.startBeat).bar;
  const route=sections(score);
  const starts=[...new Set(route.map(p=>p.first))].slice(1);
  const joins=starts.map(j=>{
    const pair=score.notes.filter(n=>[j-1,j].includes(index(n)));
    const spans=part=>part.some(n=>index(n)===j-1)&&part.some(n=>index(n)===j);
    if(!spans(pair))return [j+1,"silence"];
    if(fits(pair))return [j+1,"both"];
    const hands=["left","right"].filter(hand=>{
      const one=pair.filter(n=>n.hand===hand);
      return spans(one)&&fits(one);
    });
    const single=["left","right"].filter(hand=>{
      const one=pair.filter(n=>n.hand===hand);
      return one.length&&!spans(one)&&fits(one);
    });
    return [j+1,hands.join("+")||"none",...(single.length?["rest on one side: "+single.join("+")]:[])];
  });
  console.log(id,score.notes.length,route.length,fits(score.notes),JSON.stringify(joins));
}

// Replay the first drill at 60% without browser scheduling jitter. Compare to route.mjs.
const demo=EXAMPLES.find(e=>e.id==="scale-c").createMidi();
const song=parseMidi(demo.buffer.slice(demo.byteOffset,demo.byteOffset+demo.byteLength));
for(const [k,n] of song.notes.entries()){
  n.id=k+1;
  n.hand=n.trackRole==="bass"?"left":"right";
}
const map=createTimeMap(song);
song.end=Math.max(...song.notes.map(n=>n.startBeat+n.durationBeats));
const first=sectionScore({...song,entries:[],reading:false},sections(song)[0],60);
for(const ms of [0,180]){
  const session=createEvaluationSession();
  for(const n of first.notes.slice().sort((a,b)=>a.startBeat-b.startBeat)){
    const delta=n.pitch===64?ms*.6/1000:0;
    const beat=map.secondsToBeat(map.beatToSeconds(n.startBeat)+delta);
    judgeNoteOn(session,first.notes,{pitch:n.pitch,beat});
  }
  const {hits,extras,issues,timing}=stageResult(first,session,true);
  console.log("scale-c",ms+" ms",hits,extras,issues,timing);
}
