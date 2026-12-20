import {rangeName} from "./elements.js";
import {readRange} from "./piano-book.js";

const overlaps=(a,b)=>a.first<=b.last&&b.first<=a.last;
export function boundaries(data,count){
  if(!Array.isArray(data)||data.length>128)return [];
  const out=[];
  for(const part of data){
    const range=readRange(part,count);
    if(!range||out.some(p=>overlaps(p,range)))return [];
    out.push({...range,theme:typeof part.theme==="string"&&/^manual-[a-f0-9-]{36}$/.test(part.theme)?part.theme:""});
  }
  return out.sort((a,b)=>a.first-b.first);
}

// Cut inferred ranges at manual edges. Residual slices have no validated
// counterpart and therefore must not inherit an automatic copy target.
export function mappedParts(inferred,edits){
  if(!edits.length)return inferred.slice();
  const out=[];
  for(const part of inferred){
    const cuts=edits.filter(e=>overlaps(e,part));
    if(!cuts.length){out.push({...part});continue;}
    let from=part.first;
    for(const e of cuts){
      if(from<e.first)out.push({first:from,last:e.first-1,theme:"",label:rangeName(from,e.first-1)});
      from=e.last+1;
    }
    if(from<=part.last)out.push({first:from,last:part.last,theme:"",label:rangeName(from,part.last)});
  }
  for(const p of edits)out.push({...p,label:rangeName(p.first,p.last),manual:true});
  const counts=new Map();
  for(const p of out.sort((a,b)=>a.first-b.first)){
    if(!p.theme)continue;
    const group=out.filter(b=>b.theme===p.theme&&b.last-b.first===p.last-p.first);
    if(group.length<2){
      p.theme="";p.label=rangeName(p.first,p.last);p.occurrence=0;p.hook=false;
      continue;
    }
    p.occurrence=counts.get(p.theme)??0;
    counts.set(p.theme,p.occurrence+1);
  }
  return out;
}
// Only a matching contiguous pair can share an internal cut. The
// individual themes can recur independently elsewhere in the piece.
export function adjacentCopies(parts,first,last){
  const head=parts.find(p=>p.first===first&&p.last===last&&p.theme);
  const tail=parts.find(p=>p.first===last+1&&p.theme);
  if(!head||!tail||head.theme===tail.theme)return [];
  const copies=[];
  for(const other of parts){
    if(other===head||other.theme!==head.theme||other.last-other.first!==last-first)continue;
    const right=parts.find(p=>p.first===other.last+1&&p.theme===tail.theme&&p.last-p.first===tail.last-tail.first);
    if(right&&!overlaps({first:other.first,last:right.last},{first,last:tail.last}))
      copies.push({first:other.first,last:right.last,ending:other.ending||right.ending});
  }
  return copies;
}
export function splitRanges(prior,groups,offset,count){
  const keep=prior.filter(p=>!groups.some(g=>overlaps(g,p)));
  const family=()=>groups.length>1?"manual-"+crypto.randomUUID():"";
  const head=family(),tail=family();
  for(const g of groups){
    const pivot=g.first+offset;
    if(pivot>g.last||pivot<=g.first)return null;
    keep.push({first:g.first,last:pivot-1,theme:head},{first:pivot,last:g.last,theme:tail});
  }
  const output=boundaries(keep,count);
  return output.length===keep.length?output:null;
}
