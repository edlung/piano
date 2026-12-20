import {milestones} from "./performance-goal.js";
import {betterDrill,mergeDrills} from "./entry-focus.js";
import {mergeProgram} from "./programme-events.js";
import {mergeClock} from "./practice-clock.js";
import {mergeVariant} from "./edition-merge.js";

// A queue entry carries the edition its writer actually opened. Never infer
// deletions from an unrelated snapshot, a newer cursor, or a wall clock.
const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export const alike=(a,b)=>a===b||canonical(a)===canonical(b);
const ambiguous=Symbol("overlap");
function pick(base,a,b){
  if(alike(a,b)||alike(b,base))return a;
  if(alike(a,base))return b;
  throw ambiguous;
}
function rows(base,a,b,key,limit,resolve=pick){
  const index=items=>{
    const result=new Map();
    if(items!=null&&!Array.isArray(items))throw ambiguous;
    for(const row of items??[]){
      if(!row||!key(row)||result.has(key(row)))throw ambiguous;
      result.set(key(row),row);
    }
    return result;
  };
  const origin=index(base),left=index(a),right=index(b);
  const ids=new Set([...left.keys(),...right.keys()]);
  const merged=[];
  for(const id of [...ids].sort()){
    const row=resolve(origin.get(id),left.get(id),right.get(id));
    if(row)merged.push(row);
  }
  if(merged.length>limit)throw ambiguous;
  return merged;
}
function course(base,a,b){
  if(a&&b&&alike({...a,at:0},{...b,at:0}))return (a.at??0)>(b.at??0)?a:b;
  return pick(base,a,b);
}
function progress(base,a,b){
  if(!a||!b||!a.full||a.full!==b.full||a.entry!==b.entry||a.section!==b.section||
    !alike(a.config,b.config))return pick(base,a,b);
  // A shared take is identified by its result id. The route stores the
  // furthest reached step, never the sum of two replicas' run counters.
  const recent=a.at>b.at||a.at===b.at&&canonical(a)>canonical(b)?a:b;
  const stage=[a.stage,b.stage];
  return {...recent,stage:stage.includes("whole")?"whole":stage.includes("joined")?"joined":"bridge",
    bridge:!!(a.bridge||b.bridge),joined:!!(a.joined||b.joined),qualified:!!(a.qualified||b.qualified),
    runs:Math.max(a.runs??0,b.runs??0)};
}
function task(base,a,b){
  if(!base||!a||!b||base.key!==a.key||base.key!==b.key)return pick(base,a,b);
  // Rescheduling and practising the same exercise are independent decisions.
  const cadence=pick(base.cadence,a.cadence,b.cadence);
  const without=x=>({...x,due:undefined,manual:undefined,cadence:undefined});
  const manual=[a,b].find(x=>x.manual&&x.due!==base.due);
  if(manual&&[a,b].some(x=>x.finished&&x.finished!==base.finished&&!x.manual)){
    const completed=manual===a?b:a;
    return {...completed,cadence,due:manual.due,manual:true};
  }
  if(a.finished&&a.finished===b.finished&&a.result&&b.result&&a.tempo===b.tempo&&
      alike(a.notes,b.notes)&&a.step==="done"&&b.step==="done"){
    const history=rows([],a.history??[],b.history??[],x=>x.id,28);
    const result=[a.result,b.result].sort().at(-1);
    return {...(a.result===result?a:b),cadence,result,history:history.sort((x,y)=>x.day.localeCompare(y.day)).slice(-14),
      due:pick(base.due,a.due,b.due),manual:!!(a.manual||b.manual)};
  }
  const merged=pick(without(base),without(a),without(b));
  return {...merged,cadence,due:pick(base.due,a.due,b.due),manual:pick(base.manual,a.manual,b.manual)};
}
export function mergeBooks(base,a,b,documentFor=null){
  if(alike(a,b))return a??null;
  if(base===undefined)return false;
  if(alike(base,b))return a??null;
  if(alike(base,a))return b??null;
  if(!a||!b||a.format!==1||b.format!==1||!a.source||a.source!==b.source||
      (base&&base.source!==a.source))return false;
  try{
    const edit=x=>x&&[x.level,x.mode,x.span,x.config&&{...x.config,tempo:undefined},x.voicing??17];
    const choice=pick(edit(base),edit(a),edit(b));
    const changed=x=>!alike(edit(base),edit(x))||!alike(x.variants,base?.variants??[]);
    const preferB=changed(a)&&changed(b)&&alike(edit(a),edit(b))?
      canonical([b.first,b.last,b.hand,b.at,b.variants])<canonical([a.first,a.last,a.hand,a.at,a.variants]):
      !alike(choice,edit(a))||(!changed(a)&&changed(b));
    const active=preferB?b:a;
    const out={...active};
    out.config={...active.config,tempo:pick(base?.config?.tempo,a.config?.tempo,b.config?.tempo)};
    out.tomorrow=pick(base?.tomorrow??null,a.tomorrow??null,b.tomorrow??null);
    const [prior,one,two]=[base,a,b].map(v=>v?.practice20??{});
    if(a.practice20||b.practice20){
      const goal=pick(prior.goal,one.goal,two.goal);
      const results=rows(prior.results,one.results,two.results,x=>x.id,160).sort((x,y)=>x.at-y.at||x.id.localeCompare(y.id)).slice(-80);
      const shared=rows(prior.shared,one.shared,two.shared,x=>x.id,4);
      const selected=[a,b].filter(x=>alike(x.practice20?.goal,goal)&&x.config?.tempo===out.config.tempo&&alike(edit(x),choice));
      // Combined changes may have no evaluated target. Never confer an
      // achievement until a target with the new score has been computed.
      const edition=selected.includes(active)?active.practice20?.edition:selected[0]?.practice20?.edition;
      const control=selected.find(x=>x.practice20?.edition===edition)?.practice20?.control;
      const proofs=milestones(prior,one,two);
      const drill=betterDrill(one.drill,two.drill,proofs);
      const program=mergeProgram(prior.program,one.program,two.program);
      out.practice20={goal,edition,control,results,shared,proofs,drill,drills:mergeDrills(one,two),program,clock:mergeClock(one.clock,two.clock)};
    }
    out.assignments=rows(base?.assignments,a.assignments,b.assignments,x=>x.id,64,task);
    // Concurrent pins may have different UUIDs. Only coalesce provably
    // identical targets. Divergent manual dates require an explicit choice.
    const goals=new Map();
    for(const item of out.assignments){
      const prior=goals.get(item.key);
      if(!prior){goals.set(item.key,item);continue;}
      if(!alike(prior.notes,item.notes)||prior.tempo!==item.tempo||prior.manual&&item.manual&&prior.due!==item.due)
        throw ambiguous;
      const recent=(item.finished??"")>(prior.finished??"")?item:prior;
      const chosen=item.manual?item:prior.manual?prior:recent;
      goals.set(item.key,{...recent,id:prior.id,cadence:pick(undefined,item.cadence,prior.cadence),manual:chosen.manual,due:chosen.due,anchor:!!(item.anchor||prior.anchor)});
    }
    out.assignments=[...goals.values()];
    out.sections23=pick(base?.sections23,a.sections23,b.sections23);
    out.tags=rows(base?.tags,a.tags,b.tags,x=>x.first+"-"+x.last,100);
    out.variants=rows(base?.variants,a.variants,b.variants,x=>x.id,16,(root,x,y)=>{
      if(alike(x,y)||alike(root,x)||alike(root,y))return pick(root,x,y);
      let doc;
      try{doc=documentFor?.();}catch{throw ambiguous;}
      const row=mergeVariant(root,x,y,out,alike,doc);
      if(!row)throw ambiguous;
      return row;
    });
    out.journeys=rows(base?.journeys,a.journeys,b.journeys,x=>x.key,32,progress);
    const recents=rows(base?.courses,a.courses,b.courses,x=>x.key,48,course);
    out.courses=recents.sort((x,y)=>(y.at??0)-(x.at??0)).slice(0,24);
    return out;
  }catch(e){
    if(e!==ambiguous)throw e;
    return false;
  }
}
