import {recentGoal,targetFor} from "./performance-goal.js";
import {addDays} from "./review-calendar.js";
import {rangeName} from "./elements.js";

export function entryReason(row,plan){
  const delayed=plan?.drill?.id===row?.id&&plan?.drill?.due;
  if(Number.isInteger(row?.missedBar)&&(!row.reading||delayed))
    return "Такт "+(row.missedBar+1)+(delayed?" · проверка без помощи":" · вступление наизусть");
  return row?.reason;
}
export function pendingEntry(plan,day,key=plan?.edition){
  const latest=recentGoal(plan,key).rows.slice().reverse().find(row=>row.complete);
  if(!latest?.complete||latest.qualified||!Number.isInteger(latest.missedBar)||latest.missedBar<0)return null;
  const goal=plan.goal;
  if(!Array.isArray(goal?.entries)||!goal.entries.includes(latest.missedBar))return null;
  const state=plan.drill?.id===latest.id?plan.drill:null;
  if(state?.done||state?.due>day)return null;
  const bar=latest.missedBar,context=!!state?.due||state?.wins>=2;
  const first=Math.max(0,bar-(context?2:1));
  const label=state?.due?"Проверить без помощи":context?"Сыграть в контексте":"Повторить вход";
  return {id:latest.id,key,bar,first,last:bar,context,hand:latest.finger,ms:latest.offset,reading:latest.reading,
    reason:entryReason(latest,plan),label:label+" · "+rangeName(first,bar),wins:state?.wins??0,due:state?.due};
}
export function entryTask(book,count,day){
  const plan=book?.practice20;
  const issue=pendingEntry(plan,day);
  if(!issue||issue.bar>=count)return null;
  const task=[plan.control,...(book.journeys??[])].find(t=>t?.full&&t.source===book.source&&
    targetFor(plan.goal,t,count).id===issue.key);
  return task?{issue,journey:{...task,stage:"whole"}}:null;
}
export function nextDrill(prev,issue,pass,day,at){
  const base={id:issue.id,at,day};
  if(prev?.id!==issue.id)prev=null;
  if(issue.due){
    const first=prev?.first??{pass,day,at};
    return {...base,first,wins:0,done:pass};
  }
  if(issue.context&&pass)return {...base,wins:2,due:addDays(day,1),first:prev?.first};
  return {...base,first:prev?.first,wins:pass?Math.min(2,issue.wins+1):0};
}
export function betterDrill(a,b,results){
  if(!a||!b)return a||b;
  if(a.id!==b.id){
    const when=id=>results.find(t=>t.id===id)?.at??0;
    if(when(a.id)!==when(b.id))return when(a.id)>when(b.id)?a:b;
  }
  const rank=x=>x.done?4:x.due?3:x.wins??0;
  if(a.id===b.id&&rank(a)!==rank(b)&&a.day===b.day&&!!a.first===!!b.first)return rank(a)>rank(b)?a:b;
  return a.at>b.at||a.at===b.at&&JSON.stringify(a)>JSON.stringify(b)?a:b;
}
export function proofText(progress){
  return progress.label+(progress.confirmedOn?" · "+progress.confirmedOn:"");
}
