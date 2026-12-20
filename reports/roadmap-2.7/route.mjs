// v2.6.0 fixtures. Feed one joint success at a time into the actual selectors.
// Each probe starts with a fresh programme and no wins on individual parts.
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {parseMidi} from "../../apps/web/src/midi.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {sections} from "../../apps/web/src/studio/keyboard-route.js";
import {transitions} from "../../apps/web/src/studio/fragment-joins.js";
import {phrases,together} from "../../apps/web/src/studio/continuity.js";
import {followUp} from "../../apps/web/src/studio/recital-week.js";
import {unfinished} from "../../apps/web/src/studio/fragment-home.js";
import {reference} from "../../apps/web/src/studio/programme-events.js";

const today="2026-12-21",yesterday="2026-12-20",t=Date.parse(yesterday+"T12:00Z");
const screen={desk:{kit:{connected:false}}},midi={desk:{kit:{connected:true}}};
const ids=["scale-c","jacques","ode","twinkle","elise","clair"];
function example(id){
  const bytes=EXAMPLES.find(e=>e.id===id).createMidi();
  const score=parseMidi(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  for(const n of score.notes)n.hand=n.trackRole==="bass"?"left":"right";
  const end=Math.max(...score.notes.map(n=>n.startBeat+n.durationBeats));
  Object.assign(score,{tempo:100,reading:false,entries:[],start:0,end,seconds:createTimeMap(score).beatToSeconds(end)});
  return {docId:crypto.randomUUID(),title:id,remote:null,edition:"a",score};
}
function success(item,part){
  const {docId,edition,tempo,reading}=reference(item);
  const {first,last,hand,bridge}=part;
  const start={uid:crypto.randomUUID(),ref:{docId,edition,tempo,reading},kind:"move",at:t,day:yesterday,
    first,last,hand,bridge:!!bridge,index:0,tempo,hold:false,when:"",parents:[]};
  const win={...start,kind:"win",uid:crypto.randomUUID(),at:t+1,parents:[start.uid]};
  return {programId:crypto.randomUUID(),line:[item],fragments:[start,win],steps:[],history:[]};
}

for(const id of ids){
  const item=example(id),score=item.score;
  const parts=sections(score),joins=transitions(score,parts),both=together(score,joins);
  let waiting=0,whole=0,sameDay=0,variants=0,disabled=0;
  for(const edge of both){
    const state=success(item,edge);
    // The win is recorded 1 ms after the start. Advance exactly 24 h from the win.
    const now=state.fragments[1].at+86400000;
    const week=followUp(state,now);
    waiting+=week.joints.filter(j=>j.waiting).length;
    if(unfinished(state,midi,today,600,now)[0]?.full)whole++;
    const run={id:crypto.randomUUID(),at:t+60000,rows:[{ref:reference(item),status:"full",issues:[]}]};
    const first=followUp({...state,history:[run]},now).joints[0];
    if(first?.run===run.at&&first.independent)sameDay++;
  }
  for(const j of joins)for(const p of phrases(score,j,screen)){
    variants++;
    if(!p.ready)disabled++;
  }
  console.log(id,JSON.stringify({parts:parts.length,joins:joins.length,edges:both.length,waiting,whole,sameDay,variants,disabled}));
}
