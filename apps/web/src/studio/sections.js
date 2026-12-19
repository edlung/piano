import {boundaries} from "./passages.js";
import {plainTask,routeFor} from "./diary.js";

export function hasLink(doc,bar) {
  if(bar<0 || bar+1>=doc.barCount())return false;
  const notes=doc.onsetsIn(doc.beatAtBarIndex(bar),Math.min(doc.endBeat(),doc.beatAtBarIndex(bar+2)),"both");
  return boundaries(notes,b=>doc.barIndexAtBeat(b)).some(p=>p.bar===bar);
}

export function isLink(row) {
  const source=row.route?.previous;
  return row.block==="control" && row.route?.join && row.last===row.first+1 &&
    source?.first===row.last && source.last>=row.last;
}

// Keep the finished section in the existing portable cursor while checking
// its left edge. Normal joins store the preceding (not following) phrase.
export function sectionStep(row,doc,fits) {
  if(!row.route?.ref || row.hand!=="both")return null;
  if(isLink(row)) {
    const section=row.route.previous;
    const finish=routeFor({...row,first:section.first,last:section.last},{previous:null,join:true});
    // Join pairs of eight-bar sections when there is time to play them.
    if((section.last+1)%16===0 && section.first===section.last-7) {
      const wider={...finish,first:section.first-8};
      if(fits(wider))return {offer:wider};
    }
    return {resume:finish};
  }
  if(!row.route.join || row.first===0 || row.first%8!==0 || row.last-row.first>=8 ||
    !hasLink(doc,row.first-1))return null;
  const link=routeFor({...row,first:row.first-1,last:row.first,lead:true,mode:"practice",tempo:row.target},
    {join:true,previous:plainTask(row),failures:0});
  return {offer:link};
}

export function sections(doc,marks,tempo,late,offset=0) {
  const records=marks.filter(m=>m.tempo===tempo);
  const result=[];
  for(let start=offset;start<Math.min(doc.barCount(),offset+64);start+=8) {
    const last=Math.min(doc.barCount()-1,start+7);
    const active=new Set(doc.onsetsIn(doc.beatAtBarIndex(start),Math.min(doc.endBeat(),doc.beatAtBarIndex(last+1)),"both")
      .map(n=>doc.barIndexAtBeat(n.startBeat)));
    const covered=[...active].filter(b=>records.some(r=>r.first<=b && r.last>=b)).length;
    const joined=records.some(r=>r.first<=last && r.last>last);
    const link=!hasLink(doc,last)?null:late?.bar===last?"Задержка":joined?"Проверен":"Ещё не проверяли";
    result.push({first:start,last,covered,total:active.size,link});
  }
  return result;
}
