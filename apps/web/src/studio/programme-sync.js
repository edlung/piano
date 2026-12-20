import {submission} from "./programme-events.js";

// The catalogue is an acknowledged, append-only server snapshot. Never advance
// a cursor until all its pages have arrived and the local transaction commits.
export function delta(program,catalogue){
  if(!program)return null;
  return submission(program,catalogue.find(p=>p.id===program.programId));
}
export function appointments(state,catalogue){
  if(!state)return [];
  const old=catalogue.find(p=>p.id===state.programId)?.period?.bookings??{};
  const dates=state.bookings??{};
  const keys=new Set([...Object.keys(old),...Object.keys(dates)]);
  return [...keys].filter(k=>dates[k]!==old[k]).map(k=>{
    const [run,slot,bar]=k.split("/");
    return {run,slot:Number(slot),bar:Number(bar),day:dates[k]??null};
  });
}
export async function exchange(fetchJson,start,pending,valid,close=null){
  let items=start.catalogue??[];
  let item=delta(pending,items),conflict=false;
  let bookings=appointments(pending,items);
  const sent=new Set(items.find(p=>p.id===pending?.programId)?.fragments?.map(e=>e.uid));
  let fragments=(pending?.fragments??[]).filter(e=>!sent.has(e.uid));
  for(let page=0;page<1024;page++){
    if(!valid())throw Error("Profile changed");
    const cursors=Object.fromEntries(items.map(p=>[p.id,{h:p.history.length,s:p.steps.length,archived:p.period?.runs??0,archived_steps:p.period?.steps??0,
      run:p.history.at(-1)?.id??null,step:p.steps.at(-1)?.attempt??null}]));
    const positions=Object.fromEntries(items.filter(p=>p.fragments?.length).map(p=>[p.id,
      {offset:p.fragments.length,tail:p.fragments.at(-1).uid}]));
    const reply=await fetchJson("/api/practice/programmes",{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({item,cursors,v24:true,close,bookings,positions,fragments})});
    if(!valid())throw Error("Profile changed");
    item=null;close=null;bookings=[];fragments=[];conflict||=!!reply.conflict;
    items=reply.items.map(p=>{
      if(reply.periods?.[p.id])p={...p,period:reply.periods[p.id],capacity:reply.capacity};
      const old=items.find(x=>x.id===p.id);
      const prior=reply.restarts?.includes(p.id)?[]:old?.fragments??[];
      p={...p,fragments:prior.concat(reply.fragments?.[p.id]??[])};
      if(!old||reply.reset?.includes(p.id))return p;
      return {...p,history:old.history.concat(p.history),steps:old.steps.concat(p.steps)};
    });
    if(!reply.more)return {items,conflict};
  }
  throw Error("Incomplete programme history");
}
