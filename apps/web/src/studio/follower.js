// Times are seconds on the unscaled score. The full score and acoustic
// output never become evidence of a played note. Stay local to the playhead.
export function groupsFor(notes,time){
  const rows=[];
  for(const n of notes.slice().sort((a,b)=>a.startBeat-b.startBeat)){
    const at=time(n.startBeat);
    if(!rows.length||at-rows.at(-1).at>.035)rows.push({at,beat:n.startBeat,keys:[]});
    rows.at(-1).keys.push(n.pitch);
  }
  return rows;
}
const intersects=(group,keys)=>group&&keys.some(k=>group.keys.includes(k));
export function followScore(groups,base=1){
  let cursor=0,last=null,factor=base,choices=[],wrong=0;
  const opening=i=>groups.slice(i,i+3).map(g=>g.keys.slice().sort().join(".")).join("/");
  const seen=new Map();
  for(let i=0;i<groups.length-2;i++){
    const key=opening(i);
    if(!seen.has(key))seen.set(key,[]);
    seen.get(key).push(i);
  }
  function select(i){
    if(!Number.isInteger(i)||i<0||i>=groups.length)return;
    cursor=i;choices=[];last=null;factor=base;wrong=0;
  }
  function release(pitch){
    if(last?.pressed.has(pitch))last.released.add(pitch);
  }
  function attack(keys,time){
    if(choices.length)return {choices};
    if(cursor>=groups.length||!Number.isFinite(time))return null;

    const delta=last?time-last.time:0;
    const gap=last?(groups[cursor].at-groups[last.index].at)/factor:0;
    // One MIDI message per finger. Use score spacing so a written fast
    // repetition is not swallowed by a fixed chord debounce time.
    if(last&&intersects(groups[last.index],keys)){
      const prev=groups[last.index].keys;
      const released=keys.some(k=>last.released.has(k));
      const finger=keys.every(k=>prev.includes(k)&&!last.pressed.has(k));
      // Allow a late finger to complete the chord without consuming the next
      // written attack. A key released and struck again is separate evidence.
      const spread=prev.length>1?.17:.075;
      const window=released?.32:finger?.82:.49;
      if(delta<Math.min(spread,gap*window)){
        for(const k of keys)if(prev.includes(k)){
          last.pressed.add(k);last.released.delete(k);
        }
        return null;
      }
    }
    const lost=!!last&&delta>gap+Math.max(.85,gap*.45);
    if(lost||wrong>=2){
      const candidates=seen.get(opening(cursor))??[];
      if(candidates.length>1||!intersects(groups[cursor],keys)){
        choices=[...new Set([cursor,...candidates,...groups.map((v,i)=>intersects(v,keys)?i:-1).filter(i=>i>=0)])].slice(0,8);
        return {choices};
      }
    }
    let index=cursor;
    if(!intersects(groups[index],keys)){
      const next=groups[cursor+1];
      if(!last||!intersects(next,keys)||delta<gap+.45*(next.at-groups[cursor].at)/factor){
        wrong++;return null;
      }
      index++;
    }
    if(last&&!lost&&delta>.06){
      const observed=(groups[index].at-groups[last.index].at)/delta;
      // Limit a single tempo correction to 8% and total drift to 28%.
      const move=Math.min(base*.08,Math.max(-base*.08,.6*(observed-factor)));
      factor=Math.min(base*1.28,Math.max(base*.72,factor+move));
    }
    cursor=index+1;last={index,time,pressed:new Set(keys),released:new Set()};wrong=0;
    return {index,factor,done:cursor===groups.length};
  }
  return {attack,release,select,position:()=>cursor};
}
