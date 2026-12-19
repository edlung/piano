import {stablePulse} from "./pulse.js";

// A journal is already scoped to one document and musical edition.
const same=(a,b)=>a.hand===b.hand && a.first===b.first && a.last===b.last;
export function mergeSpeeds(a,b) {
  const rows=[];
  for(const item of [a,b].flatMap(set=>Array.isArray(set)?set:[])) {
    if(!item || !Number.isSafeInteger(item.at) || !Number.isInteger(item.first) || !Number.isInteger(item.last) ||
       item.last<item.first || item.first<0 || !["both","left","right"].includes(item.hand) ||
       !Number.isInteger(item.tempo) || item.tempo<40 || item.tempo>120 || ![0,1,2].includes(item.streak))continue;
    const i=rows.findIndex(row=>same(row,item));
    if(i<0)rows.push(item);
    else if(rows[i].at<item.at)rows[i]=item;
  }
  return rows.sort((a,b)=>b.at-a.at).slice(0,64);
}
export function speedFor(journal,row) {
  return journal?.score===row.score?journal.speeds?.find(r=>same(row,r)):null;
}
const expiry=3*86400000;
export function readyToRaise(record,tempo,now=Date.now()) {
  return record?.tempo===tempo && record.streak===2 && now-record.at<expiry;
}
export function measureSpeed(row,result,previous,interrupted,now=Date.now()) {
  const i=result.insight;
  const valid=!interrupted && i?.score===row.score && same(row,i) && i.mode==="practice" &&
    !i.varied && !i.support && !i.memory && !i.week && !i.duet && !i.passage && stablePulse(result,i);
  const again=previous && same(previous,row) && previous.tempo===row.tempo && now-previous.at<expiry;
  const streak=valid?Math.min(2,1+(again?previous.streak:0)):0;
  const {first,last,hand,tempo}=row;
  const comfortable=streak===2?tempo:previous?.comfortable;
  return {first,last,hand,tempo,streak,at:now,...(Number.isFinite(comfortable)?{comfortable}:{})};
}
