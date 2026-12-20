// The audio clock is authoritative. Keep at most one lookahead window pending.
export function pulseGrid(piece,map,count){
  const origin=map.beatToSeconds(piece.start),ratio=piece.tempo/100;
  const events=[],intro=map.barAtBeat(piece.start);
  const step=4/intro.meter.denominator;
  const unit=(map.beatToSeconds(piece.start+step)-origin)/ratio;
  for(let k=Math.min(intro.meter.numerator,Math.floor((count+.000001)/unit));k>0;k--){
    events.push({time:-k*unit,accent:k===intro.meter.numerator});
  }
  for(let b=intro.bar;b<=piece.last;b++){
    const start=map.beatAtBar(b),m=map.barAtBeat(start).meter;
    for(let i=0;i<m.numerator;i++){
      const beat=start+i*4/m.denominator;
      if(beat<piece.start||beat>=piece.end||beat>=map.beatAtBar(b+1))continue;
      const accent=i===0||(m.denominator===8&&m.numerator%3===0&&i%3===0);
      events.push({time:(map.beatToSeconds(beat)-origin)/ratio,accent});
    }
  }
  return events;
}
export function pulseGuide(piece,map,audio,count,now,next){
  if(piece.mode!=="flow")return null;
  const anchor=piece.anchor??piece.first;
  const bar=map.beatAtBar(anchor);
  const target=piece.notes.find(n=>n.startBeat>=bar-.0001);
  const pos=target&&map.barAtBeat(target.startBeat);
  const entry=pos?1+pos.beatInBar*pos.meter.denominator/4:1;
  const label=pos&&pos.bar>anchor?"Пауза. Вход в такте "+(pos.bar+1):
    pos?"Вход в такте "+(anchor+1):"Пауза до конца фразы";
  next.textContent=piece.guide!==false&&pos&&entry>1.03?"Вступите на доле "+Number(entry.toFixed(2)).toLocaleString("ru-RU"):"";
  const grid=piece.sound?pulseGrid(piece,map,count):[];
  const voices=new Set();
  let index=0,last="";
  return {
    tick(t,zero,beat){
      while(index<grid.length&&grid[index].time<=t+.10){
        const e=grid[index++];
        if(e.time<t-.05)continue;
        const voice=audio.playClick(e.accent,zero+e.time);
        if(voice){voices.add(voice);voice.onended=()=>voices.delete(voice);}
      }
      if(piece.reading)return;
      const here=map.barAtBeat(beat);
      const pulse=1+Math.floor(here.beatInBar*here.meter.denominator/4);
      const before=t<0||!pos||beat<target.startBeat-.001;
      const text=piece.guide===false?"Наизусть":before?label:"Доля "+pulse+" · держите пульс";
      if(now.textContent!==text)now.textContent=text;
      if(!before)next.textContent="";
      if(!before&&piece.motion&&piece.guide!==false&&last!==text&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
        now.animate([{opacity:.68,transform:"translateY(2px)"},{opacity:1,transform:"none"}],{duration:150});
      }
      last=text;
    },
    stop(){for(const v of voices){v.disconnect();v.stop();}voices.clear();}
  };
}
