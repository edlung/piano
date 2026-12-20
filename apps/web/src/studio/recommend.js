// Measure agreement with the local clock without treating a dense source
// as a better tune. Only evidence available in the selected passage counts.
export function compareMelody(score,local,first,last,span=9){
  let total=0,close=0,exact=0,holes=0,octaves=0,difficult=0,stable=0,supported=0;
  const ms=n=>score.map.beatToSeconds(n.startBeat)*1000;
  for(const bar of score.bars.slice(first,last+1)){
    const anchors=local.bars[bar.i]?.notes??[];
    const source=anchors.filter(n=>n.hand==="right");
    const lead=bar.notes.filter(n=>n.hand==="right");
    if(source.length>=2&&!lead.length)holes++;
    if(lead.length)supported++;
    let previous;
    const used=new Set();
    for(const n of lead){
      const t=ms(n);
      if(previous&&t-ms(previous)<180&&Math.abs(n.pitch-previous.pitch)>span)difficult++;
      if(!previous||t-ms(previous)>=80)stable++;
      previous=n;
      total++;
      let nearest=91,matched=null,octave=false;
      for(const a of anchors){
        const diff=Math.abs(ms(a)-t);
        if(diff>90||used.has(a))continue;
        if(a.pitch===n.pitch&&diff<nearest){nearest=diff;matched=a;}
        if(Math.abs(a.pitch-n.pitch)===12)octave=true;
      }
      if(matched){close++;used.add(matched);if(nearest<=12)exact++;}
      else if(octave)octaves++;
    }
  }
  return {total,close,exact,holes,octaves,difficult,stable,supported};
}
export function recommend(scores,first=0,last=scores.local.bars.length-1,span=9){
  const local=scores.local;
  const candidates=Object.fromEntries(Object.entries(scores).map(([key,s])=>[key,compareMelody(s,local,first,last,span)]));
  const plain=candidates.local;
  const h=candidates.hybrid;
  const v=candidates.studio??candidates.vision;
  const fallback=candidates.studio?"studio":"vision";
  const choice=(mode,why,uncertain=false)=>({mode,why,uncertain,candidates});
  if(!v)return choice("local","Партия собрана на этом устройстве без облачной обработки.");
  if(h&&h.holes<v.holes&&h.supported>v.supported)
    return choice("hybrid","В пропусках мелодии восстановлен верхний голос. Сверьте его с оригиналом.",true);
  if(h&&h.total>=3&&h.close/h.total>=.55&&h.exact>v.exact&&h.holes<=v.holes&&
      h.octaves<=v.octaves+1&&h.difficult<=v.difficult+1&&h.stable>=v.stable*.8)
    return choice("hybrid","На тех же клавишах местное распознавание уточнило ритм мелодии.");
  if(!v.total&&plain.total)return choice("local","Здесь только местная версия нашла мелодию.",true);
  if(h&&h.total&&v.total===0)return choice("hybrid","Есть ноты для заполнения паузы. Сравните с оригиналом.",true);
  if(v.total&&v.close>=v.total*.65&&v.octaves===0&&v.holes===0)
    return choice(fallback,"Высота и ритм согласуются с локальными нотами.");
  return choice(fallback,"Есть расхождения. Прослушайте два варианта с одной позиции.",true);
}
