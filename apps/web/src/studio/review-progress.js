import {addDays} from "./review-calendar.js";
import {stepsOf} from "./programme-events.js";

export const phaseFor=w=>w.due?"recall":w.wins>=2?"context":w.wins?"short2":"short1";
export const slowTempo=target=>Math.max(40,Math.round(target*.8));
export const nextTempo=(current,target)=>Math.min(target,current+Math.max(1,Math.round(target*.05)));
function nextDay(w,day){
  return [3,7].map(n=>addDays(w.origin,n)).find(d=>d>day)??"";
}

// Older attempts are shown as recorded. They cannot prove an independent answer.
function legacy(w,step){
  w.legacy=true;
  if(step.result==="hint"){w.assisted=true;return;}
  if(step.result==="defer"){w.defer=addDays(step.day,1);return;}
  w.defer="";
  const pass=step.result==="win";
  if(w.due){
    w.due=pass?nextDay(w,step.day):"";
    w.finished=pass&&!w.due;
    if(!pass)w.wins=0;
  }else if(!pass)w.wins=0;
  else if(++w.wins===3){
    w.origin=step.day;w.due=addDays(w.origin,1);w.trainedAt=step.at;
  }
  w.assisted=false;
  w.parent=step.attempt;
}

export function progress(steps,id,slot,bar){
  const w={wins:0,due:"",origin:"",defer:"",first:null,answer:null,assisted:false,finished:false,
    parent:null,trainedAt:0,legacy:false,conflict:false,pace:0,hold:false,retry:false};
  const children=new Map();
  for(const e of stepsOf(steps)){
    if(e.id!==id||e.slot!==slot||e.bar!==bar)continue;
    if(!e.proof){legacy(w,e);continue;}
    const a=children.get(e.proof.parent)??[];
    a.push(e);children.set(e.proof.parent,a);
  }
  // A transition consumes one generation. Two successful children of the
  // same parent are alternative evidence of ONE completed stage.
  let parents=[w.parent];
  const visited=new Set();
  while(!w.finished){
    const phase=phaseFor(w);
    const all=parents.flatMap(p=>children.get(p)??[]).filter(e=>!visited.has(e.attempt)&&
      (e.proof.phase===phase||e.proof.phase==="practice")&&(e.proof.due??"")===w.due);
    if(!all.length)break;
    all.forEach(e=>visited.add(e.attempt));
    all.sort((a,b)=>a.at-b.at||a.attempt.localeCompare(b.attempt));
    const hint=all.some(e=>e.result==="hint"||e.proof.assisted);
    w.assisted||=hint;
    for(const e of all){
      const p=e.proof;
      if(e.result==="defer")w.defer=addDays(e.day,1);
      if(p.phase!=="practice")continue;
      if(e.result==="pace"){w.pace=p.tempo;w.hold=p.hand==="both"&&p.tempo<p.target&&!!p.hold;}
      if(e.result==="win"&&p.hand==="both")w.pace=p.hold?p.tempo:nextTempo(p.tempo,p.target);
      if(e.result==="fail")w.pace=p.tempo;
      if(e.result==="win"||e.result==="fail")w.defer="";
    }
    const tries=all.filter(e=>e.proof.phase===phase&&["win","fail"].includes(e.result)&&
      e.proof.hand==="both"&&e.proof.first<=bar&&e.proof.last>=bar&&
      e.proof.tempo===(phase.startsWith("short")?slowTempo(e.proof.target):e.proof.target)&&
      (!w.due||!e.proof.reading&&e.day>=w.due));
    if(!tries.length)break;
    const failures=tries.filter(e=>e.result==="fail");
    const pass=!failures.length;
    const branch=pass?tries:failures;
    const end=branch[0];
    w.defer="";w.pace=0;w.hold=false;
    w.parent=end.attempt;
    parents=branch.map(e=>e.attempt);
    if(w.due){
      w.conflict=(hint&&tries.some(e=>!e.proof.assisted))||(!pass&&tries.length!==failures.length);
      const ok=pass&&!w.assisted&&!w.conflict;
      const answer={pass:ok,assisted:w.assisted,late:end.day>w.due,repeat:w.retry};
      w.first??=answer;w.answer=answer;
      w.due=ok?nextDay(w,end.day):addDays(end.day,1);
      w.finished=!w.due;
      w.retry=!ok;
    }else if(phase==="context"){
      if(pass&&!hint){
        w.wins=3;w.origin=end.day;w.due=addDays(end.day,1);
        w.trainedAt=end.at;w.legacy=false;w.retry=false;
      }else{w.pace=slowTempo(end.proof.target);w.retry=true;}
    }else w.wins=pass?w.wins+1:0;
    w.assisted=false;
  }
  return w;
}
