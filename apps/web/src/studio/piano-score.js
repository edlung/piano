// All internal positions are quarter-note beats. Resolve note-offs before
// attacks on the same tick, exactly as the two-track MIDI writer does.
export const levels=["Первые шаги","Две руки","Концертная"];
const tick=b=>Math.round(b*480);
const pc=p=>(p%12+12)%12;
const finish=n=>n.startBeat+n.durationBeats;
const order=(a,b)=>tick(a.startBeat)-tick(b.startBeat)||
  Number(a.generated)-Number(b.generated)||Number(b.hand==="right")-Number(a.hand==="right")||
  (a.hand==="left"?a.pitch-b.pitch:b.pitch-a.pitch);

export function playability(notes,map,level,span,filter=false,leftSpan=span) {
  const accepted=[],errors=[],last={};
  let held=[];
  for(const n of notes.slice().sort(order)){
    const {pitch,hand,startBeat:at}=n;
    const reach=hand==="left"?leftSpan:span;
    const ms=1000*map.beatToSeconds(at);
    held=held.filter(a=>tick(finish(a))>tick(at));
    const same=held.filter(a=>a.hand===hand);
    const keys=[pitch,...same.map(a=>a.pitch)];
    const prior=last[hand];
    const gap=prior?ms-prior.ms:Infinity;
    const jump=prior?Math.abs(pitch-prior.pitch):0;
    let reason="";
    if(!["left","right"].includes(hand)||!Number.isInteger(pitch)||pitch<21||pitch>108||
      !Number.isFinite(at+n.durationBeats)||at<0||tick(n.durationBeats)<1||!Number.isFinite(ms)) reason="Параметры ноты";
    else if(held.some(a=>a.pitch===pitch)) reason="Двойное нажатие";
    else if(held.some(a=>a.hand!==hand && (hand==="left"?a.pitch<pitch:a.pitch>pitch))) reason="Пересечение рук";
    else if(keys.length>[1,2,4][level]) reason="Число клавиш";
    else if(Math.max(...keys)-Math.min(...keys)>reach) reason="Растяжка";
    else if((gap>0 && gap<[135,80,42][level]) || (gap<450 && jump>reach+Math.floor(gap/[70,44,25][level]))) reason="Смена позиции";
    if(reason){
      errors.push({note:n,reason});
      if(filter)continue;
    }
    accepted.push(n);
    held.push(n);
    last[hand]={ms,pitch};
  }
  return {accepted,errors};
}

