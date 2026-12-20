import {pieces,study} from "./studies18.mjs";
import {mapScore} from "../../apps/web/src/studio/piano-score.js";
import {detectForm} from "../../apps/web/src/studio/song-form.js";

export function checkForms(studies=pieces,detect=detectForm){
  return studies.map(piece=>{
    const {id,song,map,notes,total,truth}=study(piece);
    const score=mapScore({song,timeMap:map,barCount:()=>total,allNotes:()=>notes,
      beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar});
    const parts=detect(score);
    const matches=parts.filter(b=>b.occurrence>0).map(b=>[parts.find(x=>x.theme===b.theme).first,b.first,b.last-b.first+1]);
    let hits=0;
    const pending=matches.slice();
    for(const [i,j] of truth){
      const k=pending.findIndex(([a,b])=>Math.abs(i-a)<=1&&Math.abs(j-b)<=1);
      if(k>=0){hits++;pending.splice(k,1);}
    }
    return {id,hits,expected:truth.length,extra:pending.length,precision:matches.length?hits/matches.length:null,
      recall:truth.length?hits/truth.length:null,truth,matches};
  });
}
