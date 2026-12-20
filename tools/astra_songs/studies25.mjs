// Independent labelled examples. Freeze these and the baseline before tuning.
import {study} from "./studies18.mjs";
import {mapScore} from "../../apps/web/src/studio/piano-score.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
const forms=[
  "X1 C3 T4 C3 T4","L4 V3 L4 V3","G3 E4 G3 E4","X1 R4 D3 R4 D3",
  "M3 P4 M3 P4","X1 D4 N3 D4 N3","C4 T4 C4 T4","X1 Z3 O3 Z3 O3",
  "A4 -1 S3 A4","B5 N4 B5*","K3 W4 K3","X1 W4 -1 K3 W4",
  "V4 R4 V4*","H5 J3 H5","D4 -2 B4 D4","A3 P4 T3 A3",
  "X1 O3 B4 L4","V4 K3 F5","Q3 T4 N4","X1 L4 G4 B3",
  "P4 -1 D4 U3","N3 K3 H4","X2 V5 Q3 A4","F3 U4 -1 W3",
];
export function holdout25(detect){
  return forms.map((form,i)=>{
    const id="new-"+(i+1),meter=i%3===0?3:4;
    const {song,notes,truth,total}=study([id,form,77+3*i,meter]);
    if(i%4===2)song.tempoEvents.push({beat:5*meter,bpm:96});
    const timeMap=createTimeMap(song);
    const score=mapScore({song,timeMap,barCount:()=>total,allNotes:()=>notes,
      beatAtBarIndex:n=>timeMap.beatAtBar(n),barIndexAtBeat:b=>timeMap.barAtBeat(b).bar});
    const parts=detect(score);
    const matches=parts.filter(p=>p.occurrence>0).map(p=>[parts.find(t=>t.theme===p.theme).first,p.first,p.last-p.first+1]);
    return {id,truth,matches};
  });
}
