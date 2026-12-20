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
    checked:entries.length,missed:entries.filter(e=>!e.ok).map(e=>e.bar)};
  if(!error||!take.complete)return decision;
  return {...decision,qualified:false,notes:false,label:"Закрепим вступление",reason:error.text,missedBar:error.bar};
}

export function recentGoal(plan,key=plan?.edition){
  const rows=(Array.isArray(plan?.results)?plan.results:[]).filter(t=>t?.goal===key&&t.rules===2);
  const wins=rows.filter(t=>t.qualified);
  const days=new Set(wins.map(t=>t.day));
  return {rows,wins,confirmed:days.size>=2,latest:rows.at(-1),
    label:days.size>=2?"Подтверждено в другой день":wins.length?"Цель достигнута":
      rows.some(t=>t.complete)?"Сыграно целиком":"Первый контроль впереди"};
}

export function recordControl(plan,take,result,day,at,id){
  if(!take?.goal)return plan;
  const {hits,expected,accuracy,extras,insight}=result;
  const row={id,at,day,rules:2,goal:take.goal,hits,expected,accuracy,extras,rhythm:insight.rhythm,
    mode:insight.mode,hand:insight.hand,misses:Math.max(0,expected-hits),help:!!(insight.support||insight.duet||insight.memory),complete:take.complete,qualified:take.qualified,tempo:take.target,
    reason:take.reason,missedBar:take.missedBar,paused:take.paused,stable:take.stable,reading:take.reading};
  const results=[...(plan?.results??[]).filter(v=>v.id!==id),row].slice(-80);
  return {...plan,edition:take.goal,results};
}
export function satisfied(book,task,count){
  const plan=book?.practice20;
  if(!plan?.edition||!task.full)return false;
  const key=targetFor(plan.goal,task,count).id;
  if(plan.edition!==key)return false;
  const win=recentGoal(plan,key).wins.at(-1);
  return win&&win.at>=task.at;
}
