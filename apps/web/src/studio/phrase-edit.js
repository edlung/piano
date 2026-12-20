import {applyEdits} from "./piano-edits.js";
const tick=b=>Math.round(b*480);
const velocity=v=>Math.round(Math.max(1,Math.min(127,v)));
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

// Without a provider this is an explicitly local template. A returned Astra
// plan uses the same renderer and is audited before a preview can be accepted.
export function template(phrase){
  return phrase.bars.map((_,i)=>{
    const action=phrase.action;
    const pattern=phrase.hand==="right"?0:({simple:1,flow:2,pulse:3,soft:0,concert:i%2?4:2})[action];
    return [i,pattern,i%3,action==="soft"?-12:action==="concert"?i*2-3:-3,action==="pulse"?64:88];
  });
}
function validate(plan,phrase){
  const bad=()=>{throw Error("Получена некорректная правка. Партия сохранена.");};
  if(!Array.isArray(plan)||plan.length!==phrase.bars.length)bad();
  plan.forEach((row,i)=>{
    if(!Array.isArray(row)||row.length!==5||!row.every(Number.isInteger))bad();
    const [j,pitchPattern,offset,change,hold]=row;
    if(i!==j||pitchPattern<0||pitchPattern>4||offset<0||offset>2||change < -24||change>18||hold<50||hold>100||
       ((phrase.hand==="right"||phrase.action==="soft")&&pitchPattern!==0))bad();
  });
}

function broken(before,bar,row,version,limit){
  const [,pattern,rotation,gain,gate]=row;
  const from=tick(before[0].startBeat-bar.a),size=tick(bar.b-bar.a);
  const pitches=[];
  const high=Math.min(60,limit-1);
  const target=clamp(Math.min(...before.map(n=>n.pitch)),35,49);
  for(let p=27;p<=high;p++)if(bar.chord.tones.includes(p%12))pitches.push(p);
  const roots=pitches.filter(p=>p%12===bar.chord.root);
  const bass=roots.sort((a,b)=>Math.abs(a-target)-Math.abs(b-target))[0];
  if(bass==null)throw Error("Слишком мало места под мелодией. Выберите другую фразу.");
  const chord=pitches.filter(p=>p>bass&&p-bass<=(version.leftSpan??version.span));
  const stride=version.level===0?960:pattern===2||pattern===3?240:480;
  const starts=[from];
  if(pattern!==1){
    for(let t=pattern===3?Math.floor(stride/2):stride;t<size;t+=stride){
      if(t-starts.at(-1)<Math.max(210,stride*.75)||pattern===3&&Math.floor(t/stride)%3===1)continue;
      starts.push(t);
    }
  }
  return starts.map((t,i)=>{
    const step=i&&chord.length&&(pattern!==4||i%2);
    const pitch=step?chord[(i-1+rotation)%chord.length]:bass;
    const end=starts[i+1]??size;
    return {tick:t,pitch,length:Math.max(1,Math.floor((end-t)*gate/100)),hand:"left",
      role:pitch===bass?"arranged_bass":"arranged_chord",velocity:velocity((before[0].velocity??57)+gain-(step?6:0))};
  });
}

export function renderPlan(score,version,selection,phrase,plan){
  validate(plan,phrase);
  const {hand,first}=selection;
  if(phrase.hand!==hand||plan.length!==selection.last-first+1)throw Error("Выберите фразу заново.");
  const changes=[];
  for(const row of plan){
    const [offset,pattern,,gain,gate]=row;
    const bar=score.bars[first+offset];
    const inBar=n=>tick(n.startBeat)>=tick(bar.a)&&tick(n.startBeat)<tick(bar.b);
    const before=version.notes.filter(n=>n.hand===hand&&inBar(n));
    if(!before.length)continue;
    const edit={bar:bar.i+1,revision:version.revision,keep:[],review:[],add:[]};
    const tied=n=>tick(n.startBeat+n.durationBeats)>tick(score.bars[selection.last].b);
    if(pattern&&bar.chord&&!before.some(tied)){
      const right=version.notes.filter(n=>n.hand==="right"&&n.startBeat<bar.b&&n.startBeat+n.durationBeats>bar.a);
      edit.add=broken(before,bar,row,version,Math.min(109,...right.map(n=>n.pitch)));
    }else{
      for(const n of before){
        if(tied(n)){edit.keep.push(n.id);continue;}
        if(phrase.action==="simple"&&hand==="right"&&n.role==="harmony"&&before.some(x=>x.role!=="harmony"))continue;
        const t=tick(n.startBeat-bar.a);
        const length=Math.max(1,Math.min(tick(bar.b-bar.a)-t,Math.round(tick(n.durationBeats)*gate/100)));
        edit.add.push({hand,tick:t,length,pitch:n.pitch,role:"melody",velocity:velocity((n.velocity??70)+gain)});
      }
    }
    if(edit.add.length||edit.keep.length!==before.length)changes.push(edit);
  }
  if(!changes.length)throw Error("В этих тактах нет доступных изменений.");
  return {...applyEdits(score,version,selection,changes),edit:{selection,changes}};
}
