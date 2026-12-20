// Synthetic summaries applied to the real 2.5 lesson selector. No audio or profiles.
import {EXAMPLES} from "../../apps/web/src/examples.js";
import {parseMidi} from "../../apps/web/src/midi.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {sections} from "../../apps/web/src/studio/keyboard-route.js";
import {transitions} from "../../apps/web/src/studio/fragment-joins.js";
import {unfinished} from "../../apps/web/src/studio/fragment-home.js";
import {fragmentStats} from "../../apps/web/src/studio/fragment-week.js";
import {followUp} from "../../apps/web/src/studio/recital-week.js";
import {reference} from "../../apps/web/src/studio/programme-events.js";

const today="2026-12-21",oneDay=86400000;
const t=Date.parse("2026-12-20T12:00Z");
const screen={desk:{kit:{connected:false}}};
const midi={desk:{kit:{connected:true}}};
function fixture(id){
  const bytes=EXAMPLES.find(e=>e.id===id).createMidi();
  const score=parseMidi(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  for(const note of score.notes)note.hand=note.trackRole==="bass"?"left":"right";
  const map=createTimeMap(score);
  const end=Math.max(...score.notes.map(n=>n.startBeat+n.durationBeats));
  Object.assign(score,{tempo:100,reading:false,entries:[],start:0,end,seconds:map.beatToSeconds(end)});
  const piece={docId:crypto.randomUUID(),title:id,remote:null,edition:"a",score};
  const {docId,edition,tempo,reading}=reference(piece);
  const parts=sections(score),links=transitions(score,parts);
  const fragments=[];
  for(const part of [...parts,...links]){
    const {first,last,hand,bridge}=part;
    const previous=fragments.at(-1);
    fragments.push({uid:crypto.randomUUID(),ref:{docId,edition,tempo,reading},kind:"win",
      at:t+fragments.length+1,day:"2026-12-20",index:(fragments.length+1)%parts.length,
      first,last,hand,bridge:!!bridge,tempo,hold:false,when:"",
      parents:bridge||!previous?[]:[previous.uid]});
  }
  const state={programId:crypto.randomUUID(),line:[piece],fragments,steps:[],history:[]};
  return {state,piece,parts,links};
}
function pick(p,app,budget=600){
  const next=unfinished(p,app,today,budget)[0];
  return !next?"-":next.full?"whole":next.part.bridge?"join":"part";
}
const demos=["scale-c","jacques","ode","twinkle","elise","clair"];
console.log("id | boundaries | can play both | screen | MIDI | completed elsewhere | waiting bars | join counters before and after plugging in MIDI");
for(const id of demos){
  const {state,piece,links}=fixture(id);
  const result=followUp(state,t+oneDay);
  const part=fragmentStats(result.results,state,screen);
  const connected=fragmentStats(result.results,state,midi);
  const full={id:crypto.randomUUID(),at:t+600000,rows:[{status:"full",ref:reference(piece),issues:[]}]};
  const other={programId:crypto.randomUUID(),line:[piece],history:[full],steps:[]};
  const after={...state,others:[other]};
  const checked=followUp(after,t+oneDay);
  console.log(id,new Set(links.map(j=>j.last)).size,links.filter(j=>j.hand==="both").length,
    pick(state,screen),pick(state,midi),pick(after,midi),result.trained,
    [part.joined,part.count],[connected.joined,connected.count], "checked elsewhere",checked.checked+"/"+checked.trained);
}

const {state,piece}=fixture("scale-c");
const duration=Math.ceil(piece.score.seconds+2.4);
console.log("scale-c budget, seconds",duration-1,pick(state,midi,duration-1),duration,pick(state,midi,duration));
const appointment={...state.fragments[0],uid:crypto.randomUUID(),kind:"book",at:t+90000,when:today,parents:[]};
const booked={...state,fragments:[...state.fragments,appointment]};
console.log("scheduled, no instrument",pick(booked,screen),"MIDI",pick(booked,midi));
const mistake={...state.fragments.at(-1),kind:"miss",uid:crypto.randomUUID(),at:t+120000};
console.log("most recent attempt at a join missed",pick({...state,fragments:[...state.fragments,mistake]},midi));
