import {compareBars} from "./stage-pair.js";
import {node,action} from "./elements.js";
import {summarizeExpression,pedalStats} from "./expression.js";

// One performance per slot in this open panel, never persisted with the row.
export function captureStage(piece,map){
  const played=[],held=new Map(),pedal=[];
  const time=beat=>(map.beatToSeconds(beat)-map.beatToSeconds(piece.start))*100/piece.tempo;
  function release(pitch,t){
    const note=held.get(pitch);
    if(note&&t>note.time){note.length=t-note.time;note.released=true;}
    held.delete(pitch);
  }
  function attack(pitch,velocity,t,match,midi){
    release(pitch,t);
    const n={pitch,velocity,time:Math.max(0,t),length:.35,midi,ref:match.note};
    if(played.length>=20000)return;
    played.push(n);
    if(midi)held.set(pitch,n);
  }
  function finish(){
    const points=played.filter(n=>n.midi&&n.ref).map(n=>({
      hand:n.ref.hand,played:n.velocity,target:n.ref.velocity,hold:n.released?n.length:undefined,
      length:time(n.ref.startBeat+n.ref.durationBeats)-time(n.ref.startBeat)}));
    const expected=(piece.pedalEvents??[]).map(e=>({time:Math.max(0,time(e.beat)),down:e.value>=64}));
    const expression=points.length?summarizeExpression(points,pedalStats(expected,pedal,piece.seconds)):null;
    const ref=piece.notes.map(n=>({pitch:n.pitch,time:time(n.startBeat),velocity:n.velocity??78,
      length:time(n.startBeat+n.durationBeats)-time(n.startBeat)}));
    const bars=[...new Set(piece.notes.map(n=>map.barAtBeat(n.startBeat).bar))].map(bar=>({
      bar,start:time(map.beatAtBar(bar)),end:time(map.beatAtBar(bar+1))}));
    return {bars,expression,heardPedal:pedal.length>0,played,ref,start:0,duration:piece.seconds};
  }
  return {release,attack,finish,pedal:(down,t)=>{if(t>=0)pedal.push({time:t,down});}};
}

export function feedback(panel,row,sample,player,guard,repeat,warning){
  if(!row.hits&&!row.extras)return;
  const box=node("details",panel,"","reviewBreakdown");
  node("summary",box,"Разбор нажатий");
  node("small",box,"Совпало "+row.hits+" из "+(row.hits+row.extras)+" нажатий");
  node("small",box,"Пропуски · "+(row.expected-row.hits)+" · лишние · "+row.extras);
  if(warning)node("small",box,"Прослушивание перед проверкой будет учтено как подсказка.","reviewNeedsHelp");
  compareBars(box,row,sample,player,guard,repeat);
  if(!sample?.played.length)return;
  const e=sample.expression;
  if(e?.range>1&&e.hits>=3){
    node("small",box,"Сила нажатий MIDI · "+e.velocity+(e.target!=null?" · в образце "+e.target:""));
    if(e.balance!=null)node("small",box,"Баланс рук · правая относительно левой "+(e.balance>0?"+":"")+e.balance);
  }
  if(e?.held>=2)node("small",box,"Удержание · "+e.hold+" мс · в образце "+e.expectedHold+" мс");
  if(sample.heardPedal&&e)node("small",box,"Педаль · "+e.pedal.presses+" нажатий"+
    (e.pedal.agreement!=null?" · совпадение "+e.pedal.agreement+" %":""));
  const tools=node("div",box,"","reviewTools");
  const cursor=node("span",box,"","pairCursor");cursor.hidden=true;
  for(const [label,key] of [["Образец","ref"],["Моё исполнение","played"]]){
    const b=action(tools,label,()=>guard(null,()=>player.play(sample,key,b,cursor,1)));
  }
  node("small",box,"Без сохранения сравнение доступно до закрытия окна. Звук воспроизводится по нажатиям.");
}
