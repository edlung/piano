import {reportsFor,enrich} from "./flow-summary.js";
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
    return {run,slot:Number(slot),bar:Number(bar),day:dates[k]??null,previous:old[k]??null};
  });
}
// A peer clock can lag behind its parent. Preserve the supplied order for
// siblings but place every unsent parent before its children, across pages.
export function orderedQueue(rows,id,parents){
  const pending=new Map(rows.map(e=>[id(e),e]));
  const waiting=new Map(),degree=new Map(),sorted=[];
  for(const e of rows){
    const required=parents(e).filter(key=>pending.has(key));
    degree.set(e,required.length);
    if(!required.length)sorted.push(e);
    for(const key of required){
      if(!waiting.has(key))waiting.set(key,[]);
      waiting.get(key).push(e);
    }
  }
  for(const row of sorted)for(const child of waiting.get(id(row))??[]){
    degree.set(child,degree.get(child)-1);
    if(!degree.get(child))sorted.push(child);
  }
  if(sorted.length!==rows.length)throw Error("Некорректный порядок упражнений");
  return sorted;
}
export async function exchange(fetchJson,start,pending,valid,close=null){
  let items=start.catalogue??[];
  let item=delta(pending,items),conflict=false;
  const agenda=appointments(pending,items);
  const asked=agenda.slice();
  const runs=item?.history.slice()??[];
  const steps=orderedQueue(item?.steps??[],e=>e.attempt,e=>e.proof?.parent?[e.proof.parent]:[]);
  const sent=new Set(items.find(p=>p.id===pending?.programId)?.fragments?.map(e=>e.uid));
  const queue=orderedQueue((pending?.fragments??[]).filter(e=>!sent.has(e.uid)),e=>e.uid,e=>e.parents);
  if(pending){
    for(const e of queue)sent.add(e.uid);
    queue.push(...reportsFor(pending.history,sent));
  }
  let at=0;
  for(let page=0;page<1024;page++){
    if(!valid())throw Error("Profile changed");
    const cursors=Object.fromEntries(items.map(p=>[p.id,{h:p.history.length,s:p.steps.length,archived:p.period?.runs??0,archived_steps:p.period?.steps??0,
      run:p.history.at(-1)?.id??null,step:p.steps.at(-1)?.attempt??null}]));
    const positions=Object.fromEntries(items.filter(p=>p.fragments?.length).map(p=>[p.id,
      {offset:p.fragments.length,tail:p.fragments.at(-1).uid}]));
    if(item){
      const history=runs.splice(0,128);
      item={...item,history,steps:runs.length?[]:steps.splice(0,256)};
    }
    const bookings=item&&!runs.length?agenda.splice(0,128):[];
    const fragments=conflict?[]:queue.slice(at,at+512);
    const reply=await fetchJson("/api/practice/programmes",{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({item,cursors,v24:true,v26:true,v27:true,close,bookings,positions,fragments})});
    if(!valid())throw Error("Profile changed");
    at+=fragments.length;close=null;conflict||=!!reply.conflict;
    items=reply.items.map(p=>{
      if(reply.periods?.[p.id])p={...p,period:reply.periods[p.id],capacity:reply.capacity};
      const old=items.find(x=>x.id===p.id);
      const prior=reply.restarts?.includes(p.id)?[]:old?.fragments??[];
      p={...p,fragments:prior.concat(reply.fragments?.[p.id]??[])};
      if(!old||reply.reset?.includes(p.id))return p;
      return {...p,history:old.history.concat(p.history),steps:old.steps.concat(p.steps)};
    });
    if(!conflict&&(at<queue.length||runs.length||steps.length||agenda.length)){
      const current=items.find(p=>p.id===item.id);
      if(!current)throw Error("Нет подтверждения программы");
      item={...item,revision:current.revision,history:[],steps:[]};
    }else{
      item=null;
      if(!reply.more){
        const changed=items.find(p=>p.id===pending?.programId);
        if(changed&&!conflict&&asked.length){
          const clash={};
          for(const b of asked){
            const key=[b.run,b.slot,b.bar].join("/");
            if((changed.period?.bookings?.[key]??null)!==b.day)clash[key]=b.day;
          }
          if(Object.keys(clash).length)changed.dateChoices=clash;
        }
        return {items:items.map(p=>({...p,history:enrich(p.history,p.fragments)})),conflict};
      }
    }
  }
  throw Error("Incomplete programme history");
}
