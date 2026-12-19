import {keep,makeJournal,previous} from "./journal.js";
import {loadHistory} from "../practice-history.js";
import {action,node,hands} from "./elements.js";
import {routeFor,plainTask} from "./diary.js";
import {speedFor,measureSpeed,readyToRaise} from "./speed-record.js";
import {bounds,duration,remaining} from "./daily-plan.js";

// The target stays in a regular control cursor. A practice-speed pass
// never earns the target, even if the pupil drags the slider at the end.
export function paced(row) {
  return row.block==="review" && row.mode==="practice" && row.route?.back?.block==="control" && !row.deferred;
}
export function backToControl(row) {
  const back=row.route.back;
  return routeFor({...row,...back,steps:row.steps,changed:row.changed,minutes:row.minutes,elapsed:row.elapsed},
    {...row.route,back:null,intent:"progress",failures:0});
}
export function pacedTask(control,tempo,hand=control.hand) {
  return routeFor({...control,block:"review",tempo,hand,mode:"practice",lead:true,deferred:false},
    {back:plainTask(control),intent:"warmup",failures:0});
}
function rate(doc,row,tempo) {
  const {start,end}=bounds(doc,row);
  const constant=!doc.timeMap.tempoEvents?.some(e=>e.beat>start && e.beat<end);
  const bpm=Math.round(.6*tempo/doc.timeMap.secondsPerBeatAt(start));
  return tempo+" %"+(constant?" · "+bpm+" уд/мин":"");
}
function fits(doc,row) {
  return duration(doc,row)<=Math.min(remaining(row),row.route?.until?row.route.until-row.elapsed:Infinity);
}
export function recordSpeed(app,row,result,interrupted) {
  const journal=makeJournal(app,loadHistory(localStorage),{score:row.score});
  const entry=measureSpeed(row,result,speedFor(journal,row),interrupted);
  keep(app.doc.documentId,{...journal,speeds:[entry,...(journal.speeds??[])]});
  return entry;
}
export function tempoControls(parent,app,row,resume,played=null) {
  const {doc}=app;
  if(!paced(row) && !["phrase","control"].includes(row.block))return;
  if(row.week || row.deferred || row.target<=40)return;
  const active=paced(row);
  const control=active?backToControl(row):{...row,block:"control",lead:true,mode:"practice",tempo:row.target,hand:"both"};
  const hand=played?.block==="phrase" && played.first===row.first?played.hand:row.hand;
  const record=speedFor(previous(doc.documentId),{...row,hand});
  const last=record?.comfortable??record?.tempo??row.target-15;
  const start=Math.min(Math.max(40,row.target-5),Math.max(40,last));
  const step=active?row:pacedTask(control,start,hand);
  if(!active && !fits(doc,step))return;
  const group=node("div",parent,"","tempoSteps");
  const speed=rate(doc,row,step.tempo);
  if(!active) {
    const overdue=record?.comfortable && Date.now()-record.at>=3*86400000;
    action(group,(overdue?"Проверить после перерыва":record?"Продолжить в ритме":"По ступеням")+" · "+speed,
      ()=>resume(step));
    if(record?.comfortable)node("small",group,hands[hand]+" · Устойчивый темп "+record.comfortable+" %");
    return;
  }
  const canRaise=readyToRaise(record,row.tempo);
  const cold=record && Date.now()-record.at>=3*86400000;
  node("small",group,hands[hand]+" · "+speed+" → "+rate(doc,row,row.target)+
    " · Ровных проходов "+(cold?0:record?.streak??0)+"/2");
  if(cold)node("small",group,"После перерыва проверьте устойчивость темпа заново.");
  const faster=Math.min(row.target,row.tempo+5);
  const adjust=tempo=>({...row,tempo,route:{...row.route,intent:"progress",failures:0}});
  if(canRaise)action(group,"Поднять до "+faster+" %",()=>resume(faster===row.target?control:adjust(faster)),"speedUp");
  else node("small",group,"Чтобы ускориться, сыграйте от 4 нот дважды без лишних. Точность от 90 %, ритм и плавность от 85 %.");
  if(row.tempo>40) {
    const slower=adjust(Math.max(40,row.tempo-5));
    if(fits(doc,slower))action(group,"Медленнее · "+slower.tempo+" %",()=>resume(slower));
  }
  if(row.last>row.first)action(group,"Сократить до такта "+(row.first+1),()=>resume({...row,last:row.first}));
  if(fits(doc,control))action(group,"К контролю · "+row.target+" %",()=>resume(control));
}
