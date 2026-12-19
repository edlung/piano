// Run the same local arranger, keyboard constraints and MIDI writer as the application.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { mapScore, composer, playability, handsFor } from "../../../apps/web/src/studio/piano-score.js";
import { writeArrangementMidi } from "../../../apps/web/src/midi-writer.js";
import { parseMidi } from "../../../apps/web/src/midi.js";
import { createTimeMap } from "../../../apps/web/src/musical-time.js";

const [, , path, dest] = process.argv;
const cases = JSON.parse(readFileSync(path, "utf8"));
mkdirSync(dest, { recursive:true });

function local(c, fromSheet) {
  const bpm = fromSheet ? c.bpm : c.local.tempo;
  const meter = fromSheet ? c.meter : 4;
  const spb = 60 / bpm, offset=fromSheet?200:0;
  const entries = fromSheet ? c.lead.map(([p,t,d])=>[p,t*spb*250,d*spb*250,"lead"]) : c.local.events;
  const notes = entries.map(([pitch,t,d,h],id)=>({
    id,pitch,velocity:h==="lead"?78:52,hand:h==="lead"?"right":"left",
    startBeat:t/1000/spb,durationBeats:d/1000/spb
  }));
  const harmony = fromSheet ? c.chords.map((name,index)=>({
    name,start:index*meter*spb,end:(index+1)*meter*spb
  })) : c.local.chords.map(([name,a,b])=>({name,start:a/1000,end:b/1000}));
  const end = fromSheet ? c.chords.length*meter : c.duration/1000/spb;
  const song={title:c.name,tempoEvents:[{beat:0,bpm}],timeSignature:{numerator:meter,denominator:4},
    durationBeats:end,analysis:{harmony}};
  const timeMap=createTimeMap(song);
  const doc={song,timeMap,barCount:()=>timeMap.barCount(end),beatAtBarIndex:i=>timeMap.beatAtBar(i),
    barIndexAtBeat:b=>timeMap.barAtBeat(b).bar,allNotes:()=>notes};
  const work=composer(mapScore(doc),1,9);
  while(!work.advance(8)){}
  return work.result().notes.map(n=>[
    n.pitch,offset+Math.round(n.startBeat*spb*1000),Math.round(n.durationBeats*spb*1000),
    Number(n.hand==="right"),n.velocity??70
  ]);
}

function validate(c,mode,events) {
  const sheet = mode==="sheet"||mode==="arrange";
  // Audio estimates have their own origin. Do not align to reference onsets.
  const offset = sheet?200:0;
  const clock = c.estimates.clock;
  const ear = mode==="ear_arrange";
  const bpm = sheet ? c.bpm : ((ear ? clock.bpm : c.local.tempo) || 120);
  const meter = sheet ? c.meter : (ear ? clock.beats || 4 : 4);
  const spb = 60/bpm;
  // An arrangement on the score grid keeps the exact fractional beats.
  // Rounding onsets and lengths to ms separately can create a false overlap.
  const notes = events.map(([pitch,t,d,h,velocity],id)=>{
    const grid=mode==="arrange"?c.grid[id]:null;
    const tick=ms=>Math.round((ms-offset)*.48/spb);
    // Quantize both endpoints on the very same clock. Two touching notes
    // must stay disjoint when the writer rounds lengths to whole ticks.
    return {id,pitch,startBeat:grid?grid[1]/4:tick(t)/480,
      durationBeats:grid?grid[2]/4:(tick(t+d)-tick(t))/480,hand:h?"right":"left",velocity};
  });
  const audit = playability(notes,{beatToSeconds:b=>b*spb},1,9);
  const reasons=audit.errors.map(e=>e.reason);
  if (!notes.some(n=>n.hand==="left")||!notes.some(n=>n.hand==="right"))reasons.push("Нужны две руки");
  if (events.some(n=>n[1]+n[2]>c.duration+1||n[1]<offset))reasons.push("Граница фразы");
  let file=null;
  if (!reasons.length) {
    const midi=writeArrangementMidi({tempoEvents:[{beat:0,bpm}],
      timeSignature:{numerator:meter,denominator:4}},handsFor(notes));
    const read=parseMidi(midi.buffer,"trial",{exactTempo:true});
    const remaining=[...read.notes];
    for (const n of notes) {
      const k=remaining.findIndex(m=>m.pitch===n.pitch&&m.channel===Number(n.hand==="left")&&
        Math.abs(m.startBeat-n.startBeat)<=1/480&&Math.abs(m.endTick/480-n.startBeat-n.durationBeats)<=2/480);
      if(k<0)throw Error("MIDI round trip "+mode+" "+c.i);
      remaining.splice(k,1);
    }
    if(remaining.length)throw Error("Spurious MIDI note");
    file=String(c.i+1).padStart(2,"0")+"-"+mode+".mid";
    writeFileSync(join(dest,file),midi);
  }
  return {notes:events,bpm,meter,errors:[...new Set(reasons)],file};
}
for(const c of cases){
  c.arrangements.sheet=local(c,true);
  if(c.local)c.arrangements.engine=local(c,false);
  for(const mode of ["vision","chart"]) {
    if(!c.sources[mode]?.length) continue;
    const measured={...c.local,events:c.sources[mode]};
    c.arrangements[mode+"_engine"]=local({...c,local:measured},false);
  }
  for(const [mode,events] of Object.entries(c.arrangements))c.arrangements[mode]=validate(c,mode,events);
}
writeFileSync(path,JSON.stringify(cases));
