// Exercise the actual duet scheduler. Feed the scored attacks to its MIDI
// input and observe the requested Web Audio onset, with no device or network.
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {studies22} from "../../tools/astra_songs/studies22.mjs";

const ui=()=>({children:[],append(v){this.children.push(v);},setAttribute(){},focus(){},
  replaceChildren(){this.children=[];},isConnected:true});
globalThis.window=Object.assign(new EventTarget(),{setTimeout});
globalThis.document=Object.assign(new EventTarget(),{createElement:ui,hidden:false});
globalThis.localStorage={getItem(){return null;},setItem(){}};
async function measure(root){
  const {rehearsal}=await import(pathToFileURL(resolve(root,"apps/web/src/studio/rehearsal.js")));
  const offsets=[];
  let early=0,missed=0,unsafe=0;
  for(const row of studies22()){
    const box=ui(),planned=[];
    let clock=0,zero=0,dispose;
    const audio={resume(){},releaseVoices(){},playNote(){},
      context:{get currentTime(){return clock+(performance.now()-zero)/1000;}},
      scheduleNoteAt(pitch,{startTime}){planned.push([pitch-24,startTime]);}};
    const app={audio,doc:{documentId:"test",barIndexAtBeat:Math.floor,song:{},timeMap:{beatToSeconds:t=>t}},
      clock:{start(){},stop(){}},disposeWithPanel(fn){dispose=fn;}};
    const score={playable:true,end:row.notes.at(-1).at+.4,
      left:row.notes.map((n,i)=>({startBeat:n.at,pitch:24+i,durationBeats:.05,velocity:75})),
      right:row.notes.flatMap(n=>n.keys.map(pitch=>({startBeat:n.at,pitch,durationBeats:.05})))};
    rehearsal(box,app,()=>({score,hand:"right",speed:1,volume:70,preview:{stop(){}}}));
    await box.children[0].children[0].onclick();
    for(const event of row.events){
      if(event.up){app.midiRelease?.(event.pitch);continue;}
      clock=event.time;zero=performance.now();
      const count=planned.length;
      app.midiProbe(event.pitch,80);
      if(event.wait&&planned.length!==count)unsafe++;
    }
    for(const e of row.events.filter(e=>e.index!=null&&!e.wait)){
      const onset=planned.find(v=>v[0]===e.index)?.[1];
      if(onset==null){missed++;continue;}
      if(onset<e.time)early++;
      offsets.push((onset-e.time)*1000);
    }
    dispose();
  }
  offsets.sort((a,b)=>a-b);
  return {n:offsets.length,p95ms:+offsets[Math.ceil(.95*offsets.length)-1].toFixed(3),early,unsafe,missed};
}
const before=process.argv[2]?await measure(process.argv[2]):null;
const after=await measure(".");
console.log({before,after});
assert.equal(after.early+after.unsafe+after.missed,0);
if(before)assert(after.p95ms-before.p95ms<30);
