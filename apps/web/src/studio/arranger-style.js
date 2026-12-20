import {playability} from "./piano-score.js";

export const colors={source:"Исходный рисунок",bass:"Редкий бас",pair:"Любитель · бас и аккорд",
  wave:"Романтический · арпеджио",ballad:"Поп-баллада",jazz:"Джаз · синкопы",stage:"Концертный"};
export const density=["Свободно","Умеренно","Насыщенно"];
export const defaults={style:"source",left:9,density:1,tempo:70};
const shapes={
  bass:[[0,0]],
  pair:[[0,0],[.5,1],[.5,2]],
  wave:[[0,0],[.25,1],[.5,2],[.75,1]],
  ballad:[[0,0],[.375,2],[.5,1],[.75,2]],
  jazz:[[0,0],[.375,1],[.375,2],[.625,0],[.875,1]],
  stage:[[0,0],[.125,1],[.25,2],[.375,1],[.5,0],[.625,2],[.75,1],[.875,2]]
};
export function shapeVersion(score,base,config,parts=[]){
  const {style,left,density:amount}=config;
  const {level,span}=base;
  if(!Object.hasOwn(colors,style)||!Number.isInteger(left)||left<5||left>12||![0,1,2].includes(amount))
    throw Error("Проверьте параметры рук.");
  if(style==="source"&&left===span&&amount===1&&!config.styles?.length)return {...base,leftSpan:left};
  const right=base.notes.filter(n=>n.hand==="right");
  const low=base.notes.filter(n=>n.hand==="left");
  const rejected=[];
  const candidate=[];
  let r=0,l=0,pos=0;
  for(const bar of score.bars){
    const {a,b,i,chord}=bar;
    while(pos<parts.length&&parts[pos].last<i)pos++;
    const theme=parts[pos]?.first<=i?parts[pos]:null;
    const custom=config.styles?.findLast(s=>i>=s.first&&i<=s.last);
    const pattern=custom?.style??style;
    const old=l;
    while(l<low.length&&low[l].startBeat<b)l++;
    if(pattern==="source"&&!amount){if(l>old)candidate.push(low[old]);continue;}
    if(pattern==="source"&&amount===1){
      for(let k=old;k<l;k++)candidate.push(low[k]);
      continue;
    }
    if(!chord||!bar.notes.length)continue;
    while(r<right.length&&right[r].startBeat+right[r].durationBeats<=a)r++;
    let ceiling=60;
    for(let k=r;k<right.length&&right[k].startBeat<b;k++)ceiling=Math.min(ceiling,right[k].pitch-1);
    let bass=48+chord.root;
    while(bass>Math.min(49,ceiling))bass-=12;
    if(bass<24)continue;
    const choices=[bass];
    for(let p=bass+1;p<=Math.min(ceiling,bass+left);p++)if(chord.tones.includes(p%12))choices.push(p);
    const strong=theme?.hook||theme?.occurrence>0;
    const sparse=amount===0||level===0;
    const shape=shapes[sparse?"bass":pattern==="source"?"stage":pattern];
    const seen=new Set();
    for(const [j,[fraction,degree]] of shape.entries()){
      if(j&&level<2&&amount===1&&fraction*8%2===1&&pattern==="stage"&&!strong)continue;
      const pitch=choices[degree%choices.length];
      const startBeat=Math.round(Math.max(bar.notes[0].startBeat,a+(b-a)*fraction)*480)/480;
      const until=Math.min(b,Math.max(...bar.notes.map(n=>n.startBeat+n.durationBeats)));
      if(startBeat>=until-.04||seen.has(startBeat+"-"+pitch))continue;
      seen.add(startBeat+"-"+pitch);
      const after=shape.find(([t])=>t>fraction)?.[0]??1;
      const ratio=pattern==="jazz"?.56:pattern==="wave"?.96:.82;
      const durationBeats=Math.min(until-startBeat,(after-fraction)*(b-a)*ratio);
      if(durationBeats<.04)continue;
      candidate.push({id:"back-"+i+"-"+j,pitch,hand:"left",startBeat,durationBeats,
        role:degree?"arranged_chord":"arranged_bass",velocity:48+(degree?0:9)+(strong?7:0)+level*3,generated:true});
    }
  }
  // Reserve sounding and future melody before filtering bass. The filter can
  // only discard accompaniment. A new style never changes a right-hand note.
  r=0;
  const safe=candidate.filter(n=>{
    const end=n.startBeat+n.durationBeats;
    while(r<right.length&&right[r].startBeat+right[r].durationBeats<=n.startBeat)r++;
    for(let j=r;j<right.length&&right[j].startBeat<end;j++){
      if(right[j].startBeat+right[j].durationBeats>n.startBeat&&right[j].pitch<=n.pitch){
        rejected.push({note:n,reason:"Мелодия"});return false;
      }
    }
    return true;
  });
  const {accepted,errors}=playability(safe,score.map,level,left,true);
  const check=playability([...right,...accepted],score.map,level,span,false,left);
  if(check.errors.length)throw Error("Сопровождение выходит за размах руки.");
  return {...base,leftSpan:left,notes:check.accepted,skipped:[...base.skipped,...errors,...rejected]};
}
