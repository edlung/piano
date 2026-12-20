import {stepsOf,pieceKey} from "./programme-events.js";
import {phaseFor} from "./review-progress.js";
import {dayHere,mergeFragments} from "./fragment-events.js";

// A disclosed bar can belong to a different programme. Commit all related
// hints in one local transaction before revealing anything or starting audio.
export function helpTargets(state,options,queue,week,budget){
  const local=[...options.map(o=>({...o,owner:state.programId})),
    ...(state.others??[]).flatMap(p=>queue(p,budget).map(o=>({...o,owner:p.programId})))];
  // Recall is played from memory even if the original recital allowed a score.
  const checks=local.filter(o=>o.row.ref&&(!o.row.ref.reading||o.work.due));
  for(const t of week.results){
    if(t.past||t.ref.reading||t.run||t.helped||checks.some(o=>o.code===t.id))continue;
    checks.push({owner:null,row:{ref:t.ref},issue:{bar:t.bar},work:{assisted:false},code:t.id});
  }
  for(const goal of [...(week.joints??[]),...(week.retention??[])]){
    if(!goal.waiting||goal.reading||goal.helped)continue;
    for(const bar of [goal.last-1,goal.last]){
      if(!checks.some(o=>o.issue.bar===bar&&pieceKey(o.row.ref)===goal.key))
        checks.push({owner:null,row:{ref:goal.ref},issue:{bar},work:{assisted:false}});
    }
  }
  return (ref,first=null,last=first)=>checks.filter(o=>!o.work.assisted&&pieceKey(o.row.ref)===pieceKey(ref)&&
    (first==null||o.issue.bar>=first&&o.issue.bar<=last));
}
export function withHints(state,pending){
  const day=dayHere(),at=Date.now();
  const append=program=>{
    const events=program.steps??[];
    const marks=pending.filter(o=>o.owner===program.programId).map(o=>{
      const bar=o.issue.bar;
      return {attempt:crypto.randomUUID(),at:Math.max(at,(events.at(-1)?.at??0)+1),result:"hint",
        id:o.run.id,slot:o.slot,bar,day,proof:{
          parent:o.work.parent,phase:phaseFor(o.work),first:o.score?.first??bar,last:o.score?.last??bar,
          hand:"both",tempo:o.score?.tempo??o.row.ref.tempo,target:o.row.ref.tempo,reading:false,assisted:true,due:o.work.due||null}};
    });
    if(!marks.length)return program;
    return {...program,steps:stepsOf(events,marks),dirty:!!program.linked||program.dirty};
  };
  // An exercise from the catalogue may not yet have a local score or a run.
  // Keep this evidence with the playing programme, keyed by the same edition.
  const hints=pending.filter(o=>!o.owner).map(o=>{
    const {docId,edition,tempo,reading}=o.row.ref;
    return {uid:crypto.randomUUID(),at,day,ref:{docId,edition,tempo,reading},kind:"hint",first:o.issue.bar,
      last:o.issue.bar,hand:"both",tempo,bridge:false,hold:false,index:0,parents:[],when:""};
  });
  return {...append(state),others:(state.others??[]).map(append),fragments:mergeFragments(state.fragments,hints)};
}
