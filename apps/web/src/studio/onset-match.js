// Vision supplies pitches. Each local attack can anchor at most one estimated
// start, and only on the same key. Preserve the end and the neighbouring attacks.
const tick=b=>Math.round(b*480);
export function alignOnsets(notes,anchors,map,limit){
  const keyed=new Map(),groups=new Map();
  const list=(index,key)=>{
    if(!index.has(key))index.set(key,[]);
    return index.get(key);
  };
  for(const [i,n] of anchors.entries()){
    const time=1000*map.beatToSeconds(n.startBeat);
    if(Number.isFinite(time)&&time>=0)list(keyed,n.pitch).push({time,i,beat:tick(n.startBeat)});
  }
  for(const [i,n] of notes.entries())list(groups,n.pitch).push({n,i,start:tick(n.startBeat),time:1000*map.beatToSeconds(n.startBeat)});
  const next=notes.slice(),used=new Set(),assigned=new Set();
  let moved=0;
  for(const [pitch,events] of groups){
    const candidates=(keyed.get(pitch)??[]).sort((a,b)=>a.time-b.time);
    events.sort((a,b)=>a.time-b.time);
    let first=0;
    const matches=[];
    for(let j=0;j<events.length;j++){
      const {i,n,start,time}=events[j];
      const finish=Math.min(limit,tick(n.startBeat+n.durationBeats));
      const prev=events[j-1]?.start??-Infinity,after=events[j+1]?.start??Infinity;
      while(first<candidates.length&&candidates[first].time<time-90)first++;
      for(let k=first;k<candidates.length&&candidates[k].time<=time+90;k++){
        const c=candidates[k];
        if(c.beat<=Math.floor((prev+start)/2)||c.beat>=Math.ceil((after+start)/2)||
           c.beat<0||finish-c.beat<1)continue;
        matches.push({i,c,delta:Math.abs(c.time-time),finish,start});
      }
    }
    for(const {i,c,finish,start} of matches.sort((a,b)=>a.delta-b.delta||a.i-b.i)){
      if(assigned.has(i)||used.has(c.i))continue;
      assigned.add(i);used.add(c.i);
      if(c.beat===start)continue;
      next[i]={...notes[i],startBeat:c.beat/480,durationBeats:(finish-c.beat)/480};
      moved++;
    }
    for(let j=1;j<events.length;j++){
      const {i}=events[j-1],prev=next[i],n=next[events[j].i];
      const length=tick(n.startBeat)-tick(prev.startBeat);
      if(length>0&&tick(prev.durationBeats)>length&&
        (prev!==notes[i]||n!==notes[events[j].i]))next[i]={...prev,durationBeats:length/480};
    }
  }
  return {notes:next,moved,matched:assigned.size};
}
