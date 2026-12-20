// Two 16-note lines. Same first error and number of misses, different re-entry.
import {stageResult} from "../../apps/web/src/studio/stage-play.js";
import {createEvaluationSession,judgeNoteOn} from "../../apps/web/src/live-evaluator.js";
const notes=Array.from({length:16},(_,i)=>({
  id:i+1,pitch:60+i%7,hand:"right",startBeat:i,durationBeats:.8,velocity:80,
}));
const score={notes,start:0,end:16,tempo:100,reading:false,entries:[],
  tempoEvents:[{beat:0,bpm:80}],meterEvents:[{beat:0,numerator:4,denominator:4}]};
const summaries=[];
for(const skips of [[5,6],[5,7]]){
  const session=createEvaluationSession();
  for(const n of notes)if(!skips.includes(n.id)){
    judgeNoteOn(session,notes,{pitch:n.pitch,beat:n.startBeat});
  }
  const result=stageResult(score,session,true);
  const first=notes.find(n=>n.id>skips[0]&&!skips.includes(n.id));
  console.log(JSON.stringify({skips,next:first.id,missedBeats:first.id-skips[0],result}));
  summaries.push(JSON.stringify(result));
}
console.log("Equal stageResult",summaries[0]===summaries[1]);
