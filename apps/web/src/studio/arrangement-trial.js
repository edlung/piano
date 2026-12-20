import {node,action,rangeName} from "./elements.js";
import {astraWork} from "./astra-score.js";
import {shapeVersion} from "./arranger-style.js";

export function reach(notes){
  const list=notes.slice().sort((a,b)=>a.startBeat-b.startBeat||a.pitch-b.pitch);
  let widest=0,max=0,jumps=0,previous=null;
  // Only key-down intervals count. CC64 tails belong to the sound engine.
  const down=new Map();
  for(let i=0;i<list.length;){
    let k=i+1,lo=list[i].pitch,hi=lo;
    while(k<list.length&&list[k].startBeat-list[i].startBeat<.04){
      lo=Math.min(lo,list[k].pitch);hi=Math.max(hi,list[k++].pitch);
    }
    for(let t=i;t<k;t++){
      const n=list[t];
      for(const [key,release] of down)if(release<=n.startBeat+1e-7)down.delete(key);
      down.set(n.pitch,Math.max(down.get(n.pitch)??0,n.startBeat+(n.durationBeats??.04)));
      widest=Math.max(widest,Math.max(...down.keys())-Math.min(...down.keys()));
      max=Math.max(max,down.size);
    }
    if(previous&&Math.max(lo-previous.hi,previous.lo-hi)>7)jumps++;
    previous={lo,hi};i=k;
  }
  return {widest,max,jumps};
}
export function heldIn(notes,a,b){
  return notes.filter(n=>n.startBeat<b&&n.startBeat+n.durationBeats>a)
    .map(n=>n.startBeat>=a?n:{...n,startBeat:a,durationBeats:n.startBeat+n.durationBeats-a});
}
export function arrangementTrial(parent,session,dynamics,listen,read,select){
  const card=node("details",parent,"","arrangeTrial");
  node("summary",card,"Сравнить две партии");
  const caption=node("p",card);
  const body=node("div",card,"","goalParts");
  let serial=0;
  function update(){
    const token=++serial;
    if(!card.open)return;
    const {score,blocked}=read();
    const first=session.first,last=Math.min(session.last,first+7);
    body.replaceChildren();
    if(blocked){caption.textContent="Закончите правку и проверьте диапазон.";return;}
    caption.textContent=rangeName(first,last)+" · мелодия и бас. Скачки больше квинты. При выборе откроется соответствующая редакция с вашими правками.";
    for(const level of [0,2]){
      const box=node("div",body);
      const text=level?"Концертная":"Облегчённая";
      node("strong",box,text);
      const info=node("p",box,"Готовим фрагмент…");
      const work=astraWork(score,level,session.span);
      function build(){
        if(!card.isConnected||token!==serial||!card.open)return;
        if(!work.advance()){setTimeout(build,10);return;}
        const version=shapeVersion(score,work.result(),session.config,dynamics);
        const notes=version.notes.filter(n=>n.startBeat>=score.bars[first].a&&n.startBeat<score.bars[last].b);
        info.textContent=["left","right"].map(hand=>{
          const {widest,max,jumps}=reach(heldIn(version.notes,score.bars[first].a,score.bars[last].b).filter(n=>n.hand===hand));
          const range=widest+" "+(widest===1?"полутон":widest>=2&&widest<=4?"полутона":"полутонов");
          const load=!max?"пауза":max===1?"по одной ноте":"до "+max+" нот вместе";
          return (hand==="left"?"Левая":"Правая")+" · "+load+(max>1?" · размах "+range:"")+" · скачков "+jumps;
        }).join(" / ");
        const controls=node("div",box,"","pianoButtons");
        const button=action(controls,"Слушать · "+text,()=>listen.phrase(button,notes,first,last,session.config.tempo/100));
        const take=action(controls,"Выбрать и сыграть · "+text,()=>{
          listen.stop();card.open=false;select(level,first,last);
        });
        take.disabled=button.disabled=!notes.length;
      }
      setTimeout(build,0);
    }
  }
  card.ontoggle=update;
  return update;
}
