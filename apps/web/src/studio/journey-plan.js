import {readRange} from "./piano-book.js";

export const stages={bridge:"Переход",joined:"Две части подряд",whole:"Контроль целиком"};
export function journeys(book,count){
  return (Array.isArray(book?.journeys)?book.journeys:[]).filter(t=>readRange(t,count)&&
    Number.isInteger(t.split)&&t.split>t.first&&t.split<=t.last&&t.source===book.source&&
    Number.isInteger(t.tempo)&&t.tempo>=40&&t.tempo<=120&&Object.hasOwn(stages,t.stage)&&
    typeof t.key==="string"&&typeof t.score==="string"&&typeof t.mode==="string"&&
    [0,1,2].includes(t.level)&&Number.isInteger(t.span)&&t.span>=5&&t.span<=12).slice(0,32);
}
export function neighbours(parts,tags,first,last,count){
  if(count<2)return null;
  const all=[...tags,...parts];
  const here=all.find(p=>p.first===first&&p.last===last)??all.find(p=>p.first<=first&&p.last>=first)??{first,last};
  const next=all.find(p=>p.first===here.last+1);
  const prior=all.find(p=>p.last===here.first-1);
  if(prior&&(!next||tags.includes(prior)&&!tags.includes(next)))
    return {first:prior.first,split:here.first,last:here.last};
  if(next)return {first:here.first,split:next.first,last:next.last};
  if(first===last)return {first:Math.max(0,first-1),split:Math.max(first,1),last:Math.max(first,1)};
  return {first,split:Math.ceil((first+last)/2),last};
}
export function stepRange(task,count){
  const {first,last,split,stage}=task;
  if(stage==="whole")return {first:0,last:count-1};
  if(stage==="joined")return {first,last};
  return {first:Math.max(first,split-2),last:Math.min(last,split+1)};
}
export function assessStep(task,result,tempo,helper=false,strict=false,entry=null){
  const {insight:info}=result;
  const timing=info?.transitions?.find(t=>t.bar===task.split-1);
  const practice=info?.mode==="practice"&&info.hand==="both"&&!info.duet&&!info.support&&!info.memory;
  if(task.stage==="whole"&&!helper&&info?.recital?.rules===2){
    const passed=!!info.recital.qualified;
    return {passed,task:{...task,runs:(task.runs??0)+Number(passed),
      failures:passed?0:Math.min(2,(task.failures??0)+1),qualified:!!(passed||task.qualified)}};
  }
  const validEntry=entry?entry.ok:result.hits===result.expected;
  const complete=!!(validEntry&&result.expected>0&&result.hits>0&&practice&&!helper&&tempo===task.tempo&&
    result.accuracy>=85&&result.extras<=Math.floor(result.expected*.1)&&
    (task.stage==="whole"?info.recital?.complete:!info.recital&&(!strict||timing&&Math.abs(timing.ms)<=85)));
  if(helper)return {task,passed:false};
  const next={...task,failures:complete?0:Math.min(2,(task.failures??0)+1)};
  if(complete){
    if(task.stage==="bridge"){next.bridge=true;next.stage="joined";}
    else if(task.stage==="joined"){next.joined=true;next.stage="whole";}
    else{
      next.runs=(task.runs??0)+1;
      if(info.recital.qualified)next.qualified=true;
    }
  }
  return {task:next,passed:complete};
}
