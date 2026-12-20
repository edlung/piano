// Independent labels for 2.3. Adjacent phrases, pickups, altered endings,
// a metre change between sections and eight through-composed controls.
import {study} from "./studies18.mjs";
import {mapScore} from "../../apps/web/src/studio/piano-score.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";

const forms=[
  "X1 R3 S4 R3 S4","U4 J3 U4 J3*","X1 A4 L4 A4 L4","P4 Q2 P4 Q2*",
  "I3 -1 F4 I3","X1 G4 M3 G4*","N5 T4 -1 N5","X1 W3 P5 W3",
  "H4 Z3 H4","X1 Y5 B4 Y5","C4 D4 -1 C4*","L4 Q4 L4",
  "X1 S4 V4 S4","E4 T3 E4","K3 P4 K3","R5 H3 R5",
  "X1 C4 G4 B3","H3 F3 U4","X1 V4 O3 -2 T4","S3 P3 M2",
  "X1 F4 Y5","Z4 W4 J4","O3 D4 -1 K4","A4 Z3 G4",
];

export function holdout23(detect){
  return forms.map((form,i)=>{
    const id=String.fromCharCode(65+i)+"-23";
    const {song,truth,notes,total,sections}=study([id,form,76+3*i,i<8&&i%2?3:4]);
    if(i>=12&&i<16){
      // Compress the bridge from 4/4 to 3/4, retaining the exact two outer phrases.
      const [,first,len]=sections.at(-2);
      const a=first*4,b=a+len*4;
      const warp=x=>x<=a?x:x<b?a+(x-a)*.75:x-len;
      song.meterEvents.push({beat:a,numerator:3,denominator:4},{beat:b-len,numerator:4,denominator:4});
      for(const n of notes){
        n.durationBeats=warp(n.startBeat+n.durationBeats)-warp(n.startBeat);
        n.startBeat=warp(n.startBeat);
      }
      song.durationBeats-=len;
    }
    const map=createTimeMap(song);
    const score=mapScore({song,timeMap:map,barCount:()=>total,allNotes:()=>notes,
      beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar});
    const parts=detect(score);
    const matches=parts.filter(b=>b.occurrence>0).map(b=>[parts.find(a=>a.theme===b.theme).first,b.first,b.last-b.first+1]);
    return {id,truth,matches};
  });
}
