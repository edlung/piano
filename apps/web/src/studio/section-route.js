// Only the relevant window affects a local achievement. Include incoming
// sustains and the tempo at each onset, but keep dynamics separate.
export function sectionStamp(notes,bars,map,first,last,dynamics=false){
  const a=bars[first].a,b=bars[last].b,zero=map.beatToSeconds(a);
  const tick=x=>Math.round((x-a)*960);
  const seconds=x=>Math.round((map.beatToSeconds(x)-zero)*10000);
  const events=[];
  for(let i=first;i<=last;i++)events.push([tick(bars[i].b),seconds(bars[i].b)]);
  const keys=[];
  for(const n of notes){
    const end=n.startBeat+n.durationBeats;
    if(n.startBeat>=b||end<=a)continue;
    keys.push([n.pitch,Number(n.hand==="left"),tick(n.startBeat),tick(end),
      seconds(Math.max(a,n.startBeat)),seconds(end),dynamics?n.velocity:0]);
  }
  let x=2166136261,y=5381;
  for(const c of JSON.stringify([events,keys.sort()])){
    x=Math.imul(x^c.charCodeAt(0),16777619);
    y=Math.imul(y,33)^c.charCodeAt(0);
  }
  return (x>>>0).toString(36)+"."+(y>>>0).toString(36);
}
export function routeOf(tags,parts,count){
  const result=[];
  // Explicit labels override an automatic theme. Split the remainder at
  // the next named section instead of losing a partial repeat.
  const ordered=[...tags].reverse();
  const cuts=new Set([0,count]);
  for(const p of [...parts,...tags]){cuts.add(p.first);cuts.add(p.last+1);}
  const points=[...cuts].filter(i=>i>=0&&i<=count).sort((a,b)=>a-b);
  for(let i=1;i<points.length;i++){
    const first=points[i-1],last=points[i]-1;
    const part=ordered.find(p=>p.first<=first&&p.last>=last)??parts.find(p=>p.first<=first&&p.last>=last);
    if(!part)continue;
    if(result.at(-1)?.part===part)result.at(-1).last=last;
    else result.push({first,last,part});
  }
  return result;
}
export function nextPair(row,route){
  const next=route.find(p=>p.first===row.last+1);
  if(!next)return null;
  // Grow short sections. After sixteen measures start a new block at the
  // preceding section, so a long song doesn't require restarting each time.
  const prior=route.find(p=>p.last===row.last);
  const first=next.last-row.first<16?row.first:prior?.first??row.split;
  return {first,split:next.first,last:next.last};
}
export function routeContext(session,v,bars,map,score,saved,parts){
  const {mode,level,span,config,source}=session;
  const tempo=config.tempo;
  const route=routeOf(session.tags,parts,bars.length);
  const cache=new Map();
  const mark=(first,last,dynamics=false)=>{
    const id=first+"-"+last+"-"+dynamics;
    if(!cache.has(id))cache.set(id,sectionStamp(v.notes,bars,map,first,last,dynamics));
    return cache.get(id);
  };
  const full=mark(0,bars.length-1,true);
  const bridge=t=>mark(Math.max(t.first,t.split-2),Math.min(t.last,t.split+1));
  const relevant=saved.filter(t=>t.mode===mode&&t.level===level);
  const matches=(t,local)=>t.section?local:t.score===score;
  const rows=relevant.map(t=>{
    const same=matches(t,mark(t.first,t.last)===t.section);
    const linked=matches(t,bridge(t)===t.entry);
    const whole=t.full?t.full===full:t.score===score;
    return {...t,bridge:t.bridge&&linked,joined:t.joined&&same,runs:whole?t.runs:0,
      dynamicsChanged:same&&!!t.expression&&t.expression!==mark(t.first,t.last,true),
      same,linked,whole};
  });
  const active=rows.filter(t=>t.tempo===tempo);
  function make({first,split,last}){
    const section=mark(first,last);
    const key=JSON.stringify([19,mode,level,first,split,last,tempo,section,full]);
    const prior=active.find(t=>t.first===first&&t.split===split&&t.last===last&&t.linked);
    const stage=prior?.joined?"whole":prior?.bridge?"joined":"bridge";
    return {source,score,key,mode,level,span,config,first,split,last,tempo,stage,
      failures:prior?.failures??0,section,full,expression:mark(first,last,true),entry:bridge({first,split,last}),
      bridge:!!prior?.bridge,joined:!!prior?.joined,runs:prior?.runs??0,qualified:!!(prior?.whole&&prior.qualified)};
  }
  function advance(task){
    let pair=nextPair(task,route);
    while(pair){
      const candidate=make(pair);
      if(!candidate.joined)return candidate;
      pair=nextPair(pair,route);
    }
    return null;
  }
  return {active,rows,make,advance,route,full};
}
