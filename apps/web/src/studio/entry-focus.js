import {recentGoal,targetFor} from "./performance-goal.js";
import {addDays} from "./review-calendar.js";
import {rangeName} from "./elements.js";

export function entryReason(row,plan){
  const delayed=plan?.drill?.id===row?.id&&plan?.drill?.due;
  if(Number.isInteger(row?.missedBar)&&(!row.reading||delayed))
    return "Такт "+(row.missedBar+1)+(delayed?" · проверка без помощи":" · вступление наизусть");
  return row?.reason;
}
export function drillFor(plan,id,bar){
  const current=plan?.drill;
  const matches=t=>t?.id===id&&(t.bar===bar||t.bar==null);
  return matches(current)?current:plan?.drills?.find(matches);
}
export function mergeDrills(...plans){
  const all=new Map();
  for(const p of plans)for(const row of [...(Array.isArray(p?.drills)?p.drills:[]),p?.drill]){
    if(!row?.id)continue;
    const key=JSON.stringify([row.id,row.bar]);
    all.set(key,betterDrill(row,all.get(key),[]));
  }
  return [...all.values()].sort((a,b)=>b.at-a.at||a.bar-b.bar).slice(0,256);
}
export function storeDrill(plan,drill){
  return {...plan,drill,drills:mergeDrills(plan,{drill})};
}
export function entryQueue(plan,day,key=plan?.edition,all=false){
  const rows=recentGoal(plan,key).rows.filter(r=>r.complete);
  const latest=rows.at(-1);
  if(!latest||latest.qualified||!Array.isArray(plan?.goal?.entries))return [];
  const failed=Array.isArray(latest.checks)?latest.checks.filter(e=>!e.ok):
    [{bar:latest.missedBar,finger:latest.finger,ms:latest.offset}];
  const list=[];
  for(const {bar,finger,ms} of failed){
    if(!Number.isInteger(bar)||bar<0||!plan.goal.entries.includes(bar))continue;
    const state=drillFor(plan,latest.id,bar);
    if(state?.done&&!state?.due)continue;
    const when=state?.defer||state?.due;
    if(!all&&when>day)continue;
    const context=!!state?.due||state?.wins>=2;
    const first=Math.max(0,bar-(context?2:1));
    const label=state?.due?"Проверить без помощи":context?"Сыграть в контексте":"Повторить вход";
    const returned=rows.slice(0,-1).some(r=>r.checks?.some(c=>c.bar===bar&&c.ok)||
      drillFor(plan,r.id,bar)?.done);
    const reason=!latest.reading||state?.due?entryReason({...latest,missedBar:bar},{drill:state}):
      bar===latest.missedBar?latest.reason:"Такт "+(bar+1)+" · "+(ms==null?"неполное вступление":"проверьте ритм");
    list.push({id:latest.id,key,bar,first,last:bar,context,hand:finger,ms,reading:latest.reading,
      reason:(returned?"Ошибка вернулась · ":"")+(state?.due<day?"Пропущен день · ":"")+reason,
      label:label+" · "+rangeName(first,bar),wins:state?.wins??0,due:state?.due,when,
      priority:state?.manual?4:state?.due?3:state&&!state.defer?2:1,at:state?.at||0});
  }
  return list.sort((a,b)=>b.priority-a.priority||b.at-a.at||a.bar-b.bar);
}
export function pendingEntry(plan,day,key=plan?.edition){
  return entryQueue(plan,day,key)[0]??null;
}
export function entryTask(book,count,day,fits=null){
  const plan=book?.practice20;
  const list=entryQueue(plan,day);
  const issue=fits&&list[0]?.priority===1?list.find(fits)??list[0]:list[0];
  if(!issue||issue.bar>=count)return null;
  const task=[plan.control,...(book.journeys??[])].find(t=>t?.full&&t.source===book.source&&
    targetFor(plan.goal,t,count).id===issue.key);
  return task?{issue,journey:{...task,stage:"whole"}}:null;
}
export function nextDrill(prev,issue,pass,day,at){
  if(prev?.id!==issue.id||prev?.bar!=null&&prev.bar!==issue.bar)prev=null;
  const base={id:issue.id,bar:issue.bar,at:Math.max(at,(prev?.at||0)+1),day,
    attempt:globalThis.crypto.randomUUID(),parent:prev?.attempt,manual:!!prev?.manual};
  if(issue.due){
    const first=prev?.first??{pass:pass&&!prev?.assisted,day,at,late:issue.due<day};
    const origin=prev?.origin??addDays(issue.due,-1);
    const due=pass?[3,7].map(days=>addDays(origin,days)).find(date=>date>day):undefined;
    return {...base,first,origin,wins:0,done:pass,due,manual:false};
  }
  if(issue.context&&pass)return {...base,wins:2,origin:day,due:addDays(day,1),first:prev?.first,manual:false};
  return {...base,first:prev?.first,wins:pass?Math.min(2,issue.wins+1):0};
}
export function betterDrill(a,b,results){
  if(!a||!b)return a||b;
  if(a.id!==b.id){
    const when=id=>results.find(t=>t.id===id)?.at??0;
    if(when(a.id)!==when(b.id))return when(a.id)>when(b.id)?a:b;
  }
  if(a.parent&&a.parent===b.attempt)return a;
  if(b.parent&&b.parent===a.attempt)return b;
  return a.at>b.at||a.at===b.at&&JSON.stringify(a)>JSON.stringify(b)?a:b;
}
export function proofText(progress){
  return progress.label+(progress.confirmedOn?" · "+progress.confirmedOn:"");
}
