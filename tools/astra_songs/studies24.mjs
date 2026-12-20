// Freeze this independent score set together with the 2.3 predictions before testing new cuts.
import {study} from "./studies18.mjs";
import {mapScore} from "../../apps/web/src/studio/piano-score.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
const forms=[
  "X1 H3 P4 H3 P4","V4 M3 V4 M3","X1 T4 R3 T4 R3","U3 Z4 U3 Z4",
  "A4 C4 A4 C4*","X1 O4 J4 O4 J4","F5 Q3 F5","Y4 -1 V3 Y4",
  "X1 E5 H3 E5*","X1 R4 K4 R4","J3 L3 J3","S4 O4 S4*",
  "P4 Q4 P4","Z5 T3 Z5","B4 V4 B4","G5 J3 G5",
  "X1 Z3 L4 A4","B4 N4 C3","A4 -1 W3 P4","X1 I3 Q4 -1 Y4",
  "K4 M3 P5","X1 V5 Z3","Q3 J4 R4","S5 A4 Y3",
];
export function holdout24(detect){
  return forms.map((pattern,index)=>{
    const id=String.fromCharCode(97+index)+"-24";
    const meter=index>=4&&index<=9?3:4;
    const {song,notes,total,truth,sections}=study([id,pattern,82+index*2,meter]);
    if(index>=12&&index<=15){
      const [,bar,n]=sections[1],a=bar*4,b=a+n*4;
      const move=t=>t<=a?t:t<b?a+.75*(t-a):t-n;
      song.meterEvents.push({beat:a,numerator:3,denominator:4},{beat:b-n,numerator:4,denominator:4});
      for(const note of notes){
        note.durationBeats=move(note.startBeat+note.durationBeats)-move(note.startBeat);
        note.startBeat=move(note.startBeat);
      }
      song.durationBeats-=n;
    }
    // Carry bass over the first internal bar line, including in the repeated phrase.
    if(index%2===0)for(const [,first] of sections){
      const bass=notes.find(n=>n.hand==="left"&&n.startBeat===first*meter);
      if(bass)bass.durationBeats=meter+.25;
    }
    const timeMap=createTimeMap(song);
    const score=mapScore({song,timeMap,barCount:()=>total,allNotes:()=>notes,
      beatAtBarIndex:i=>timeMap.beatAtBar(i),barIndexAtBeat:b=>timeMap.barAtBeat(b).bar});
    const split=detect(score);
    const matches=split.filter(p=>p.occurrence>0).map(p=>[split.find(t=>t.theme===p.theme).first,p.first,p.last-p.first+1]);
    return {id,truth,matches};
  });
}
