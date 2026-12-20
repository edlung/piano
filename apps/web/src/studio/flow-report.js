import {createTimeMap} from "../musical-time.js";
import {span} from "./continuity.js";

// Use attacks, not elapsed silence. A chord with one missing pitch is an
// accuracy error, not a whole beat of silence. Never infer beats from rubato.
export function flowReport(piece,session,map=createTimeMap(piece)){
  const times=session.timingErrorsByNote,groups=[];
  for(const [i,n] of piece.notes.entries()){
    let g=groups.at(-1);
    if(!g||n.startBeat-g.beat>.035){
      g={beat:n.startBeat,bar:map.barAtBeat(n.startBeat).bar,index:i+1,count:0,hits:0,precise:0};
      groups.push(g);
    }
    g.count++;
    if(times.has(n.id)){
      g.hits++;
      const played=n.startBeat+times.get(n.id);
      const delta=Math.abs(map.beatToSeconds(played)-map.beatToSeconds(n.startBeat))*100/piece.tempo;
      if(delta<=.085)g.precise++;
    }
  }
  const gaps=[];
  for(let i=0;i<groups.length;){
    if(groups[i].hits){i++;continue;}
    const start=i;
    while(i<groups.length&&!groups[i].hits)i++;
    const from=groups[start],next=groups[i];
    let streak=0,j=i;
    while(j<groups.length&&groups[j].precise===groups[j].count)streak+=groups[j++].hits;
    const regular=next&&next.count===next.precise&&!(session.unmatched??[]).some(n=>n.beat>=from.beat-.15&&n.beat<=next.beat+.15)&&groups.slice(start,i).every((g,k)=>{
      const here=map.barAtBeat(g.beat);
      return here.meter.denominator===4&&Math.abs(here.beatInBar-Math.round(here.beatInBar))<.035&&
        Math.abs(groups[start+k+1].beat-g.beat-1)<.035;
    });
    gaps.push({bar:from.bar,missed:i-start,beats:regular?i-start:null,first:next?.index??null,
      back:next?.bar??null,streak,again:j<groups.length});
  }
  if(!gaps.length)return null;
  const first=gaps[0],stable=gaps.find(g=>g.streak>=3);
  const longest=gaps.reduce((a,b)=>b.missed>a.missed?b:a);
  const text="Такт "+(first.bar+1)+". Самый длинный перерыв · "+
    (longest.beats!=null?longest.beats+(longest.beats===1?" доля":longest.beats<5?" доли":" долей"):"пропущено вступлений — "+longest.missed)+". "+
    (first.first?"Первое попадание · нота "+first.first+(first.again?". Ещё один сбой.":"."):"Вернуться до конца не удалось.")+
    (stable?" Устойчивый вход в такте "+(stable.back+1)+" · нот подряд "+stable.streak+".":"");
  return {...first,longest:longest.missed,stable:stable?.first??null,text};
}
export function recovery(score,bar,hand="both"){
  const end=createTimeMap(score).barAtBeat(score.notes.at(-1).startBeat).bar;
  return span(score,Math.max(0,bar-1),Math.min(end,bar+1),hand,"flow");
}