function harmony(notes,known) {
  const label=/^([A-G])([b#]?)(.*)$/.exec(known?.name||"");
  const bass=notes.filter(n=>n.hand==="left").sort((a,b)=>a.startBeat-b.startBeat||a.pitch-b.pitch)[0];
  const root=label?pc(({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[label[1]]+(label[2]==="#"?1:label[2]==="b"?-1:0)):
    pc(bass?.pitch??notes[0].pitch);
  const minor=label?/^(m(?!aj)|min)/.test(label[3]):notes.some(n=>pc(n.pitch-root)===3);
  return {root,tones:[root,pc(root+(minor?3:4)),pc(root+7)],
    label:label?.[0]??["C","D♭","D","E♭","E","F","F♯","G","A♭","A","B♭","B"][root]+(minor?"m":""),
    inferred:!label,bass};
}

export function mapScore(doc) {
  const meta=doc.song.analysis??{};
  const bars=Array.from({length:doc.barCount()},(_,i)=>({
    i,a:doc.beatAtBarIndex(i),b:doc.beatAtBarIndex(i+1),notes:[],review:false,
    chord:null,section:"",pattern:""
  }));
  const suspect=new Set(meta.comparison?.suspect??[]);
  const notes=doc.allNotes().map((n,i)=>({...n,id:"src-"+i,source:n.id,generated:false})).sort(order);
  for(const n of notes) {
    const bar=bars[doc.barIndexAtBeat(n.startBeat)];
    if(!bar) continue;
    bar.notes.push(n);
    if(suspect.has(n.source)||meta.errorRisk?.[n.source]>=60) bar.review=true;
  }
  const motifs=new Map();
  for(const bar of bars){
    const at=doc.timeMap.beatToSeconds(bar.a);
    const end=doc.timeMap.beatToSeconds(bar.b);
    const overlaps=x=>x.start<end && x.end>at;
    const chord=meta.harmony?.find?.(overlaps);
    const section=meta.phrases?.find?.(overlaps);
    bar.section=section?.label||"";
    if(!bar.notes.length)continue;
    bar.chord=harmony(bar.notes,chord);
    const melody=bar.notes.filter(n=>n.hand==="right");
    const motif=melody.map(n=>[Math.round(8*(n.startBeat-bar.a)),n.pitch-melody[0].pitch]).join("/");
    if(melody.length>=2){
      if(!motifs.has(motif))motifs.set(motif,bar.i);
      bar.pattern=String(motifs.get(motif)+1);
    }
    bar.review ||= bar.chord.inferred&&!bar.chord.bass;
  }
  return {bars,map:doc.timeMap,notes,harmony:Array.isArray(meta.harmony)?meta.harmony:[]};
}

function candidates(bar,level,span,anchor){
  const {a,b,notes,chord}=bar;
  if(!chord) return [];
  const right=notes.filter(n=>n.hand==="right");
  const first=notes[0].startBeat;
  const stop=Math.min(b,Math.max(...notes.map(finish)));
  const out=[];
  for(const n of right){
    const prev=out.at(-1);
    if(level<2 && prev && n.startBeat-prev.startBeat<.08) continue;
    if(level===0 && prev && finish(prev)>n.startBeat){
      out[out.length-1]={...prev,durationBeats:n.startBeat-prev.startBeat};
    }
    out.push({...n,role:"melody"});
  }
  const ceiling=Math.min(60,...right.map(n=>n.pitch-1));
  const places=[];
  for(let p=28;p<=ceiling;p++)if(pc(p)===chord.root)places.push(p);
  const hint=chord.bass?.pitch??anchor;
  const distance=p=>Math.abs(hint-p)*2+Math.abs(anchor-p);
  const base=places.sort((x,y)=>distance(x)-distance(y))[0];
  if(base===undefined) return out;
  const row=[base];
  for(let d=1;d<=span;d++){
    // Invert close to the bass when the melody leaves little space above it.
    for(const p of [base+d,base-d]) if(p>=24&&p<=ceiling&&chord.tones.includes(pc(p))&&
      !row.some(k=>pc(k)===pc(p)) && Math.max(...row,p)-Math.min(...row,p)<=span) row.push(p);
  }
  const unit=(b-a)/(level===0?1:level===1?2:Math.max(2,Math.round((b-a)*2)));
  for(let j=0;a+j*unit<b-.001;j++){
    const at=j===0?first:a+j*unit;
    if(at<first || at>=stop-.03)continue;
    const pitches=level===0?[base]:level===1?(j?[...row.slice(1,3)]:[base]):
      [row[[0,1,2,1,0,2,1,2][j%8]%row.length]];
    for(const pitch of pitches){
      const detected=notes.find(n=>n.hand==="left"&&tick(n.startBeat)===tick(at)&&n.pitch===pitch);
      const length=Math.min(stop-at,unit*.89,b-at);
      if(length<.03)continue;
      out.push(detected && finish(detected)<=b && (level===0 || detected.durationBeats<=unit)?
        {...detected,role:"bass"}:
        {id:"add-"+bar.i+"-"+j+"-"+pitch,startBeat:at,durationBeats:length,hand:"left",
          velocity:(j?48:58)+level*3,pitch,role:j?"arranged_chord":"arranged_bass",generated:true});
    }
    if(level===2 && j%4===0){
      const lead=right.find(n=>tick(n.startBeat)===tick(at));
      if(!lead) continue;
      for(let d=3;d<=Math.min(7,span);d++) if(chord.tones.includes(pc(lead.pitch-d))&&lead.pitch-d>Math.max(...row)){
        out.push({...lead,id:"inner-"+lead.id,generated:true,role:"harmony",source:null,
          pitch:lead.pitch-d,velocity:Math.max(30,(lead.velocity??75)-22)});
        break;
      }
    }
  }
  return out;
}

// Windows own attacks by start bar. A held note remains active across the
// boundary. Resuming a window cannot repeat an attack from the previous one.
export function composer(score,level=1,span=9) {
  if(![0,1,2].includes(level)||!Number.isInteger(span)||span<5||span>12)throw Error("Проверьте уровень и растяжку");
  const {bars,map}=score;
  let index=0,anchor=45;
  const raw=[],checkpoints=[];
  function advance(count=8){
    const hi=Math.min(index+count,bars.length);
    for(;index<hi;index++){
      const bar=bars[index];
      const section=candidates(bar,level,span,anchor);
      const bass=section.find(n=>n.role==="bass"||n.role==="arranged_bass");
      if(bass)anchor=bass.pitch;
      raw.push(...section);
    }
    checkpoints.push(index);
    return index===bars.length;
  }
  function result(){
    if(index!==bars.length)throw Error("Подготовка ещё идёт");
    const {accepted,errors}=playability(raw,map,level,span,true);
    return {notes:accepted,skipped:errors,level,span,checkpoints:[...checkpoints]};
  }
  return {advance,result,position:()=>index};
}

export const handsFor=notes=>({
  leftHand:notes.filter(n=>n.hand==="left"),
  rightHand:notes.filter(n=>n.hand==="right")
});
