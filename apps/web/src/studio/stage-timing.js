// Diagnostic only. A near miss must not create a second hit or alter the timing window.
export function timingReport(piece,session,map){
  const dt=(a,b)=>(map.beatToSeconds(a)-map.beatToSeconds(b))*100000/piece.tempo;
  const events=piece.notes.map(n=>{
    const error=session.timingErrorsByNote.get(n.id);
    const delta=Number.isFinite(error)?Math.round(dt(n.startBeat+error,n.startBeat)):null;
    return {n,delta};
  });
  const offsets=events.filter(e=>e.delta!=null).map(e=>e.delta);
  const mean=Math.round(offsets.reduce((sum,n)=>sum+n,0)/offsets.length);
  if(offsets.length>=4&&Math.abs(mean)>=50&&offsets.every(d=>Math.abs(d-mean)<=24))
    return {message:"Общий сдвиг · "+Math.abs(mean)+" мс "+(mean>0?"позже":"раньше")+". Проверьте задержку устройства."};
  const chords=new Map(),byPitch=new Map();
  for(const e of events){
    const group=chords.get(e.n.startBeat)??[];
    group.push(e);chords.set(e.n.startBeat,group);
    const pitch=byPitch.get(e.n.pitch)??[];
    pitch.push(e);byPitch.set(e.n.pitch,pitch);
  }
  const hand=n=>n.hand==="right"?"Правая":n.hand==="left"?"Левая":"Рука";
  const bar=n=>map.barAtBeat(n.startBeat).bar;
  const shift=d=>(d<0?"раньше":"позже")+" на "+Math.abs(d)+" мс";
  const missed=events.filter(e=>e.delta==null);
  const extras=session.unmatched??[];
  for(const {n} of missed.slice(0,64)){
    const near=extras.filter(e=>e.pitch===n.pitch&&Math.abs(dt(e.beat,n.startBeat))<=300);
    if(!near.length)continue;
    const ambiguous=near.length!==1||byPitch.get(n.pitch).some(x=>x.n!==n&&Math.abs(dt(near[0].beat,x.n.startBeat))<=300);
    const message=ambiguous?"Несколько возможных совпадений. Сравните на слух.":
      hand(n)+" · возможно, "+shift(Math.round(dt(near[0].beat,n.startBeat)))+". За пределами допуска, без зачёта.";
    return {bar:bar(n),message};
  }
  for(const group of chords.values()){
    const a=group.find(e=>e.n.hand==="left"&&e.delta!=null);
    const b=group.find(e=>e.n.hand==="right"&&e.delta!=null);
    if(!a||!b||Math.abs(b.delta-a.delta)<60)continue;
    const [off,other]=Math.abs(a.delta)>Math.abs(b.delta)?[a,b]:[b,a];
    return {bar:bar(off.n),message:hand(off.n)+" "+shift(off.delta-other.delta)+" относительно другой руки. Сыграйте аккорд медленнее."};
  }
  const worst=events.filter(e=>e.delta!=null&&Math.abs(e.delta)>85).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))[0];
  return worst?{bar:bar(worst.n),message:hand(worst.n)+" · "+shift(worst.delta)}:null;
}
