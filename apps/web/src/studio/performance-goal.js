import {entryCheck} from "./entry-check.js";

// A frozen target, independent of the exercise selected in the map.
export function targetFor(goal,task,count){
  const entries=[...new Set((Array.isArray(goal?.entries)?goal.entries:[])
    .filter(i=>Number.isInteger(i)&&i>=0&&i<count))].sort((a,b)=>a-b).slice(0,32);
  const reading=!!goal?.reading;
  const id=JSON.stringify([2,task.full,task.mode,task.level,task.span,task.tempo,reading,entries]);
  return {id,entries,reading};
}
export function judgeControl(take,review,target){
  if(!target)return take;
  const entries=target.entries.map(i=>entryCheck(review,i,true));
  const error=entries.find(e=>!e.ok);
  const decision={...take,rules:2,goal:target.id,reading:target.reading,entry:error??entries[0],
    checked:entries.length,checks:entries.map(({ok,finger,ms},i)=>({bar:target.entries[i],ok,finger,ms})),
    missed:target.entries.filter((_,i)=>!entries[i].ok)};
  if(!error||!take.complete)return decision;
  return {...decision,qualified:false,notes:false,label:"Закрепим вступление",reason:error.text,missedBar:decision.missed[0]};
}

// Preserve only the proof of two separate successful days, the newest win
// and the latest attempt per edition, even after detailed history rotates.
export function milestones(...plans){
  const archive=new Map();
  for(const plan of plans)for(const list of [plan?.proofs,plan?.results]){
    if(!Array.isArray(list))continue;
    for(const t of list){
      if(!t?.id||t.rules!==2||!t.goal||!t.day||!Number.isFinite(t.at))continue;
      archive.set(t.id,t);
    }
  }
  const sorted=[...archive.values()].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
  const keep=new Map();
  for(const row of sorted){
    const state=keep.get(row.goal)??{};
    state.latest=row;
    if(row.complete)state.control=row;
    if(row.qualified){
      state.first??=row;
      if(state.first.day!==row.day)state.second??=row;
      state.win=row;
    }
    keep.set(row.goal,state);
  }
  return [...new Set([...keep.values()].flatMap(r=>[r.first,r.second,r.win,r.control,r.latest]).filter(Boolean))];
}
export function recentGoal(plan,key=plan?.edition){
  const map=new Map();
  for(const list of [plan?.proofs,plan?.results])if(Array.isArray(list))for(const t of list){
    if(t?.goal===key&&t.rules===2&&t.id)map.set(t.id,t);
  }
  const rows=[...map.values()].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
  const wins=rows.filter(t=>t.qualified);
  const confirmedOn=wins.find(t=>t.day!==wins[0].day)?.day;
  const latest=rows.at(-1);
  return {rows,wins,confirmed:!!confirmedOn,confirmedOn,latest,
    label:confirmedOn?"Подтверждено в другой день":wins.length?"Цель достигнута":
      rows.some(t=>t.complete)?"Сыграно целиком":"Первый контроль впереди"};
}

export function recordControl(plan,take,result,day,at,id){
  if(!take?.goal)return plan;
  const {hits,expected,accuracy,extras,insight}=result;
  const row={id,at,day,rules:2,goal:take.goal,hits,expected,accuracy,extras,rhythm:insight.rhythm,
    mode:insight.mode,hand:insight.hand,misses:Math.max(0,expected-hits),help:!!(insight.support||insight.duet||insight.memory),complete:take.complete,qualified:take.qualified,tempo:take.target,
    checks:take.checks,reason:take.reason,missedBar:take.missedBar,finger:take.entry?.finger,offset:take.entry?.ms,paused:take.paused,stable:take.stable,reading:take.reading};
  const results=[...(plan?.results??[]).filter(v=>v.id!==id),row].slice(-80);
  return {...plan,edition:take.goal,results,proofs:milestones(plan,{results:[row]})};
}
export function satisfied(book,task,count){
  const plan=book?.practice20;
  if(!plan?.edition||!task.full)return false;
  const key=targetFor(plan.goal,task,count).id;
  if(plan.edition!==key)return false;
  const win=recentGoal(plan,key).wins.at(-1);
  return win&&win.at>=task.at;
}
