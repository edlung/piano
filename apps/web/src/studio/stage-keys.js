import {pitchName} from "../piano-utils.js";
import {action,node} from "./elements.js";

const unique=piece=>[...new Set(piece.notes.map(n=>n.pitch))].sort((a,b)=>a-b);
const octave=p=>Math.floor(p/12)-1;
const whites=[0,2,4,5,7,9,11];

export function layout(piece){
  const all=unique(piece);
  if(piece.reading&&all.length<=12&&!piece.keys)return {simple:all,ready:true};
  const octaves=[...new Set(all.map(octave))];
  const keys=piece.keys??[octaves[0],octaves[1]??(octaves[0]===8?7:octaves[0]+1)];
  return {keys,ready:octaves.every(v=>keys.includes(v))};
}
export function playable(piece,app){
  return layout(piece).ready||!!app.desk.kit.connected;
}
export function keyboardChoice(parent,piece,app,save,separate){
  const {ready,keys}=layout(piece);
  if(!keys)return;
  const fold=node("details",parent,"","keyChoice");
  node("summary",fold,"Клавиши · "+keys.join(" и ")+" окт.");
  keys.forEach((v,i)=>{
    const label=node("label",fold,i?"Верхний ряд":"Нижний ряд");
    const sel=/** @type {HTMLSelectElement} */(node("select",label));
    for(let j=0;j<=8;j++)sel.add(new Option(pitchName((j+1)*12)+" – "+pitchName((j+1)*12+11),String(j)));
    sel.value=String(v);
    sel.onchange=()=>save(keys.map((a,k)=>k===i?Number(sel.value):a));
  });
  if(ready)return;
  if(app.desk.kit.connected){node("small",parent,"Для всей партии потребуется подключённая MIDI-клавиатура.");return;}
  fold.open=true;
  node("small",fold,"Не все клавиши доступны. Смените октавы, подключите MIDI или разберите руки отдельно.");
  for(const hand of ["left","right"]){
    const notes=piece.notes.filter(n=>n.hand===hand);
    if(notes.length)action(fold,hand==="left"?"Разобрать левую":"Разобрать правую",
      ()=>separate({...piece,notes,entries:[],reading:true,keys:undefined}));
  }
}
export function stageKeys(parent,piece,attack,release){
  const keyboard=node("div",parent,"","stageKeys");
  function key(box,pitch,dark=false){
    const button=action(box,pitchName(pitch),()=>{},dark?"raisedKey":"");
    button.setAttribute("aria-label",pitchName(pitch));
    let pointer=null;
    button.onpointerdown=e=>{
      if(e.button!==0||pointer!==null)return;
      pointer=e.pointerId;
      if(button.hasPointerCapture?.(pointer)===false&&e.isTrusted)button.setPointerCapture(pointer);
      button.classList.add("pressedKey");attack(pitch,80,true);
    };
    button.onpointerup=button.onpointercancel=button.onlostpointercapture=e=>{
      if(e.pointerId!==pointer)return;
      pointer=null;button.classList.remove("pressedKey");release(pitch);
    };
    button.onclick=e=>{if(!e.detail)attack(pitch,80);};
    return button;
  }
  const {simple,keys}=layout(piece);
  if(simple){for(const pitch of simple)key(keyboard,pitch);return;}
  keyboard.classList.add("splitKeys");
  for(const [i,num] of [keys[1],keys[0]].entries()){
    const row=node("div",keyboard,"","octaveRow");
    row.setAttribute("role","group");
    row.setAttribute("aria-label",i?"Нижний ряд":"Верхний ряд");
    for(let k=0;k<12;k++){
      const pitch=(num+1)*12+k,black=!whites.includes(k);
      const b=key(row,pitch,black);
      if(black)b.style.left=(100*whites.indexOf(k-1)/7+100/7)+"%";
    }
  }
}
