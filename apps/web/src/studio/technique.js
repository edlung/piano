import {writeArrangementMidi} from "../midi-writer.js";
import {action,hands,node} from "./elements.js";
import {recurring} from "./mentor.js";
import {preview} from "./listen.js";
import {createTimeMap} from "../musical-time.js";

const scale=[0,2,4,5,7,9,11,12];
const roots=new Map([[60,"До"],[62,"Ре"],[67,"Соль"]]);
const names={scale:"Гамма",broken:"Арпеджио",chords:"Каденция",leaps:"Интервалы",
  pulse:"Ровность",independent:"Независимость рук",swell:"Динамика",jump:"Трудный переход"};
const advice={
  scale:"Октава вверх и обратно. В правой руке подведите первый палец после третьего. В левой перенесите третий через первый.",
  broken:"Плавно переносите кисть вдоль клавиатуры. Не удерживайте предыдущий звук пальцем при смене позиции.",
  chords:"Тоника, субдоминанта, доминанта и возврат. Готовьте три пальца одновременно.",
  leaps:"Через ступень вверх и вниз. Подготовьте следующую позицию до нажатия.",
  pulse:"Сохраняйте одинаковое время между звуками. Сравните ритм и плавность после прохода.",
  independent:"Два нажатия справа на одну ноту слева. Левую держите до следующей доли.",
  swell:"Постепенно усиливайте звук и снова смягчайте. Уровень нажатия измеряется только по MIDI.",
  jump:"Сыграйте переход из вашей пьесы по очереди в обоих направлениях. Держите ровный пульс.",
};
export function makeEtude(kind,root=60,side="both",jump=null) {
  const notes=[];
  for(const hand of ["left","right"]) {
    const left=hand==="left";
    if(kind==="jump"?jump?.hand!==hand:side!=="both" && side!==hand) continue;
    const push=(step,startBeat,durationBeats,finger,velocity=74)=>notes.push({
      pitch:kind==="jump"?step:root-(left?12:0)+step,hand,startBeat,durationBeats,velocity,finger,
    });
    if(kind==="chords") {
      for(const [i,pitches] of [[0,4,7],[0,5,9],[2,7,11],[0,4,7]].entries())
        pitches.forEach((p,j)=>push(p,i*2,1.8,(left?[5,3,1]:[1,3,5])[j]));
    } else if(kind==="scale" || kind==="broken") {
      const pattern=kind==="scale"?scale:[0,4,7,12];
      const fingers=kind==="scale"?(left?"54321321":"12312345"):(left?"5421":"1235");
      const length=pattern.length-1;
      for(let i=0;i<=length*2;i++) {
        const j=Math.min(i,2*length-i);
        push(pattern[j],i*.5,i===2*length?.95:.45,Number(fingers[j]));
      }
    } else if(kind==="jump") {
      for(let i=0;i<12;i++) push(i%2?jump.pitch:jump.from,i*.5,.43,undefined);
    } else {
      const slow=kind==="independent" && left;
      const order=kind==="leaps"?[0,2,1,3,2,4,3,1]:[0,1,2,3,4,3,2,1];
      for(let i=0;i<(slow?8:16);i++) {
        const k=slow?[0,4,3,4][i%4]:order[i%8];
        push(scale[k],i*(slow?1:.5),slow?.93:.43,left?5-k:k+1,kind==="swell"?40+8*Math.min(i,15-i):72);
      }
    }
  }
  return notes.sort((a,b)=>a.startBeat-b.startBeat || a.pitch-b.pitch);
}

// Apply the prescribed fingering only to generated exercise notes.
export function markEtude(song,exercise) {
  const key=(p,t,h)=>[p,Math.round(t*480),h].join("/");
  const map=new Map(exercise.notes.map(n=>[key(n.pitch,n.startBeat,n.hand),n]));
  for(const n of song.notes) {
    const hand=n.channel===1?"left":"right";
    const source=map.get(key(n.pitch,n.startBeat,hand));
    if(source) {n.hand=hand;n.suggestedFinger=source.finger;}
  }
  song.exerciseKind=exercise.kind;
}

