import {enrich} from "./flow-summary.js";
import {mergeFragments} from "./fragment-events.js";

// Compare the musical target, independently of names, positions and server revisions.
export const pieceKey=ref=>ref&&JSON.stringify([ref.docId,ref.edition,ref.tempo,ref.reading]);
export const order=refs=>JSON.stringify(refs?.map(pieceKey));
export const reference=({title,remote,docId,edition,score})=>({title,remote,docId,edition,
  tempo:score.tempo,reading:score.reading});
export const size=obj=>new Blob([JSON.stringify(obj)]).size;
// Evidence committed before this local result is already ordered even on
// coarse clocks. Never rewrite imported timestamps or assume peer ordering.
export function completionTime(state,now=Date.now()){
  const prior=[state,...(state.others??[])];
  const same=p=>[p.steps,p.fragments,p.history].some(list=>list?.some(event=>event.at===now));
  return prior.some(same)?now+1:now;
}
export function historyOf(...lists){
  const events=new Map();
  for(const list of lists)for(const event of list??[]){
    if(!event||!Array.isArray(event.rows))continue;
    const key=event.id??JSON.stringify([event.at,event.line,event.rows]);
    if(!events.has(key))events.set(key,event);
  }
  return [...events.values()].sort((a,b)=>b.at-a.at||String(b.id??b.line).localeCompare(String(a.id??a.line)));
}
export function stepsOf(...lists){
  const all=new Map();
  for(const list of lists)for(const step of list??[])if(step?.attempt)all.set(step.attempt,step);
  return [...all.values()].sort((a,b)=>a.at-b.at||a.attempt.localeCompare(b.attempt));
}
export function mergeProgram(base,a,b){
  if(!a||!b)return a??b;
  const key=p=>order(p?.refs);
  const changed=key(a)!==key(b);
  const conflict=changed&&key(base)!==key(a)&&key(base)!==key(b);
  const preferB=changed&&key(base)===key(a)||(!changed||conflict)&&
    (b.at>a.at||b.at===a.at&&key(b)>key(a));
  const [first,second]=preferB?[b,a]:[a,b];
  const result={...first,history:historyOf(first.history,second.history)};
  if(first.steps||second.steps)result.steps=stepsOf(first.steps,second.steps);
  if(conflict)result.other=second.refs;
  return result;
}
export function refAt(run,index){
  if(run.rows[index]?.ref)return run.rows[index].ref;
  try{return JSON.parse(run.line)[index];}catch{return null;}
}
export function statusOf(row){
  if(row.status)return row.status;
  if(!row.complete)return "stopped";
  if(!row.hits)return row.extras?"wrong":"silent";
  return row.hits*5>=row.expected*4?"full":"partial";
}
export function previous(history,key){
  if(!key)return null;
  for(const run of history){
    const row=run.rows.find((item,i)=>pieceKey(refAt(run,i))===key&&statusOf(item)==="full");
    if(row)return row;
  }
  return null;
}

// An allow-list keeps local snapshots, audio, device bindings and performed notes off the wire.
export function submission(state,known=null){
  const {programId:id,name,revision=0,line}=state;
  const history=[],steps=[];
  const sent=new Set(known?.history.map(h=>h.id));
  const confirmed=new Set(known?.steps.map(s=>s.attempt));
  const available=new Set();
  for(const run of state.history){
    if(!run.id||!run.rows.every(r=>r.ref?.remote))continue;
    available.add(run.id);
    if(sent.has(run.id))continue;
    const rows=run.rows.map(({ref,status,hits,expected,extras,accuracy,rhythm,issues})=>
      ({ref,status,hits,expected,extras,accuracy,rhythm,issues}));
    history.push({id:run.id,at:run.at,rows});
  }
  for(const e of state.steps??[]){
    if(available.has(e.id)&&!confirmed.has(e.attempt))steps.push(e);
  }
  return {id,name,revision,refs:line.map(reference),history,steps};
}
export function combine(state,item){
  const other=item.history.map(run=>({...run,rows:run.rows.map(row=>({...row,
    complete:row.status==="full",title:row.ref.title}))}));
  return {...state,dateChoices:{...state.dateChoices,...item.dateChoices},fragments:mergeFragments(state.fragments,item.fragments),bookings:item.period?.bookings??state.bookings,history:enrich(historyOf(state.history,other),item.fragments),steps:stepsOf(state.steps,item.steps)};
}
