import {layout} from "./stage-keys.js";
import {table} from "./storage.js";
import {scope} from "./import-cache.js";
import {pieceKey,reference} from "./programme-events.js";
import {action,node,rangeName,hands} from "./elements.js";
import {pitchName} from "../piano-utils.js";
import {createTimeMap} from "../musical-time.js";

const saved=table("keyboard-journeys");
const fits=notes=>layout({notes,reading:false}).ready;
const sides=["left","right"];
export function sections(score){
  const map=createTimeMap(score),bars=new Map();
  for(const n of score.notes){
    const index=map.barAtBeat(n.startBeat).bar;
    const group=bars.get(index)??[];
    group.push(n);bars.set(index,group);
  }
  const rows=[...bars],out=[];
  // Keep each attack in one assessed exercise. At a wide bar, keep both
  // hands on the same bar range so either can serve as the accompaniment.
  for(let i=0;i<rows.length;){
    const [first,initial]=rows[i];
    const duet=!fits(initial)&&initial.every(n=>sides.includes(n.hand));
    const possible=list=>duet?sides.every(h=>fits(list.filter(n=>n.hand===h))):fits(list);
    let j=i,notes=initial;
    if(possible(initial))while(j+1<rows.length&&rows[j+1][0]-first<8){
      const joined=notes.concat(rows[j+1][1]);
      if(!possible(joined)||duet&&fits(rows[j+1][1]))break;
      notes=joined;j++;
    }
    for(const hand of duet?sides:["both"]){
      const own=hand==="both"?notes:notes.filter(n=>n.hand===hand);
      if(!own.length)continue;
      const partner=hand==="both"?null:notes.filter(n=>n.hand!==hand);
      out.push({first,last:rows[j][0],notes:own,hand,partner,ready:fits(own)});
    }
    i=j+1;
  }
  return out;
}
export function sectionScore(score,part,tempo){
  const map=createTimeMap(score);
  const start=map.beatAtBar(part.first),end=Math.min(score.end,map.beatAtBar(part.last+1));
  const crosses=score.notes.some(n=>n.startBeat<start&&n.startBeat+n.durationBeats>start+.0001||
    n.startBeat<end&&n.startBeat+n.durationBeats>end+.0001);
  const pedal=([start,end]).some(edge=>(score.pedalEvents??[]).findLast(p=>p.beat<edge)?.value>=64);
  return {...score,...part,start,end,tempo,keys:null,reading:false,entries:[],crosses:crosses||pedal,
    seconds:(map.beatToSeconds(end)-map.beatToSeconds(start))*100/tempo};
}

export function keyboardJourney(parent,item,app,practice,restore,opened){
  const {score}=item,owner=scope(),id=JSON.stringify([owner,pieceKey(reference(item))]);
  const fold=node("details",parent,"","keyboardJourney");
  node("summary",fold,"Пройти по частям");
  const panel=node("div",fold,"","sectionRoute");
  const valid=()=>fold.isConnected&&owner===scope();
  let route=null,position={id,index:0,tempo:score.tempo,done:[]},busy=false;
  const message=node("small",fold);message.setAttribute("role","status");
  async function commit(patch){
    position={...position,...patch};
    try{await saved.put(position);return true;}
    catch{message.textContent="Не удалось сохранить место. Проверьте память устройства.";return false;}
  }
  function draw(){
    if(!valid())return;
    panel.replaceChildren();
    const {index,tempo,done}=position,part=route[index];
    const clip=sectionScore(score,part,tempo);
    node("strong",panel,"Разобрано по частям · "+done.length+" из "+route.length);
    node("small",panel,"Обе руки вместе или с партнёром. Полный прогон засчитывается отдельно.");
    const choice=/** @type {HTMLSelectElement} */(node("select",node("label",panel,"Фрагмент")));
    for(const [i,p] of route.entries())
      choice.add(new Option((done.includes(i)?"✓ ":"")+rangeName(p.first,p.last)+" · "+hands[p.hand],String(i)));
    choice.value=String(index);
    choice.onchange=async()=>{await commit({index:Number(choice.value)});draw();};
    const speed=/** @type {HTMLInputElement} */(node("input",node("label",panel,"Темп, %")));
    speed.type="number";speed.min="40";speed.max="120";speed.value=String(tempo);speed.required=true;
    speed.onchange=()=>{if(speed.reportValidity())void commit({tempo:speed.valueAsNumber});};
    if(clip.crosses)node("small",panel,"На границе есть удержание или педаль. Проверьте стык отдельно.");
    if(!part.ready){
      node("small",panel,rangeName(part.first,part.last)+" · для этого диапазона нужен MIDI.");
      if(!app.desk.kit.connected)return;
    }else{
      const {starts,keys}=layout(clip);
      const ranges=starts??keys.map(k=>(k+1)*12);
      node("small",panel,"Ряды · "+ranges.map(n=>pitchName(n)+"–"+pitchName(n+11)).join(" и "));
    }
    const run=async(piece,bridge=false)=>{
      if(busy||!valid()||!speed.reportValidity())return;
      busy=true;
      const stored=await commit({tempo:speed.valueAsNumber,index});
      if(!valid())return;
      const exercise=sectionScore(score,piece,position.tempo);
      practice(exercise,item.title+" · "+rangeName(piece.first,piece.last)+" · "+hands[piece.hand]+" · без зачёта",async result=>{
        const ok=!bridge&&result.complete&&result.hits===result.expected&&!result.extras&&!result.issues.length;
        let written=stored;
        if(ok&&owner===scope()){
          const wins=[...new Set([...done,index])];
          const next=route.findIndex((p,n)=>n>index&&!wins.includes(n));
          const fallback=route.findIndex((p,n)=>!wins.includes(n));
          written=await commit({done:wins,index:next>=0?next:fallback>=0?fallback:index});
        }
        const recap=result.status==="stopped"?"Остановлено":result.status==="silent"?"Нет входных нот":
          "Совпало "+result.hits+" из "+result.expected+" · лишних "+result.extras;
        restore(id,!written?"Не удалось сохранить место. Проверьте память устройства.":
          recap+(bridge?" · стык без зачёта":ok?" · фрагмент получился":" · можно повторить"));
      });
    };
    action(panel,"Продолжить с такта "+(part.first+1),()=>run(part),"primaryButton");
    const from=part.first-1;
    if(from>=0){
      const joined=score.notes.filter(n=>{const i=createBar(n);return i>=from&&i<=part.first;});
      function createBar(n){return map.barAtBeat(n.startBeat).bar;}
      const both=fits(joined);
      const hand=both?"both":part.hand;
      for(const side of hand==="both"&&!both?sides:[hand]){
        const notes=joined.filter(n=>side==="both"||n.hand===side);
        if(!notes.length||!fits(notes)||!notes.some(n=>createBar(n)===from))continue;
        action(panel,"Сыграть стык · "+hands[side],()=>run({first:from,last:part.first,hand:side,notes,
          partner:joined.filter(n=>!notes.includes(n))},true));
      }
    }
  }
  const map=createTimeMap(score);
  fold.ontoggle=async()=>{
    if(!fold.open||route)return;
    route=sections(score);if(!route.length)return;
    const old=await saved.get(id).catch(()=>null);
    if(old&&route[old.index])position=old;
    draw();
    if(opened?.id===id&&valid()){
      message.textContent=opened.text;
      panel.querySelector("button")?.focus();
    }
  };
  if(opened?.id===id)fold.open=true;
}
