import assert from "node:assert/strict";
import {repairNote} from "../apps/web/src/studio/note-repair.js";
import {carryMelody} from "../apps/web/src/studio/piano-book.js";
import {applyEdits} from "../apps/web/src/studio/piano-edits.js";
import {example} from "../tools/astra_songs/phrases.mjs";
import {detectForm,restoreWindow,sameTheme} from "../apps/web/src/studio/song-form.js";
import {recommend} from "../apps/web/src/studio/recommend.js";
import {astraScores,astraWork} from "../apps/web/src/studio/astra-score.js";
import {colors,shapeVersion} from "../apps/web/src/studio/arranger-style.js";
import {playability} from "../apps/web/src/studio/piano-score.js";

const make=(id,pitch,startBeat,durationBeats=.5,hand="right")=>({id,pitch,hand,startBeat,durationBeats,velocity:70});
const notes=[make("a",66,0),make("b",64,1),make("c",62,3,2),make("d",69,5),make("e",66,8),make("l",42,0,2,"left")];
const bars=Array.from({length:3},(_,i)=>({a:i*4,b:i*4+4,i,notes:notes.filter(n=>Math.floor(n.startBeat/4)===i)}));
const score={notes,bars,map:{beatToSeconds:b=>b*.5}};
const initial={revision:1,notes,level:1,span:9};
const result=repairNote(score,initial,0,notes[0],"up",null,2);
assert.equal(result.notes.filter(n=>n.pitch===78).length,2);
assert(result.notes.includes(notes[5])&&result.notes.includes(notes[2])&&result.notes.includes(notes[3]));
assert.throws(()=>repairNote(score,initial,0,notes[2],"drop"));
assert.throws(()=>repairNote(score,initial,0,notes[0],"drop",null,1));
const trim=repairNote(score,initial,0,notes[0],"drop");
assert(!trim.notes.includes(notes[0]));
const quiet=repairNote(score,initial,0,notes[5],"drop");
const withoutFirst=repairNote(score,quiet,0,notes[0],"drop");
const carried=carryMelody(score,[initial,quiet,withoutFirst],initial);
assert.equal(carried.length,2);
assert.deepEqual(carried[1].notes,trim.notes);
const recovered=repairNote(score,trim,0,null,"restore",{notes:[make("f",71,2)]});
assert(recovered.notes.some(n=>n.pitch===71));
assert(recovered.notes.includes(notes[2])&&recovered.notes.includes(notes[5]));
assert.deepEqual(applyEdits(score,initial,result.edit.selection,result.edit.changes).notes,result.notes);
assert.deepEqual(restoreWindow({barCount:()=>5,timeMap:{secondsToBeat:t=>2*t},barIndexAtBeat:b=>Math.floor(b/4)},[2,6]),{first:1,last:2});
for(const id of ["pop","swing","waltz"]){
  const {song,studio}=example(id),map=studio.map;
  const scores=astraScores({song,timeMap:map,barCount:()=>map.barCount(song.durationBeats),
    beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar,allNotes:()=>song.notes});
  assert.equal(recommend(scores).mode,"hybrid");
  const parts=detectForm(scores.hybrid);
  for(const level of [0,1,2]){
    const w=astraWork(scores.hybrid,level,9);
    while(!w.advance()){}
    const original=w.result();
    for(const style of Object.keys(colors)){
      for(const left of [5,12]){
        const rendered=shapeVersion(scores.hybrid,original,{style,left,density:1},parts);
        assert.deepEqual(rendered.notes.filter(n=>n.hand==="right"),original.notes.filter(n=>n.hand==="right"));
        assert.deepEqual(playability(rendered.notes,map,level,9,false,left).errors,[]);
        assert(rendered.notes.some(n=>n.hand==="left"));
      }
    }
  }
}
assert.deepEqual(sameTheme([{first:0,last:3,theme:"A"},{first:8,last:11,theme:"A"}],2,3),[{first:10,last:11}]);
console.log("1.7 · reviewed notes, repeated phrases, 126 hand and accompaniment combinations OK");
