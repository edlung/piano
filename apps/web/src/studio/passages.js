// Group near-simultaneous strikes. Only compare the last onset before a
// bar line with the first onset after it. Written rests are not hesitations.
export function boundaries(notes,barAtBeat) {
  const groups=[];
  for(const note of [...notes].sort((a,b)=>a.startBeat-b.startBeat)){
    const bar=barAtBeat(note.startBeat);
    let group=groups.at(-1);
    if(!group || group.bar!==bar || note.startBeat-group.beat>.035) {
      group={bar,beat:note.startBeat,end:note.startBeat,ids:[]};
      groups.push(group);
    }
    group.ids.push(note.id);
    group.end=Math.max(group.end,note.startBeat+note.durationBeats);
  }
  const pairs=[];
  for(let i=1;i<groups.length;i++){
    const before=groups[i-1],after=groups[i];
    if(after.bar!==before.bar+1 || after.beat-before.end>.5 || after.beat-before.beat>2) continue;
    pairs.push({bar:before.bar,before,after,startBeat:before.beat,
      endBeat:Math.min(groups[i+1]?.beat??Infinity,after.beat+1,Math.max(after.end,after.beat+.5))});
  }
  return pairs;
}

export function timingAtLines(notes,errors,barAtBeat,secondsAt,mode) {
  if(mode!=="practice") return [];
  function delay(group) {
    const values=group.ids.map(id=>errors.get(id)).filter(Number.isFinite);
    if(values.length!==group.ids.length) return null;
    const avg=values.reduce((s,v)=>s+v,0)/values.length;
    return secondsAt(group.beat+avg)-secondsAt(group.beat);
  }
  const result=[];
  for(const {bar,before,after} of boundaries(notes,barAtBeat)){
    const a=delay(before),b=delay(after);
    if(a==null || b==null) continue;
    // Compare errors against the nominal onset of each chord in its own tempo segment.
    const ms=Math.round((b-a)*1000);
    if(Number.isFinite(ms)) result.push({bar,ms});
  }
  return result;
}

export function recurringBoundary(rows) {
  const counts=new Map();
  for(const r of [...rows].reverse()) {
    if(r.partial || r.insight?.mode!=="practice" || r.insight?.passage?.short) continue;
    for(const point of r.insight.transitions??[]) {
      if(!Number.isInteger(point?.bar) || !Number.isFinite(point.ms)) continue;
      const hand=r.insight.hand;
      const k=JSON.stringify([point.bar,hand,r.tempo]);
      const v=counts.get(k)??{bar:point.bar,hand,tempo:r.tempo,ms:point.ms,late:0,count:0};
      if(v.count++<4 && point.ms>85) v.late++;
      counts.set(k,v);
    }
  }
  return [...counts.values()].filter(v=>v.late>=2 && v.ms>85).sort((a,b)=>b.late-a.late||b.ms-a.ms)[0];
}
