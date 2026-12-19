import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createTimeMap} from "../apps/web/src/musical-time.js";
import {timelineTrackToSong,prepareAudioImport} from "../apps/web/src/audio-import.js";
import {astraScores,astraWork} from "../apps/web/src/studio/astra-score.js";
import {handsFor,playability} from "../apps/web/src/studio/piano-score.js";
import {writeArrangementMidi} from "../apps/web/src/midi-writer.js";
import {parseMidi} from "../apps/web/src/midi.js";

function documentFor(song){
  const map=createTimeMap(song);
  return {song,timeMap:map,barCount:()=>map.barCount(song.durationBeats),
    beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar,allNotes:()=>song.notes};
}
function build(score,level=1,span=9,chunk=8){
  const work=astraWork(score,level,span);
  while(!work.advance(chunk))assert.throws(work.result);
  const version=work.result();
  assert.deepEqual(playability(version.notes,score.map,level,span).errors,[]);
  return version;
}
for(const id of ["pop","swing","waltz"]) {
  const file=new URL("../workers/astra/examples/"+id+"/score.json",import.meta.url);
  const song=timelineTrackToSong(JSON.parse(readFileSync(file,"utf8")).timelineTrack);
  const before=JSON.stringify(song);
  const {local,vision,studio}=astraScores(documentFor(song));
  assert.equal(local.notes.length,song.notes.length);
  for(const level of [0,1,2]){
    for(const span of [5,9,12]){
      const v=build(studio,level,span);
      assert.deepEqual(handsFor(v.notes).rightHand,handsFor(build(vision,level,span).notes).rightHand);
      assert(!v.localLeft);
      assert.deepEqual(v.notes,build(studio,level,span,3).notes);
      assert.equal(new Set(v.notes.map(n=>n.id)).size,v.notes.length);
      assert(v.notes.every(n=>n.startBeat+n.durationBeats<=song.durationBeats+1/480));
      const midi=writeArrangementMidi(song,handsFor(v.notes));
      const exported=parseMidi(midi.buffer,"study",{exactTempo:true});
      assert.equal(exported.notes.length,v.notes.length);
    }
  }
  assert.equal(JSON.stringify(song),before);
}

const meta={mode:"studio",events:[[56,250,220,"lead"],[68,2000,800,"lead"]],left:[[60,0,550,47],[43,700,340,64]],
  windows:2,localWindows:[],gaps:[[2000,4000]]};
const doc=documentFor({title:"Test",tempoEvents:[{beat:0,bpm:120},{beat:4,bpm:60}],
  timeSignature:{numerator:4,denominator:4},notes:[],durationBeats:8,analysis:{astra:meta}});
const scores=astraScores(doc);
const built=build(scores.studio);
assert.deepEqual(handsFor(built.notes).rightHand.map(n=>n.pitch),[56,68]);
assert(!built.notes.some(n=>n.pitch===60));
assert(built.notes.some(n=>n.hand==="left"&&n.startBeat>=4));
assert.equal(handsFor(built.notes).rightHand[1].durationBeats,.8);
meta.left=[[60,0,550,47]];
assert(build(astraScores(doc).studio).localLeft);
meta.left=[[100,0,50,55],[-1,0,35,4],[44,0,140,500],[44,-5,55,4]];
assert(!astraScores(doc).studio);
meta.localWindows=[0,1];
assert.deepEqual(Object.keys(astraScores(doc)),["local"]);
const input={url:"https://www.youtube.com/watch?v=01234567890",backend:"astra-studio-1-pulse-9-200"};
await assert.rejects(prepareAudioImport(input),/Подтвердите/);
await assert.rejects(prepareAudioImport({...input,astraConsent:true}),/Подтвердите/);
