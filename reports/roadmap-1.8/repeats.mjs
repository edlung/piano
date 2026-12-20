// Offline diagnostic for the 1.8 plan. This measures the current detector,
// so there is deliberately no assertion that a later release must match 1.7.
import {studies,composeStudy} from "../../tools/astra_songs/studies17.mjs";
import {mapScore} from "../../apps/web/src/studio/piano-score.js";
import {detectForm} from "../../apps/web/src/studio/song-form.js";

function measure(study,gap){
  const {song,map,total,notes,repeats}=composeStudy(study);
  const at=repeats[0]??8;
  const shifted=i=>i+(i>=at?gap:0);
  const moved=notes.map(n=>({...n,startBeat:n.startBeat+(n.startBeat>=at*study.beats?gap*study.beats:0)}));
  const score=mapScore({song:{...song,durationBeats:(total+gap)*study.beats},timeMap:map,
    barCount:()=>total+gap,beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar,allNotes:()=>moved});
  const detected=detectForm(score);
  const pairs=detected.filter(b=>b.occurrence>0).map(part=>{
    const original=detected.find(b=>b.theme===part.theme);
    return [original.first,part.first];
  });
  let hits=0;
  for(const bar of repeats){
    const start=shifted(study.form.indexOf(study.form[bar/4])*4);
    const repeat=shifted(bar);
    const found=pairs.findIndex(([a,b])=>Math.abs(a-start)<=1&&Math.abs(b-repeat)<=1);
    if(found<0)continue;
    pairs.splice(found,1);
    hits++;
  }
  return {hits,expected:repeats.length,extra:pairs.length};
}

for(const gap of [0,1,2,3,4]){
  const rows=studies.map(study=>measure(study,gap));
  const sum=key=>rows.reduce((value,row)=>value+row[key],0);
  console.log("gap",gap,"hits",sum("hits"),"expected",sum("expected"),"extra",sum("extra"),
    "through",rows[studies.findIndex(s=>s.id==="through")].extra);
}
