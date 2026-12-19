// Offline audit and private exports using the actual editor's four variants.
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {timelineTrackToSong} from "../../apps/web/src/audio-import.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {astraScores,astraWork} from "../../apps/web/src/studio/astra-score.js";
import {playability,handsFor} from "../../apps/web/src/studio/piano-score.js";
import {exportScore} from "../../apps/web/src/studio/musicxml.js";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";
import {reviewScore} from "../../apps/web/src/studio/score-review.js";
import {parseMidi} from "../../apps/web/src/midi.js";

function audit(doc,score,mode,dest,local){
  const {song,timeMap:map}=doc;
  const work=astraWork(score,1,9);
  while(!work.advance()){}
  const version=work.result();
  const {notes,skipped,localLeft}=version;
  const check=reviewScore(score,version,local);
  const marked=new Set(check.map(e=>e.i)).size;
  const {leftHand,rightHand}=handsFor(notes);
  assert(leftHand.length&&rightHand.length&&!localLeft);
  const errors=playability(notes,map,1,9).errors.length;
  assert.equal(errors,0);
  const midi=writeArrangementMidi(song,{leftHand,rightHand});
  const read=parseMidi(midi.buffer,"audit",{exactTempo:true});
  const remaining=[...read.notes];
  for(const n of notes){
    const i=remaining.findIndex(m=>m.pitch===n.pitch&&m.channel===Number(n.hand==="left")&&
      Math.abs(m.startBeat-n.startBeat)<=1/480&&Math.abs(m.endTick/480-n.startBeat-n.durationBeats)<=2/480);
    assert(i>=0,"MIDI mismatch for "+mode);
    remaining.splice(i,1);
  }
  assert(!remaining.length);
  writeFileSync(join(dest,mode+".mid"),midi);
  const xml=exportScore({...doc,notesIn:(a,b)=>notes.filter(n=>n.startBeat<b&&n.startBeat+n.durationBeats>a)});
  writeFileSync(join(dest,mode+".musicxml"),xml);
  const ms=b=>Math.round(1000*map.beatToSeconds(b));
  const events=notes.map(n=>[n.pitch,ms(n.startBeat),ms(n.startBeat+n.durationBeats)-ms(n.startBeat),
    Number(n.hand==="right"),n.velocity??72]);
  return {notes:events,errors,marked,left:leftHand.length,right:rightHand.length,skipped:skipped.length,
    first:events[0][1],last:Math.max(...events.map(e=>e[1]+e[2]))};
}

const root=process.argv[2];
const report=[];
for(const file of readdirSync(join(root,"results")).filter(f=>f.endsWith(".json")).sort()){
  const id=file.slice(0,-5);
  const dest=join(root,"listening",id);
  mkdirSync(dest,{recursive:true});
  const song=timelineTrackToSong(JSON.parse(readFileSync(join(root,"results",file),"utf8")).timelineTrack);
  const map=createTimeMap(song);
  const doc={song,timeMap:map,barCount:()=>map.barCount(song.durationBeats),beatAtBarIndex:i=>map.beatAtBar(i),
    barIndexAtBeat:b=>map.barAtBeat(b).bar,allNotes:()=>song.notes};
  const arrangements={};
  const scores=astraScores(doc);
  for(const [mode,score] of Object.entries(scores))arrangements[mode]=audit(doc,score,mode,dest,scores.local);
  const {events,windows,localWindows,gaps,removed,left}=song.analysis.astra;
  const duration=Math.round(1000*song.analysis.duration);
  const right=mode=>arrangements[mode].notes.filter(n=>n[3]);
  assert.deepEqual(right("studio"),right("vision"));
  const {notes,...counts}=arrangements.studio;
  const coverage=Array.from({length:windows},(_,i)=>notes.some(n=>n[1]>=Math.round(i*duration/windows)&&
    n[1]<Math.round((i+1)*duration/windows))).filter(Boolean).length;
  console.log(id,JSON.stringify({duration,local:song.notes.length,heard:events.length,windows,localWindows,
    gaps,removed,proposed:left.length,...counts,coverage}));
  if(arrangements.hybrid)console.log(id+" hybrid",JSON.stringify({...arrangements.hybrid,notes:undefined,
    gaps:scores.hybrid.review.length}));
  report.push({id,name:song.title,duration,arrangements,windows,
    missing:scores.hybrid?.review.length??0,moved:scores.hybrid?.moved??0});
}
writeFileSync(join(root,"performances.json"),JSON.stringify(report));
