import {submission} from "./programme-events.js";

// The catalogue is an acknowledged, append-only server snapshot. Never advance
// a cursor until all its pages have arrived and the local transaction commits.
export function delta(program,catalogue){
  if(!program)return null;
  return submission(program,catalogue.find(p=>p.id===program.programId));
}
export async function exchange(fetchJson,start,pending,valid){
  let items=start.catalogue??[];
  let item=delta(pending,items),conflict=false;
  for(let page=0;page<36;page++){
    if(!valid())throw Error("Profile changed");
    const cursors=Object.fromEntries(items.map(p=>[p.id,{h:p.history.length,s:p.steps.length,
      run:p.history.at(-1)?.id??null,step:p.steps.at(-1)?.attempt??null}]));
    const reply=await fetchJson("/api/practice/programmes",{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({item,cursors})});
    if(!valid())throw Error("Profile changed");
    item=null;conflict||=!!reply.conflict;
    items=reply.items.map(p=>{
      const old=items.find(x=>x.id===p.id);
      if(!old||reply.reset?.includes(p.id))return p;
      return {...p,history:old.history.concat(p.history),steps:old.steps.concat(p.steps)};
    });
    if(!reply.more)return {items,conflict};
  }
  throw Error("Incomplete programme history");
}
