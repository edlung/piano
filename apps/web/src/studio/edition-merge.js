import {createDocumentController} from "../document-controller.js";
import {restoreProjectState} from "../project-store.js";
import {astraScores,astraWork} from "./astra-score.js";
import {variantId,preferences} from "./piano-book.js";
import {shapeVersion} from "./arranger-style.js";
import {legacyForm,detectForm} from "./song-form.js";
import {applyEdits} from "./piano-edits.js";

// Accept only append-only deltas from the same variant and common base.
// The original order of dependent edits within each branch is preserved.
function touched(edits){
  const bars=new Set();
  for(const edit of edits){
    if(!["left","right"].includes(edit.selection?.hand)||!edit.changes?.length)return null;
    for(const c of edit.changes){
      if(!Number.isSafeInteger(c.bar)||c.bar<=0)return null;
      bars.add(c.bar);
    }
  }
  return bars;
}
function rebase(edits,start,delta){
  // rev-R-B-N identifies a note created by revision R. Base ids stay fixed.
  function translate(id){
    return String(id).replace(/^rev-(\d+)-/,(_,rev)=>"rev-"+(+rev>start?+rev+delta:rev)+"-");
  }
  return edits.map((edit,i)=>({...edit,changes:edit.changes.map(c=>{
    if(c.revision!==start+i+1)throw Error("Unexpected edit version");
    return {...c,revision:c.revision+delta,keep:c.keep.map(translate),review:c.review.map(translate)};
  })}));
}
export function replay(doc,book,row,check=null){
  const scores=astraScores(doc);
  const score=scores[book.mode];
  const session={...book,config:preferences(book.config,doc.barCount())};
  if(!score||row.id!==variantId(session,doc.song.analysis?.astra))throw Error("Unknown variant");
  const work=astraWork(score,book.level,book.span);
  while(!work.advance()){}
  const parts=book.voicing===18?detectForm(scores.local,true):legacyForm(scores.local);
  let v={...shapeVersion(score,work.result(),session.config,parts),revision:1};
  for(const [i,edit] of row.edits.entries()){
    if(check&&i>=check.start){
      const [own,other]=i<check.mid?[check.a,check.b]:[check.b,check.a];
      // If an edited sustain crosses into a bar touched by the other
      // branch independent replay is insufficient to infer intent.
      for(const n of v.notes){
        if(n.hand!==edit.selection.hand)continue;
        const bar=doc.barIndexAtBeat(n.startBeat)+1;
        if(!own.has(bar))continue;
        for(const j of other)if(j>bar&&n.startBeat+n.durationBeats>score.bars[j-1].a)
          throw Error("Sustain overlaps another change");
      }
    }
    v=applyEdits(score,v,edit.selection,edit.changes);
  }
  return v;
}
export function mergeVariant(base,a,b,book,alike,doc){
  try{
    if(!a||!b||base&&(!Array.isArray(base.edits)||base.id!==a.id))return null;
    const shared=base?.edits??[];
    let n=shared.length;
    if(![a,b].every(r=>Array.isArray(r.edits)&&alike(r.edits.slice(0,n),shared)))return null;
    while(n<a.edits.length&&alike(a.edits[n],b.edits[n]))n++;
    const x=a.edits.slice(n),y=b.edits.slice(n);
    const left=touched(x),right=touched(y);
    if(!left||!right||x.length+y.length+n>64)return null;
    const occupied=new Set(x.flatMap(e=>e.changes.map(c=>[c.bar,e.selection.hand].join("-"))));
    if(y.some(e=>e.changes.some(c=>occupied.has([c.bar,e.selection.hand].join("-")))))return null;
    if(!doc&&[...left].some(i=>right.has(i)))return null;
    if(Math.min(...left)===Math.min(...right)&&x.length&&y.length&&
       x[0].selection.hand>y[0].selection.hand)return mergeVariant(base,b,a,book,alike,doc);
    if(Math.min(...left)>Math.min(...right))return mergeVariant(base,b,a,book,alike,doc);
    if(!alike(a.dismissed,b.dismissed)&&!alike(base?.dismissed,a.dismissed)&&!alike(base?.dismissed,b.dismissed))return null;
    const row={id:a.id,dismissed:alike(base?.dismissed,a.dismissed)?b.dismissed:a.dismissed,
      edits:[...a.edits.slice(0,n),...rebase(x,n,0),...rebase(y,n,x.length)]};
    if(doc)replay(doc,book,row,{start:n,mid:n+x.length,a:left,b:right});
    return row;
  }catch{return null;}
}
export function projectDocument(project){
  const restored=restoreProjectState(project);
  const doc=createDocumentController();
  doc.adopt(restored.song);doc.restore(restored);
  return doc;
}
export function overlapPreview(doc,a,b){
  try{
    const variant=variantId(a,doc.song.analysis?.astra);
    const [x,y]=[a,b].map(t=>t.variants.find(v=>v.id===variant));
    let n=0;
    while(n<x.edits.length&&JSON.stringify(x.edits[n])===JSON.stringify(y.edits[n]))n++;
    const r=touched(y.edits.slice(n));
    const bar=[...touched(x.edits.slice(n))].find(i=>r.has(i));
    if(!bar)return null;
    const start=doc.beatAtBarIndex(bar-1),end=doc.beatAtBarIndex(bar);
    const time=t=>doc.timeMap.beatToSeconds(t)-doc.timeMap.beatToSeconds(start);
    const preview=(book,row)=>replay(doc,book,row).notes.filter(k=>k.startBeat>=start&&k.startBeat<end)
      .map(k=>[k.pitch,time(k.startBeat),time(k.startBeat+k.durationBeats)-time(k.startBeat),k.velocity]);
    return {bar,local:preview(a,x),other:preview(b,y)};
  }catch{return null;}
}
