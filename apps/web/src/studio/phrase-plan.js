// The description is the only data sent for a phrase. Do not include IDs,
// the title, URLs, natural language, or notes outside the selected bars.
const tick=b=>Math.round(b*480);
export const tasks={simple:"Упростить",flow:"Арпеджио",pulse:"Синкопы",soft:"Мягче",concert:"Концертная версия"};
export function describePhrase(score,version,selection,action){
  const {first,last,hand}=selection;
  if(first<0||last<first||last>=score.bars.length||last-first>=8)
    throw Error("Для одной правки выберите от 1 до 8 тактов.");
  if(hand==="right"&&["flow","pulse"].includes(action))throw Error("Для смены сопровождения выберите левую руку.");
  const bars=score.bars.slice(first,last+1).map(bar=>{
    const ticks=tick(bar.b-bar.a),notes=[];
    for(const n of version.notes){
      const at=tick(n.startBeat-bar.a);
      if(at<0||at>=ticks)continue;
      notes.push([n.pitch,at,Math.min(ticks-at,tick(n.durationBeats)),Math.round(n.velocity??70),Number(n.hand==="right")]);
    }
    return {ticks,tones:[...new Set(bar.chord?.tones??[])],notes};
  });
  if(!bars.some(b=>b.notes.some(n=>n[4]===Number(hand==="right"))))throw Error("В этих тактах выбранная рука молчит.");
  if(bars.some(b=>b.notes.length>96)||bars.reduce((s,b)=>s+b.notes.length,0)>240)
    throw Error("Для такой плотной партии выберите меньше тактов.");
  return {action,hand,level:version.level,span:hand==="left"?version.leftSpan??version.span:version.span,bars};
}
