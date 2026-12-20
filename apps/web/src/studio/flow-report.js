import {createTimeMap} from "../musical-time.js";
import {span} from "./continuity.js";

// One simultaneous onset contributes exactly one rhythmic observation.
function analysis(piece,session,map,hand){
  const times=session.timingErrorsByNote,groups=[];
  for(const [i,n] of piece.notes.entries()){
    if(hand!=="both"&&n.hand!==hand)continue;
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
  const extras=(session.unmatched??[]).map(n=>n.beat).sort((a,b)=>a-b);
  let cursor=0;
  for(const [i,g] of groups.entries()){
    const boundary=groups[i+1]?(groups[i+1].beat+g.beat)/2:Infinity;
    while(cursor<extras.length&&extras[cursor]<boundary){g.extra=true;cursor++;}
  }
  const gaps=[];
  for(let i=0;i<groups.length;){
    if(groups[i].hits){i++;continue;}
    const start=i;
    while(i<groups.length&&!groups[i].hits)i++;
    const from=groups[start],next=groups[i];
    let j=i;
    while(j<groups.length&&!groups[j].extra&&groups[j].precise===groups[j].count)j++;
    const regular=next&&!next.extra&&next.count===next.precise&&groups.slice(start,i).every((g,k)=>{
      const here=map.barAtBeat(g.beat);
      return !g.extra&&here.meter.denominator===4&&Math.abs(here.beatInBar-Math.round(here.beatInBar))<.035&&
        Math.abs(groups[start+k+1].beat-g.beat-1)<.035;
    });
    gaps.push({bar:from.bar,missed:i-start,beats:regular?i-start:null,first:next?.index??null,
      back:next?.bar??null,streak:j-i,again:j<groups.length});
  }
  if(!gaps.length)return null;
  const first=gaps[0];
  // A late first attack or additional key can interrupt the streak without
  // causing a second pause. Keep looking after every such interruption.
  let series=0,stable=null;
  for(const [i,g] of groups.entries()){
    if(first.first==null||g.index<first.first)continue;
    series=!g.extra&&g.precise===g.count?series+1:0;
    if(series===3){stable=groups[i-2];break;}
  }
  const longest=gaps.reduce((a,b)=>b.missed>a.missed?b:a);
  return {...first,hand,longest:longest.missed,longestBar:longest.bar,
    longestBeats:longest.beats,stable:stable?.index??null,stableBar:stable?.bar??null};
}
export function describeFlow(f){
  const n=f.longestBeats;
  const prefix=f.hand==="left"?"Левая рука. ":f.hand==="right"?"Правая рука. ":"";
  return prefix+"Такт "+(f.bar+1)+". Самый длинный перерыв"+(f.longestBar!==f.bar?" в такте "+(f.longestBar+1):"")+" · "+
    (n!=null?n+(n===1?" доля":n<5?" доли":" долей"):"пропущено вступлений — "+f.longest)+". "+
    (f.first?"Первое попадание · нота "+f.first+(f.again?". Ещё один сбой.":"."):"Вернуться до конца не удалось.")+
    (f.stable?" Устойчивый вход в такте "+(f.stableBar+1)+" · с ноты "+f.stable+".":
      f.first&&!f.again&&f.streak?" Мало вступлений для проверки устойчивости.":"");
}
export function flowReport(piece,session,map=createTimeMap(piece)){
  const shared=analysis(piece,session,map,"both");
  const hands=new Set(piece.notes.map(n=>n.hand));
  const sides=hands.size===2&&hands.has("left")&&hands.has("right")?
    ["left","right"].map(h=>analysis(piece,session,map,h)).filter(Boolean):[];
  const focus=shared??sides.sort((a,b)=>b.longest-a.longest||a.bar-b.bar)[0];
  if(!focus)return null;
  const voices=sides.filter(g=>g!==focus&&(!shared||g.bar!==shared.bar||g.missed!==shared.missed||g.stableBar!==shared.stableBar));
  const text=(!shared?"Общей остановки не было. ":"")+[focus,...voices].map(describeFlow).join(" ");
  return {...focus,voices,text};
}
export function recovery(score,bar,hand="both",back=bar){
  const end=createTimeMap(score).barAtBeat(score.notes.at(-1).startBeat).bar;
  const last=Math.min(end,Math.max(bar,back??bar)+1);
  const first=Math.max(0,bar-1,last-7);
  const part=span(score,first,last,hand,"flow");
  return part?{...part,anchor:Math.max(first,bar)}:null;
}
