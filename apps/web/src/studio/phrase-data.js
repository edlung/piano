import {addExpression} from "./expression.js";

// The temporary view and explicitly recorded takes share the same note ids,
// bar indices and playback time base. Only explicit takes are written to disk.
export function referenceFor(doc,attempt,notes) {
  return notes.map(n=>{
    const time=attempt.secondsAt(doc.timeMap,n.startBeat);
    return {id:n.id,pitch:n.pitch,velocity:n.velocity,hand:n.hand,beat:n.startBeat,
      bar:doc.barIndexAtBeat(n.startBeat),time,
      length:Math.max(.025,attempt.secondsAt(doc.timeMap,n.startBeat+n.durationBeats)-time)};
  });
}

export function reviewAttempt(doc,state,practice,mode,hand,tempo,partial=false) {
  const {attempt}=state;
  const {evaluation}=practice;
  const notes=attempt.notes??[];
  // A stopped attempt has no judgement for keys beyond the stop position.
  const target=partial ? notes.filter(n=>evaluation.judgedNoteIds.has(n.id)) : notes;
  const reference=referenceFor(doc,attempt,target);
  const played=[];
  for(const n of reference) {
    const offset=evaluation.timingErrorsByNote.get(n.id);
    if(!Number.isFinite(offset)) continue;
    const beat=n.beat+offset;
    const delta=mode==="practice" ? attempt.secondsAt(doc.timeMap,beat)-n.time : 0;
    played.push({expectedId:n.id,bar:n.bar,pitch:n.pitch,time:Math.max(0,n.time+delta),
      delta,offset,length:Math.min(.36,n.length),velocity:82});
  }
  for(const {pitch,beat} of practice.extraNotes) {
    const bar=doc.barIndexAtBeat(Math.max(attempt.start,beat));
    played.push({pitch,bar,time:Math.max(0,attempt.secondsAt(doc.timeMap,beat)),length:.18,velocity:75});
  }
  if(!reference.length && !played.length) return null;
  const row={document:doc.documentId,revision:doc.revision,version:doc.version,title:doc.song.title,
    reference,notes:played,hand,tempo,mode,partial,live:true};
  addExpression(row,doc,state);
  return row;
}

// Same 0.14-quarter-note timing tolerance as the trainer's rhythm map. In
// wait mode a held cursor cannot indicate whether the player was early/late.
export function groupPerformance(row) {
  const groups=new Map(), byId=new Map();
  function add(bar,item) {
    if(!Number.isInteger(bar) || bar<0) return;
    const part=groups.get(bar)??{index:bar,events:[],errors:0,weight:0};
    part.events.push(item);
    if(item.kind!=="hit") {
      part.errors++;
      part.weight+=item.kind==="miss" ? 1 : item.kind==="extra" ? .7 : .55;
    }
    groups.set(bar,part);
  }
  for(const actual of row.notes) {
    if(actual.expectedId!=null) byId.set(actual.expectedId,actual);
    else add(actual.bar,{kind:"extra",time:actual.time,actual,pitch:actual.pitch});
  }
  for(const ref of row.reference) {
    const actual=byId.get(ref.id);
    const kind=!actual?"miss":row.mode!=="practice" || Math.abs(actual.offset)<=.14 ?
      "hit":actual.offset<0?"early":"late";
    add(ref.bar,{kind,time:ref.time,ref,actual,pitch:ref.pitch});
  }
  const bars=[...groups.values()].sort((a,b)=>a.index-b.index);
  for(const b of bars) {
    b.events.sort((a,c)=>a.time-c.time || a.pitch-c.pitch);
    b.weight/=Math.sqrt(b.events.length);
  }
  return bars;
}

export function hardest(bars) {
  return bars.reduce((best,b,i)=>b.weight>bars[best].weight?i:best,0);
}

export function canTrain(row,bar,doc) {
  if(!doc.song || doc.documentId!==row.document || row.revision!==doc.revision ||
      (row.live && row.version!==doc.version) || bar.index>=doc.barCount()) return false;
  const notes=doc.onsetsIn(doc.beatAtBarIndex(bar.index),doc.beatAtBarIndex(bar.index+1),row.hand);
  if(!notes.length) return false;
  const current=new Map(notes.map(n=>[n.id,n]));
  return bar.events.every(({ref})=>!ref || (current.get(ref.id)?.pitch===ref.pitch &&
    Math.abs(current.get(ref.id).startBeat-ref.beat)<1e-5));
}

export function timingLabel(event,mode) {
  if(event.kind==="miss") return "Пропуск";
  if(event.kind==="extra") return "Лишняя";
  if(mode!=="practice") return "Верно";
  const ms=Math.round(event.actual.delta*1000);
  if(!ms) return "Вовремя";
  return (ms<0?"Раньше на ":"Позже на ")+Math.abs(ms)+" мс";
}
