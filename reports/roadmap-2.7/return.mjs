// Generated notes. No network or persistent state.
import {stageResult} from "../../apps/web/src/studio/stage-play.js";
import {createEvaluationSession,judgeNoteOn} from "../../apps/web/src/live-evaluator.js";
import {pendingWholes} from "../../apps/web/src/studio/recital-week.js";
import {exchange} from "../../apps/web/src/studio/programme-sync.js";
import {reference,combine,submission} from "../../apps/web/src/studio/programme-events.js";
import {packHistory,unpackHistory} from "../../apps/web/src/studio/programme-periods.js";

function play(groups,skip){
  const notes=[];
  for(const [beat,pitches] of groups.entries()){
    for(const pitch of pitches)notes.push({id:notes.length+1,startBeat:beat,pitch,
      velocity:80,durationBeats:.8,hand:pitch<60?"left":"right"});
  }
  const score={notes,start:0,end:groups.length,tempo:100,reading:false,entries:[],
    tempoEvents:[{beat:0,bpm:80}],meterEvents:[{beat:0,numerator:4,denominator:4}]};
  const session=createEvaluationSession();
  for(const n of notes)if(!skip(n))judgeNoteOn(session,notes,{pitch:n.pitch,beat:n.startBeat});
  return {score,result:stageResult(score,session,true)};
}

const chord=play([[60],[62],[60,64,67],[65],[67]],n=>[1,3].includes(n.startBeat));
const single=play([[60],[62],[64],[65],[67]],n=>n.startBeat===1);
const pair=play(Array.from({length:8},()=>[48,72]),n=>n.hand==="right"&&[2,3,4].includes(n.startBeat));
for(const [id,{result:r}] of Object.entries({chord,single,pair})){
  console.log(id,r.hits+"/"+r.expected,"issues",r.issues.length,"gap",r.flow?.missed,
    "stable",r.flow?.stable,"text",r.flow?.text);
}

const {score,result}=play(Array.from({length:16},(_,i)=>[60+i%7]),n=>[5,7].includes(n.id));
const item={title:"Test",remote:"a".repeat(32),docId:crypto.randomUUID(),edition:"a",score};
const ref=reference(item);
const state={name:"Test",programId:crypto.randomUUID(),line:[item],history:[
  {id:crypto.randomUUID(),at:Date.parse("2026-12-20T12:00Z"),rows:[{...result,ref}]}]};
const run=state.history[0],slot=0,bar=result.issues[0].bar;
const key=run.id+"/"+slot+"/"+bar;
const day="2026-12-20",tomorrow="2026-12-21";
state.steps=[];
for(const [i,phase] of ["short1","short2","context"].entries()){
  state.steps.push({id:run.id,slot,bar,day,result:"win",at:run.at+i+1,attempt:crypto.randomUUID(),
    proof:{parent:state.steps.at(-1)?.attempt??null,phase,hand:"both",first:0,last:i<2?bar:bar+1,
      target:100,tempo:i<2?80:100,reading:false,due:null,assisted:false}});
}
state.bookings={[key]:tomorrow};
const file=JSON.parse(JSON.stringify(packHistory(state)));
const parsed=unpackHistory(file,{line:state.line,history:[]});
const restored={line:state.line,...parsed};
console.log("booked full runs before and after file import",
  pendingWholes(state,tomorrow).length,pendingWholes(restored,tomorrow).length);
// The shared 2.6 projection omits the new stream. Exercise a whole 2.7 exchange as well.
const reply=await exchange(async(_,opts)=>{
  const wire=JSON.parse(opts.body);
  return {items:[wire.item],fragments:{[state.programId]:wire.fragments},periods:{[state.programId]:{bookings:state.bookings}}};
},{},state,()=>true);
const synced=combine({history:[],steps:[]},reply.items[0]);
for(const [path,data] of Object.entries({local:state,projection26:submission(state),synced,restored:parsed})){
  const row=data.history[0].rows[0];
  console.log(path,row.hits+"/"+row.expected,"issues",row.issues.length,
    "first",row.flow?.first,"stable",row.flow?.stable);
}
