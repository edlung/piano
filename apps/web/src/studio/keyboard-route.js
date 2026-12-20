import {layout} from "./stage-keys.js";
import {forItem,mergeFragments,oldPosition,makeEvent} from "./fragment-events.js";
import {createTimeMap} from "../musical-time.js";

const fits=notes=>layout({notes,reading:false}).ready;
const sides=["left","right"];
export function sections(score){
  const map=createTimeMap(score),bars=new Map();
  for(const n of score.notes){
    const index=map.barAtBeat(n.startBeat).bar;
    const group=bars.get(index)??[];
    group.push(n);bars.set(index,group);
  }
  const rows=[...bars],out=[];
  const cuts=new Set((score.phrases??[]).flatMap(p=>[p.first,p.last+1]));
  // Keep each attack in one assessed exercise. At a wide bar, keep both
  // hands on the same bar range so either can serve as the accompaniment.
  for(let i=0;i<rows.length;){
    const [first,initial]=rows[i];
    const duet=!fits(initial)&&initial.every(n=>sides.includes(n.hand));
    const possible=list=>duet?sides.every(h=>fits(list.filter(n=>n.hand===h))):fits(list);
    let j=i,notes=initial;
    if(possible(initial))while(j+1<rows.length&&rows[j+1][0]-first<8){
      if(cuts.has(rows[j+1][0]))break;
      const joined=notes.concat(rows[j+1][1]);
      if(!possible(joined)||duet&&fits(rows[j+1][1]))break;
      notes=joined;j++;
    }
    for(const hand of duet?sides:["both"]){
      const own=hand==="both"?notes:notes.filter(n=>n.hand===hand);
      if(!own.length)continue;
      const partner=hand==="both"?null:notes.filter(n=>n.hand!==hand);
      out.push({first,last:rows[j][0],notes:own,hand,partner,ready:fits(own)});
    }
    i=j+1;
  }
  return out;
}
export function sectionScore(score,part,tempo){
  const map=createTimeMap(score);
  const start=map.beatAtBar(part.first),end=Math.min(score.end,map.beatAtBar(part.last+1));
  const crosses=score.notes.some(n=>n.startBeat<start&&n.startBeat+n.durationBeats>start+.0001||
    n.startBeat<end&&n.startBeat+n.durationBeats>end+.0001);
  const pedal=([start,end]).some(edge=>(score.pedalEvents??[]).findLast(p=>p.beat<edge)?.value>=64);
  return {...score,...part,start,end,tempo,keys:null,reading:false,entries:[],crosses:crosses||pedal,
    seconds:(map.beatToSeconds(end)-map.beatToSeconds(start))*100/tempo};
}

export function barClip(score,which,bar){
  const map=createTimeMap(score);
  const inside=n=>map.barAtBeat(n.startBeat).bar===bar;
  const notes=which.notes.filter(inside);
  return notes.length?{first:bar,last:bar,notes,hand:which.hand,partner:which.partner?.filter(inside)??null}:null;
}
export async function legacyProgress(state,owner){
  const read=async p=>{
    let rows=p.fragments??[];
    for(const item of p.line){
      if(forItem(rows,item).length)continue;
      const old=await oldPosition(owner,item);
      if(!old)continue;
      const route=sections(item.score),first=route[old.index];
      if(!first||!Number.isInteger(old.tempo)||!Array.isArray(old.done))continue;
      const log=old.done.filter(i=>route[i]).map(i=>makeEvent(item,[],route[i],"legacy",i,item.score.tempo));
      log.push(makeEvent(item,[],first,"move",old.index,old.tempo));
      rows=mergeFragments(rows,log);
    }
    return rows.length?{...p,fragments:rows}:p;
  };
  return {...await read(state),others:await Promise.all((state.others??[]).map(read))};
}
