// A comparable observation belongs to one score version, range, hand,
// playing mode and sustained speed. One chord can contribute only one vote.
export function sameExercise(a,b) {
  return a?.score && a.score===b?.score &&
    ["first","last","hand","mode"].every(name=>a[name]===b[name]);
}
export function signature(row) {
  const i=row?.insight;
  if(!i?.score || row.partial || i.passage?.short || i.duet || i.memory || i.support || i.varied)return null;
  return {score:i.score,first:i.first,last:i.last,mode:i.mode,hand:i.hand,tempo:row.tempo};
}
export function evidence(notes,errors,mode,barAt,seconds) {
  const events=[];
  for(const n of notes) {
    const delta=errors.get(n.id);
    const missed=!Number.isFinite(delta);
    if(!missed && mode!=="practice")continue;
    const ms=missed?null:Math.round(1000*(seconds(n.startBeat+delta)-seconds(n.startBeat)));
    if(!missed && !(delta>.14 && ms>60))continue;
    events.push({kind:missed?"miss":"late",bar:barAt(n.startBeat),hand:n.hand,
      tick:Math.round(n.startBeat*960),pitch:n.pitch,ms});
    if(events.length===96)break;
  }
  return events;
}
function points(row) {
  const i=row.insight;
  const set=new Map();
  for(const t of i.mode==="practice" && Array.isArray(i.transitions)?i.transitions:[]) {
    if(t?.ms>85 && t.bar>=i.first && t.bar<i.last)set.set("bridge/"+t.bar,{kind:"bridge",bar:t.bar,hand:i.hand,ms:t.ms});
  }
  for(const t of Array.isArray(i.observations)?i.observations:[]) {
    if(!t || (t.kind!=="miss" && (i.mode!=="practice" || t.kind!=="late")))continue;
    if(!(t.bar>=i.first && t.bar<=i.last) || !["right","left"].includes(t.hand))continue;
    set.set([t.kind,t.bar,t.hand,t.tick,t.pitch].join("/"),t);
  }
  return set;
}
export function recurrent(rows) {
  const latest=rows.at(-1),target=signature(latest);
  if(!target)return null;
  const last=rows.filter(r=>{
    const s=signature(r);
    return sameExercise(target,s) && s.tempo===target.tempo;
  }).slice(-3);
  if(last.length<2)return null;
  const prior=last.slice(0,-1).map(points);
  const choices=[];
  for(const [key,point] of points(latest)) {
    const times=1+prior.filter(set=>set.has(key)).length;
    if(times>=2)choices.push({...point,key,times,total:last.length});
  }
  // A pause can cause the first note of the next measure to look late.
  const priority={bridge:0,miss:1,late:2};
  return choices.sort((a,b)=>b.times-a.times || priority[a.kind]-priority[b.kind] || a.bar-b.bar)[0]??null;
}
export function correction(row,spot) {
  const sample=points(row).get(spot.key);
  const i=row.insight;
  if(spot.kind==="bridge") {
    const t=i.transitions?.find(x=>x.bar===spot.bar);
    return Number.isFinite(t?.ms)?{ok:Math.abs(t.ms)<=85,ms:t.ms}:null;
  }
  const metric=i.recheck;
  if(!metric || metric.key!==spot.key)return null;
  return {ok:metric.hit && (spot.kind==="miss" || Math.abs(metric.delta)<=.14),ms:metric.ms,miss:!metric.hit,issue:!!sample};
}

export function comparison(rows,row) {
  const target=signature(row);
  if(!target)return "";
  const prior=rows.filter(prev=>sameExercise(target,signature(prev)));
  const same=prior.filter(p=>p.tempo===row.tempo).at(-1);
  const parts=[];
  const signed=n=>(n>0?"+":"")+n+" п. п.";
  if(!same)parts.push("Первый замер в этом темпе");
  else {
    if(Number.isFinite(same.accuracy) && Number.isFinite(row.accuracy))parts.push("Точность "+signed(row.accuracy-same.accuracy));
    if(target.mode==="practice" && Number.isFinite(row.insight.rhythm) && Number.isFinite(same.insight.rhythm))
      parts.push("Ритм "+signed(row.insight.rhythm-same.insight.rhythm));
  }
  const before=prior.at(-1);
  if(before && before.tempo!==row.tempo)parts.push("Темп "+before.tempo+" → "+row.tempo+" %");
  return parts.join(" · ");
}
