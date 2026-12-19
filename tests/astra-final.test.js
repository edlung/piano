import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {example} from "../tools/astra_songs/phrases.mjs";
import {alignOnsets} from "../apps/web/src/studio/onset-match.js";
import {describePhrase} from "../apps/web/src/studio/phrase-plan.js";
import {renderPlan,template} from "../apps/web/src/studio/phrase-edit.js";
import {applyEdits} from "../apps/web/src/studio/piano-edits.js";
import {playability} from "../apps/web/src/studio/piano-score.js";
import {reviewScore} from "../apps/web/src/studio/score-review.js";
import {videoQuote} from "../apps/web/src/studio/video-import.js";

const map={beatToSeconds:b=>b*.5};
const note=(pitch,startBeat,hand="right",durationBeats=.4)=>({pitch,startBeat,hand,durationBeats});
const events=[note(60,0),note(60,.22),note(60,.70),note(63,1)];
const shifted=alignOnsets(events,[note(60,.14),note(60,.6),note(63,1.2),note(62,1)],map,960);
assert.equal(shifted.moved,2);
assert.equal(shifted.matched,2);
assert.deepEqual(shifted.notes.map(n=>n.pitch),events.map(n=>n.pitch));
assert.equal(shifted.notes[3],events[3]);
assert.equal(shifted.notes[2].startBeat,.6);
assert(shifted.notes[0].durationBeats<=shifted.notes[1].startBeat);
assert.equal(events[0].durationBeats,.4);
assert.equal(alignOnsets([note(55,0,"left",.02)],[note(55,.03)],map,960).moved,0);

for(const id of ["pop","swing","waltz"]){
  const {studio,version}=example(id);
  const rows=JSON.parse(readFileSync(new URL("../workers/astra/examples/"+id+"/edits.json",import.meta.url),"utf8"));
  const selection={first:0,last:3,hand:"left"};
  const end=studio.bars[3].b;
  const locked=n=>n.hand==="right"||n.startBeat>=end||Math.round((n.startBeat+n.durationBeats)*480)>end*480;
  assert.deepEqual(rows.map(x=>x.phrase.action),["simple","flow","concert","pulse","soft"]);
  for(const {phrase,plan} of rows){
    assert.deepEqual(describePhrase(studio,version,selection,phrase.action),phrase);
    const after=renderPlan(studio,version,selection,phrase,plan);
    assert.equal(after.revision,2);
    assert.notDeepEqual(after.notes,version.notes);
    assert.deepEqual(after.notes.filter(locked),version.notes.filter(locked));
    assert.deepEqual(applyEdits(studio,version,selection,after.edit.changes).notes,after.notes);
    assert.deepEqual(playability(after.notes,studio.map,1,9).errors,[]);
    assert.throws(()=>renderPlan(studio,version,selection,phrase,plan.slice(1)));
  }
  assert.throws(()=>describePhrase(studio,version,{...selection,last:8},"soft"));
  const which={...selection,hand:"right"};
  assert.throws(()=>describePhrase(studio,version,which,"flow"));
  const request=describePhrase(studio,version,which,"soft");
  const plan=template(request);
  assert.equal(renderPlan(studio,version,which,request,plan).notes.length,version.notes.length);
  plan[0][1]=1;
  assert.throws(()=>renderPlan(studio,version,which,request,plan));
}

const bars=Array.from({length:5},(_,i)=>({i,a:i*4,b:i*4+4,notes:[],chord:{label:"C",tones:[0,4,7]}}));
const score={map,bars};
const local={bars:bars.map(b=>({...b,notes:b.i===0?[note(65,1),note(66,2)]:[]}))};
const version={level:0,notes:[
  note(48,0,"left"),note(67,4),note(79,4.5),note(67,5),
  ...Array.from({length:7},(_,i)=>note(68,8+i/2)),note(42,12,"left"),note(46,13,"left")
]};
const flags=reviewScore(score,version,local);
assert.deepEqual(flags.map(f=>[f.i,f.kind]),[[0,"missing"],[1,"octave"],[2,"density"],[3,"harmony"]]);
assert.deepEqual(reviewScore(score,{level:1,notes:[]}),[]);
assert.deepEqual(reviewScore(score,{level:1,notes:[note(67,0),note(79,0),note(68,1),note(69,2)]}),[]);
assert.deepEqual(reviewScore({...score,harmony:[{name:"F#",start:6,end:8}]},
  {level:1,notes:[note(42,12,"left"),note(46,13,"left")]}),[]);
assert.match(videoQuote(201,"ensemble"),/\$0$/);
assert.match(videoQuote(201,"astra-studio-1-flow-9-100-parts"),/\$1,95 .*\$1,00.*Лимит/);
assert.match(videoQuote(16,"astra-vision-1-flow-9-500"),/\$0,11 .*\$0,27/);
console.log("Astra · timing, 15 phrase plans, replay, protected notes, score checks and quotes OK");
