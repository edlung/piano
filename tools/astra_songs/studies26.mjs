// Independent labelled examples. Freeze these and the baseline before tuning.
import {study} from "./studies18.mjs";
import {mapScore} from "../../apps/web/src/studio/piano-score.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
const forms=[
  "X1 H4 A3 H4 A3","D3 F4 D3 F4","X1 Q3 K4 Q3 K4","J4 R3 J4 R3",
  "Y3 S4 Y3 S4","X1 B4 P3 B4 P3","O4 U4 O4 U4","V3 W3 V3 W3",
  "F4 -1 B3 F4","X1 H5 C3 H5*","E3 L5 E3","W4 X1 D4 W4",
  "R4 N3 R4*","T5 Q4 T5","X1 Y4 -2 C3 Y4","M3 W3 J4 M3",
  "X1 U4 D4 N4","C3 V3 M3","R4 -1 E4 A4","X2 N4 S5 E3",
  "B4 -2 O3 Z4","F3 R5 D4","X1 P4 Y3 S3","V4 K3 -1 J4",
];
export function holdout26(detect){
  return forms.map((form,i)=>{
    const id=String.fromCharCode(65+i)+"-26",meter=i%3===1?3:4;
    const {song,notes,truth,total}=study([id,form,73+3*i,meter]);
    if(i%4===2)song.tempoEvents.push({beat:6*meter,bpm:102});
    const timeMap=createTimeMap(song);
    const score=mapScore({song,timeMap,barCount:()=>total,allNotes:()=>notes,
      beatAtBarIndex:n=>timeMap.beatAtBar(n),barIndexAtBeat:b=>timeMap.barAtBeat(b).bar});
    const parts=detect(score);
    const matches=parts.filter(p=>p.occurrence>0).map(p=>[parts.find(t=>t.theme===p.theme).first,p.first,p.last-p.first+1]);
    return {id,truth,matches};
  });
}
