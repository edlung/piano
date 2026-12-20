import {layout} from "./stage-keys.js";
import {createTimeMap} from "../musical-time.js";
import {hands} from "./elements.js";

// A rest may be the entire left-hand part of one bar. Keep the silent bar.
export function transitions(score,parts){
  const map=createTimeMap(score);
  const result=[];
  const edges=new Set([...new Set(parts.map(p=>p.first))].slice(1));
  for(const p of score.phrases??[])for(const edge of [p.first,p.last+1])
    if(edge>0&&map.beatAtBar(edge)<score.end)edges.add(edge);
  for(const j of [...edges].sort((a,b)=>a-b)){
    const start=map.beatAtBar(j-1),split=map.beatAtBar(j),end=map.beatAtBar(j+1);
    const pair=score.notes.filter(n=>n.startBeat>=start&&n.startBeat<end);
    if(!pair.length)continue;
    const separate=!layout({notes:pair,reading:false}).ready&&pair.every(n=>["left","right"].includes(n.hand));
    for(const hand of separate?["left","right"]:["both"]){
      const notes=hand==="both"?pair:pair.filter(n=>n.hand===hand);
      if(!notes.length)continue;
      const partner=hand==="both"?null:pair.filter(n=>n.hand!==hand);
      const cue=notes.every(n=>n.startBeat>=split)?"Вступите после паузы":
        notes.every(n=>n.startBeat<split)?"Во втором такте выдержите паузу":"Соедините последние и первые ноты";
      result.push({first:j-1,last:j,split,hand,notes,partner,bridge:true,cue,ready:layout({notes,reading:false}).ready});
    }
  }
  return result;
}
export function seamReport(piece,session){
  if(!piece.bridge)return null;
  const before=piece.notes.filter(n=>n.startBeat<piece.split);
  const after=piece.notes.filter(n=>n.startBeat>=piece.split);
  const held=before.filter(n=>n.startBeat+n.durationBeats>piece.split+.0001);
  const pedal=(piece.pedalEvents??[]).findLast(p=>p.beat<=piece.split)?.value>=64;
  const check=held.length>0||pedal;
  const available=(!held.length||held.every(n=>session.midi?.has(n.id)))&&(!pedal||session.pedalSeen);
  const sustained=held.every(n=>(session.lifts?.get(n.id)??Infinity)>=piece.split-.02);
  const safe=sustained&&(!pedal||session.pedalAtSplit);
  if(check&&!available)return {message:"Проверены вступления. Для проверки удержания или педали нужен MIDI.",partial:true};
  if(check&&!safe)return {message:!sustained?"Удержите ноту через границу тактов.":"Не отпускайте педаль до перехода.",miss:true};
  if(check)return {message:"Проверены переход и удержание."};
  return {message:!before.length?"Вступление после паузы проверено.":!after.length?"Пауза проверена.":
    "Обе стороны перехода проверены."};
}
export function advice(row){
  if(row.status==="stopped")return (row.stopReason||"Остановлено")+". Место сохранено.";
  if(row.status==="silent")return "Нет входных нот. Проверьте MIDI или экранные клавиши.";
  const count="Совпало "+row.hits+" из "+row.expected+" · лишних "+row.extras+". ";
  const issue=row.issues?.[0];
  if(issue&&row.timing?.message&&(row.timing.bar==null||row.timing.bar===issue.bar))
    return count+"Такт "+(issue.bar+1)+". "+row.timing.message;
  if(issue)return count+"Такт "+(issue.bar+1)+" · "+hands[issue.hand]+". "+
    ({miss:"Пропущена нота.",extra:"Лишнее нажатие.",late:"Вступите чуть раньше.",early:"Вступите чуть позже."}[issue.kind]??"Проверьте вступление.");
  if(row.status==="wrong")return "Нет совпадений. Проверьте октаву.";
  return count+(row.seam?.message??(row.extras?"Повторите без лишних нажатий.":"Фрагмент получился."));
}
export function passed(row){
  return row.complete&&row.hits===row.expected&&!row.extras&&!row.issues.length&&!row.seam?.miss&&!row.seam?.partial;
}
