import {pitchName} from "../piano-utils.js";

// Reference attacks use the actual attempt clock, including score tempo changes.
// A tie or a sustained pedal adds no new attack to this list.
export function entryCheck(review,split,opening=false){
  if(!review||review.partial||review.mode!=="practice"||review.hand!=="both")
    return {ok:false,text:"Нужен самостоятельный проход обеими руками."};
  const all=review.reference.slice().sort((a,b)=>a.beat-b.beat);
  const index=all.findIndex(n=>n.bar>=split);
  if(index<0||(!opening&&!index))return {ok:false,text:"Нет нот с обеих сторон перехода."};
  const first=all[index];
  const chord=all.slice(index).filter(n=>n.bar===first.bar&&n.beat-first.beat<=.035);
  const played=new Map(review.notes.filter(n=>n.expectedId!=null).map(n=>[n.expectedId,n]));
  const absent=chord.filter(n=>!played.has(n.id));
  const label="Такт "+(first.bar+1)+" · ";
  if(absent.length){
    const missing=absent.length===chord.length?"пропущено вступление":
      absent.every(n=>n.hand==="left")?"пропущен бас":
      absent.some(n=>n.hand==="right"&&n.pitch===Math.max(...chord.map(k=>k.pitch)))?"пропущена мелодия":"неполный аккорд";
    return {ok:false,bar:first.bar,finger:absent.every(n=>n.hand===absent[0].hand)?absent[0].hand:"both",text:label+missing+" · "+absent.map(n=>pitchName(n.pitch)).join(", ")};
  }
  const errors=chord.map(n=>played.get(n.id).delta);
  if(!errors.every(Number.isFinite))return {ok:true,bar:first.bar,text:label+"ноты на месте, ритм не оценён."};
  // Use the centre for a rolled attack. Reject a distinctly late/early finger.
  const mean=errors.reduce((a,b)=>a+b,0)/errors.length;
  const far=errors.reduce((a,b)=>Math.abs(a)>Math.abs(b)?a:b);
  const ms=Math.round((Math.abs(far)>.15?far:mean)*1000);
  return {ok:Math.abs(ms)<=85,bar:first.bar,ms,text:label+
    (Math.abs(ms)<=85?"вступление вовремя":(ms<0?"ранний вход":"поздний вход")+" · "+Math.abs(ms)+" мс")};
}
