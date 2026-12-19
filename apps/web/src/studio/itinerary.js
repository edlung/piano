import {plainTask,routeFor,eventId} from "./diary.js";
import {remaining,baseline,phraseEnd,fit,duration,exampleFor} from "./daily-plan.js";
import {previous,overview} from "./journal.js";
import {scope} from "./import-cache.js";
import {weekTask,weekProgress} from "./week-record.js";
import {action,node,hands,rangeName} from "./elements.js";

const titles=new Map();
const titleKey=ref=>scope()+"/"+ref;
export async function localPieces(app) {
  const who=scope(),pieces=new Map();
  for(const entry of await app.recent.list()) {
    if(scope()!==who)return [];
    const draft=await app.drafts.read(entry.id);
    const documentId=draft?.project?.documentId;
    const journal=documentId && previous(documentId);
    if(journal?.goal?.active)titles.set(titleKey(eventId(documentId)),entry.title);
    if(journal?.goal?.active && !pieces.has(documentId))pieces.set(documentId,
      {title:entry.title,local:entry.id,documentId,journal,id:null});
  }
  return [...pieces.values()];
}
export function slotTitle(app,row) {
  const ref=row.route?.ref??row.ref;
  if(ref && app.doc.documentId && ref===eventId(app.doc.documentId))return app.doc.song.title;
  if(ref && titles.has(titleKey(ref)))return titles.get(titleKey(ref));
  const list=overview();
  return list.find(x=>row.project?x.id===row.project:eventId(x.documentId)===ref)?.title||
    (row.project?"Пьеса "+row.project.slice(0,5):"Пьеса · "+(ref??row.score??"").slice(-5));
}
export function makeLine(app,plan) {
  return plan.slice(0,3).map(t=>{
    if(t.unavailable)return {...t.slot,seconds:t.minutes*60};
    const current=t.documentId===app.doc.documentId;
    titles.set(titleKey(eventId(t.documentId)),t.title);
    const first=t.due?t.point.bar:t.rank===1?t.journal.bridge.bar:t.full?0:t.journal.opening?.first??0;
    const last=current?phraseEnd(app.doc,first):first===t.journal.opening?.first?t.journal.opening.last:first;
    return {project:t.id??(current?app.library.linked()?.id:null)??null,score:t.journal.score,
      ref:eventId(t.documentId),example:current?exampleFor(app):null,tempo:t.journal.goal.tempo,
      first,last:t.full?Math.max(0,parseInt(t.journal.score)-1):last,
      hand:t.due && hands[t.point.hand]?t.point.hand:"both",seconds:t.minutes*60,full:!!t.full};
  });
}
export function enqueue(row,line) {
  const slot=line[0];
  if(!slot)return routeFor({...row,closed:true},{line:[],until:0,promise:null,cause:"done"});
  const target=slot.task??{project:slot.project,score:slot.score,example:slot.example,first:slot.first,last:slot.last,
    hand:slot.hand,mode:slot.full?"practice":"wait",lead:slot.full,week:null,index:0,aim:"piece",
    tempo:slot.full?slot.tempo:Math.max(40,slot.tempo-15),target:slot.tempo,block:slot.full?"recital":"phrase"};
  const {id,steps,elapsed,minutes,started,changed}=row;
  return {...target,id,steps,elapsed,minutes,started,changed,style:row.style,level:row.level,closed:false,deferred:false,
    route:{line,until:0,intent:"queue",origin:"queue",ref:slot.ref,join:slot.join??false,previous:slot.previous??null}};
}
export function moveTo(row,index,skip=false) {
  const line=row.route.line.slice();
  if(!skip) {
    const seconds=row.route.until?row.route.until-row.elapsed:line[0].seconds;
    line[0]={...line[0],seconds:Math.max(1,seconds),task:plainTask(row),previous:row.route.previous,join:row.route.join};
    line.unshift(...line.splice(index,1));
  } else {
    line.shift();
    if(line.length) {
      const share=Math.floor(remaining(row)/line.length);
      for(const [i,item] of line.entries())line[i]={...item,seconds:Math.max(1,share+Number(i<remaining(row)%line.length))};
    }
  }
  return enqueue(row,line);
}
export function prepareSlot(app,row) {
  const slot=row.route?.line?.[0];
  if(!slot || row.route.until)return row;
  const {doc}=app;
  const until=row.elapsed+Math.min(remaining(row),slot.seconds);
  let task=routeFor(row,{until});
  if(!slot.task && row.route.intent==="queue") {
    const plan=app.guide.current();
    const layout=plan.layout;
    if(!layout.parts.has(task.first) && !slot.full)task.first=layout.first;
    if(plan.chosenBy==="manual" && app.guide.lastChoice()>=(row.started-86400000)) {
      const {anchor,hand,tempo}=plan.choice;
      task={...task,block:"phrase",mode:"wait",lead:false,first:anchor,hand,target:tempo,tempo:Math.max(40,tempo-15)};
      return {...task,last:phraseEnd(doc,anchor)};
    }
    if(!slot.full)task.last=phraseEnd(doc,task.first);
  }
  if(!slot.task && row.block!=="review" && !row.route.promise && row.route.intent==="queue") {
    const week=app.checkpoints.week();
    const index=week?weekProgress(week).next:null;
    const next=week && weekTask(week,index,week.focus?.leadIn!==false);
    if(next) {
      const goal={...task,block:"week",index,week:week.id,first:next.first,last:next.last,hand:next.hand,
        mode:next.mode,tempo:next.tempo,target:next.tempo,lead:next.leadIn};
      if(duration(doc,goal)<=until-row.elapsed)task=goal;
    }
  }
  return task;
}
export function afterSlot(doc,next,passed) {
  const line=next.route?.line;
  if(!line?.length)return next;
  if(!remaining(next))return next;
  if(next.closed || !fit(doc,next) || (passed && next.block==="recital" && duration(doc,next)>next.route.until-next.elapsed))
    return moveTo(next,1,true);
  return next;
}
// The last compulsory task is complete. Leave a single, optional rhythm
// exercise in the same session. Finishing it never re-enqueues the recital.
export function optionalPractice(doc,played,next) {
  if(!next.closed || played.block!=="recital" || next.route?.promise || !remaining(next))return next;
  const notes=doc.onsetsIn(0,doc.endBeat(),"both");
  if(!notes.length)return next;
  const first=doc.barIndexAtBeat(notes.reduce((beat,n)=>Math.min(beat,n.startBeat),Infinity));
  const last=phraseEnd(doc,first);
  const hand=notes.some(n=>n.hand==="right" && doc.barIndexAtBeat(n.startBeat)<=last)?"right":"left";
  const extra={...played,elapsed:next.elapsed,steps:next.steps,closed:false,aim:"time",hand,first,last,block:"review",
    mode:"practice",lead:true,week:null,tempo:Math.max(40,played.target-10),deferred:false,
    route:{ref:played.route?.ref,intent:"progress",cause:"done",origin:"practice",line:[],until:0}};
  return duration(doc,extra)<=remaining(extra)?extra:next;
}
export function queueControls(parent,app,row,select) {
  const line=row.route?.line;
  if(!line?.length)return;
  const group=node("div",parent,"","queueControls");
  node("small",group,"Очередь · осталось пьес "+line.length+" · "+slotTitle(app,row));
  for(let i=1;i<line.length;i++) {
    const item=line[i];
    action(group,"Сначала · "+slotTitle(app,item)+" · "+Math.ceil(item.seconds/60)+" мин",()=>select(moveTo(row,i)));
  }
  if(line.length>1)action(group,"Пропустить пьесу",()=>select(moveTo(row,1,true)));
}
export function beginLine(app,profile,minutes,plan,saved) {
  const timer=saved&&!saved.closed?saved:baseline(profile,minutes);
  return enqueue(timer,makeLine(app,plan));
}
export function choiceLabel(app,row) {
  return row.block==="course"?"Курс · шаг "+row.index:slotTitle(app,row)+" · "+rangeName(row.first,row.last)+" · "+row.tempo+" %";
}
