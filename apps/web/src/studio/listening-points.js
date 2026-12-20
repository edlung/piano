import {action,node} from "./elements.js";
import {comparisonSource} from "./blind-study.js";

// Group disagreements by bar on the original song clock. Bars are prompts
// for listening, never automatic edits or labels of transcription quality.
export function listeningPoints(parent,doc,session,scores,listen,choose){
  const data=doc.song.analysis?.comparison;
  if(!data&&!scores.studio&&!scores.vision)return ()=>{};
  const panel=node("details",parent,"","handSettings listenPoints");
  const summary=node("summary",panel);
  const issue=node("small",panel);issue.setAttribute("role","status");
  const row=node("div",panel,"","pianoButtons");
  const {bars}=scores.local;
  const notes=new Set(Array.isArray(data?.primaryOnly)?data.primaryOnly:[]);
  const disputes=new Set();
  const rows=x=>Array.isArray(x)?x:[];
  for(const n of [...rows(data?.filteredPrimary),...rows(data?.alternateOnly)])
    if(Number.isFinite(n?.start))disputes.add(doc.barIndexAtBeat(n.start));
  for(const b of bars){
    const melody=(score)=>score?.bars[b.i]?.notes.filter(n=>n.hand==="right")
      .map(n=>[n.pitch,Math.round(n.startBeat*16)]).sort().join("/");
    if(b.review||b.notes.some(n=>notes.has(n.source))||
       scores.vision&&melody(scores.local)!==melody(scores.vision))disputes.add(b.i);
  }
  let at=0,targets=[],locked=false;
  const next=action(row,"Показать расхождение",()=>{
    const bar=targets[at++%targets.length];
    choose(bar,bar);
    next.textContent="Дальше · "+(at%targets.length+1)+" из "+targets.length;
  });
  const play=(name,fn)=>{
    const btn=action(row,name,()=>fn(btn,session.first));
    btn.setAttribute("aria-pressed","false");
    return btn;
  };
  const original=play("Исходное аудио",(b,i)=>listen.source(b,i,i));
  original.disabled=!listen.hasSource;
  for(const [id,name] of [["local","Местная партия"],["studio","Сохранённая Astra"]]){
    if(scores[id])play(name,(b,i)=>listen.phrase(b,comparisonSource(scores[id],session.level,session.span),i,i));
  }
  node("small",panel,listen.hasSource?"Такты звучат в исходном темпе.":"Оригинал недоступен. Все варианты нот звучат в исходном темпе.");
  return (v,blocked)=>{
    const limits=new Set((v.skipped??[]).filter(e=>e?.note).map(e=>doc.barIndexAtBeat(e.note.startBeat)));
    targets=[...new Set([...disputes,...limits])].filter(i=>bars[i]).sort((a,b)=>a-b);
    panel.hidden=!targets.length;
    summary.textContent="Где сравнить на слух · "+targets.length;
    const i=session.first;
    issue.textContent="Такт "+(i+1)+" · "+[disputes.has(i)?"расхождение в нотах":null,
      limits.has(i)?"упрощено для рук":null].filter(Boolean).join(" · ");
    if(!disputes.has(i)&&!limits.has(i))issue.textContent+="без замечаний";
    locked=blocked||!targets.length;
    next.disabled=locked;
  };
}
