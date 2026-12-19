import assert from "node:assert/strict";
import {composer,handsFor,mapScore,playability} from "../apps/web/src/studio/piano-score.js";
import {applyEdits,propose} from "../apps/web/src/studio/piano-edits.js";
import {readStaff} from "../apps/web/src/studio/staff.js";
import {compareSheet} from "../apps/web/src/studio/sheet-review.js";
import {nextHint} from "../apps/web/src/studio/piano-practice.js";
import {writeArrangementMidi} from "../apps/web/src/midi-writer.js";
import {parseMidi} from "../apps/web/src/midi.js";
import {createTimeMap} from "../apps/web/src/musical-time.js";
import {exportScore} from "../apps/web/src/studio/musicxml.js";

function music(count,shift=0){
  const song={title:"Exercise",tempoEvents:[{beat:0,bpm:120},{beat:32,bpm:91}],
    meterEvents:[{beat:0,numerator:4,denominator:4},{beat:32,numerator:3,denominator:4}]};
  const timeMap=createTimeMap(song);
  const notes=[];
  for(let i=0;i<count;i++){
    if(i%11===3)continue; // rest
    const a=timeMap.beatAtBar(i);
    const pitch=67+shift+(i%4);
    for(const [key,hand,offset,length] of [[48+shift,"left",0,1.4],[pitch,"right",.25,.9],
        [pitch+2,"right",1.5,i===7?3:1.1]])notes.push({hand,pitch:key,velocity:76,id:notes.length,
        startBeat:a+offset,durationBeats:length});
  }
  return {song,timeMap,beatAtBarIndex:i=>timeMap.beatAtBar(i),barCount:()=>count,
    barIndexAtBeat:b=>timeMap.barAtBeat(b).bar,allNotes:()=>notes};
}
function make(score,level,span,window=8) {
  const work=composer(score,level,span);
  while(!work.advance(window))assert.throws(()=>work.result());
  return {...work.result(),revision:1};
}
for(const doc of [music(72),music(112,3)]) {
  const score=mapScore(doc);
  const before=JSON.stringify(doc.allNotes());
  const counts=[];
  for(const level of [0,1,2]){
    const v=make(score,level,9);
    counts.push(v.notes.length);
    assert.equal(new Set(v.notes.map(n=>n.id)).size,v.notes.length);
    assert.deepEqual(v.notes,make(score,level,9,1).notes);
    assert.deepEqual(v.notes,make(score,level,9,128).notes);
    assert.equal(v.notes.filter(n=>doc.barIndexAtBeat(n.startBeat)===3).length,0);
    assert.ok(v.notes.some(n=>n.startBeat===.25&&n.durationBeats===.9));
    assert.ok(v.notes.some(n=>n.startBeat===29.5&&n.durationBeats===3));
    assert.equal(playability(v.notes,score.map,level,9).errors.length,0);
    assert.equal(playability(make(score,level,5).notes,score.map,level,5).errors.length,0);
    const midi=writeArrangementMidi(doc.song,handsFor(v.notes));
    const restored=parseMidi(midi.buffer,"copy",{exactTempo:true});
    assert.equal(restored.notes.length,v.notes.length);
    assert.ok(Math.abs(restored.tempoEvents.at(-1).bpm-91)<.01);
    assert.equal(restored.meterEvents.at(-1).numerator,3);
    for(const n of v.notes){
      const r=restored.notes.find(m=>m.pitch===n.pitch&&Math.abs(m.startBeat-n.startBeat)<=1/480&&m.channel===(n.hand==="left"?1:0));
      assert.ok(r);
      assert.ok(Math.abs(r.endTick/480-n.startBeat-n.durationBeats)<=2/480);
    }
    const xml=exportScore({...doc,notesIn:()=>v.notes});
    assert.match(xml,/tie type="stop"/);
    assert.match(xml,/<staff>2<\/staff>/);
  }
  assert.ok(counts[0]<counts[1]&&counts[1]<counts[2]);
  assert.equal(JSON.stringify(doc.allNotes()),before);
}

const score=mapScore(music(12)),v=make(score,1,9);
const selection={first:8,last:11,hand:"left"};
const cmd="В тактах 9–12 оставь мелодию, вместо октав дай одиночный бас";
const edits=propose(score,v,selection,cmd);
const updated=applyEdits(score,v,selection,edits);
assert.equal(updated.revision,2);
const outside=n=>n.hand==="right"||n.startBeat<32;
assert.deepEqual(updated.notes.filter(outside),v.notes.filter(outside));
assert.ok(updated.notes.length<v.notes.length);
assert.throws(()=>propose(score,v,selection,"такт 1 проще"));
const patch=edits[0];
const tone={pitch:48,role:"arranged_bass",tick:0,length:120,hand:"left",velocity:71};
for(const error of [{bar:1},{revision:2},{keep:["unknown"]},{review:["unknown"]},
  ...[{pitch:22},{pitch:111},{pitch:20},{hand:"right"},{length:2000},{tick:1.5},{velocity:0},
    {tick:-2},{pitch:49},{}].map(x=>({add:[{...tone,...x}]}))])
  assert.throws(()=>applyEdits(score,v,selection,[{...patch,...error}]));
assert.throws(()=>applyEdits(score,v,selection,[patch,patch]));
const bass={pitch:48,startBeat:1,durationBeats:3,hand:"left"};
for(const n of [{pitch:58,startBeat:2},{pitch:46,hand:"right"},{pitch:48,startBeat:2}])
  assert.equal(playability([bass,{...bass,...n}],score.map,1,7).errors.length,1);
assert.deepEqual(compareSheet([{pitch:60,durationBeats:1}],"60/1"),[]);
assert.match(compareSheet([{pitch:60,durationBeats:1}],"72/0.5").join(),/октава.*ритм/);
assert.match(compareSheet([{pitch:60,durationBeats:1}],"61").join(),/альтерации/);
const pixels=new Uint8ClampedArray(600*175*4).fill(255);
function dark(x,y){pixels.fill(0,(y*600+x)*4,(y*600+x)*4+3);}
for(let y=55;y<=119;y++)for(let x=10;x<=590;x++)
  if((y-55)%16===0||[10,300,590].includes(x))dark(x,y);
for(const [j,step] of [0,1,2,3,4,5,6,4].entries()){
  const cx=49+j*72,cy=119-step*8;
  for(let i=-9;i<=9;i++)for(let y=-6;y<=6;y++)if((i/9)**2+(y/6)**2<=1)dark(cx+i,cy+y);
  for(let y=cy-42;y<cy;y++)dark(cx+8,y);
}
assert.deepEqual(readStaff(pixels,600,175,2).flat().map(n=>n.pitch),[64,65,67,69,71,72,74,71]);
assert.equal(readStaff(pixels,600,175,4),null);
assert.match(nextHint({events:[{kind:"miss",pitch:65,ref:{hand:"left"}}]}),/65/);
assert.match(nextHint({events:["left","right"].map(hand=>({kind:"hit",ref:{hand,velocity:70},
  actual:{midi:true,velocity:hand==="left"?94:68}}))}),/тише/);