export function renderTechnique(panel,app) {
  const course=app.doc.song?app.guide.current():{sessions:[]};
  const jump=recurring(course.sessions).find(n=>n.repeat>=2 && ["left","right"].includes(n.hand) && [n.from,n.pitch].every(p=>Number.isInteger(p)&&p>=21&&p<=108));
  let kind=jump?"jump":"scale",root=60,side=jump?.hand??"both";
  const head=node("section",panel,"","studioBlock");
  node("h3",head,"Техника игры");
  const choices=node("div",head,"","academyTiles");
  const sides=node("div",head,"","labButtons");
  const keys=node("div",head,"","labButtons");
  const card=node("section",panel,"","studioBlock academyLead");
  const name=node("h3",card);
  const tip=node("p",card);
  const guide=node("div",card,"","fingerSequence");
  const bpmLabel=node("label",card,"","studioLine");
  const value=node("span",bpmLabel);
  const bpm=/** @type {HTMLInputElement} */(node("input",bpmLabel));
  bpm.type="range";bpm.min="45";bpm.max="130";bpm.step="5";bpm.value="75";bpm.setAttribute("aria-label","Темп упражнения");
  let notes=[],timeMap;
  const appForPreview={...app,get doc(){return {timeMap};}};
  const player=preview(appForPreview,card,"Послушать упражнение",()=>({notes,first:0,last:notes.at(-1).startBeat+2}));
  async function start(mode) {
    player.stop();
    const song={tempoEvents:[{beat:0,bpm:bpm.valueAsNumber}]};
    const bytes=writeArrangementMidi(song,{rightHand:notes.filter(n=>n.hand==="right"),leftHand:notes.filter(n=>n.hand==="left")});
    await app.study(bytes,name.textContent,{notes,kind,mode,side});
  }
  const go=node("div",card,"","labButtons");
  action(go,"Разобрать по нотам",()=>start("wait"));
  action(go,"Играть в ритме",()=>start("practice"),"primaryButton");
  node("small",card,"Упражнение откроется отдельно. В игре с оценкой два уверенных прохода подряд повышают скорость на 5 процентных пунктов до 120 %. Цифры обозначают рекомендуемые пальцы.");
  function update() {
    player.stop();
    for(const [group,active] of [[choices,kind],[sides,side],[keys,String(root)]])
      for(const b of group.children) b.setAttribute("aria-pressed",String(b.getAttribute("data-choice")===active));
    keys.hidden=kind==="jump";sides.hidden=kind==="jump" || kind==="independent";
    notes=makeEtude(kind,root,side,jump);
    name.textContent=names[kind]+" · "+(kind==="jump"?app.pitchName(jump.from)+" → "+app.pitchName(jump.pitch):roots.get(root)+" мажор");
    tip.textContent=advice[kind];
    value.textContent=bpm.value+" уд/мин";
    timeMap=createTimeMap({tempoEvents:[{beat:0,bpm:bpm.valueAsNumber}]});
    guide.replaceChildren();
    for(const hand of ["right","left"]) {
      const part=notes.filter(n=>n.hand===hand);
      if(!part.length) continue;
      const row=node("div",guide);
      node("small",row,hands[hand]);
      const digits=node("div",row);
      for(const n of part) {
        const digit=node("span",digits,n.finger??app.pitchName(n.pitch));
        digit.title=app.pitchName(n.pitch);
        digit.classList.toggle("thumb",n.finger===1);
      }
    }
  }
  for(const [key,text] of Object.entries(names)) {
    if(key==="jump" && !jump) continue;
    action(choices,text,()=>{kind=key;if(kind==="independent") side="both";if(kind==="jump")side=jump.hand;update();}).dataset.choice=key;
  }
  for(const [key,text] of Object.entries(hands))
    action(sides,text,()=>{side=key;update();}).dataset.choice=key;
  for(const [key,text] of roots)
    action(keys,text+" мажор",()=>{root=key;update();}).dataset.choice=String(key);
  bpm.oninput=update;update();
}
