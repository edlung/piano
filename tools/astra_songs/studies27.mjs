// A separate labelled set. Generate labels from the score specification, never from the detector.
import {study} from "./studies18.mjs";
import {mapScore} from "../../apps/web/src/studio/piano-score.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
const themes="ABCDEFGHIJKLMNOPQRSTUVWYZ";
const pairs=Array.from({length:64},(_,i)=>{
  const a=themes[(3*i+1)%25],b=themes[(3*i+8+i%9)%25];
  const phrase=i%2?a+"4 "+b+"3":a+"3 "+b+"4";
  return (i%4<2?"X1 ":"")+phrase+" "+phrase;
});
const forms=[...pairs,
  "X1 Y4 -1 Q3 Y4","N3 A4 N3*","J3 F5 J3","E4 B3 E4*","V4 -2 R3 V4","U5 K3 U5",
  "X1 W3 M4 W3*","H4 F3 X1 H4","C4 D4 C4 D4","D3 -1 W4 D3","P3 Y3 P3 Y3","Q4 T3 Q4*",
  "X1 B3 C4 D4","F3 W5 U3","Y4 -1 P4 O4","I3 J4 -1 T5","X2 Z4 C3 T4","G5 -2 A3 D4","S3 V4 K3","P3 D4 U5"];
export function holdout27(detect){
  return forms.map((form,i)=>{
    const id=String.fromCharCode(160+i)+"-27-"+i,meter=i%3===1?3:4;
    const {song,notes,truth,total}=study([id,form,70+i%75,meter]);
    if(i%5===2)song.tempoEvents.push({beat:6*meter,bpm:105});
    const timeMap=createTimeMap(song);
    const score=mapScore({song,timeMap,barCount:()=>total,allNotes:()=>notes,
      beatAtBarIndex:n=>timeMap.beatAtBar(n),barIndexAtBeat:b=>timeMap.barAtBeat(b).bar});
    const parts=detect(score);
    const matches=parts.filter(p=>p.occurrence>0).map(p=>[parts.find(t=>t.theme===p.theme).first,p.first,p.last-p.first+1]);
    return {id:"study27-"+i,truth,matches};
  });
}
