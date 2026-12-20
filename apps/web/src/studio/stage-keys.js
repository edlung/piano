import {createTimeMap} from "../musical-time.js";
import {pitchName} from "../piano-utils.js";
import {action,node} from "./elements.js";

const unique=piece=>[...new Set(piece.notes.map(n=>n.pitch))].sort((a,b)=>a-b);
const octave=p=>Math.floor(p/12)-1;
const whites=[0,2,4,5,7,9,11];

// Prefer C-based rows, then move either 12-key window to include outliers.
// Keep two distinct ranges with stable touch targets throughout a performance.
export function windowsFor(all){
  let best=null,price=Infinity;
  for(let low=Math.max(0,all[0]-11);low<=Math.min(all[0],104);low++){
    const rest=all.find(n=>n>low+11);
    if(rest==null)return [low,low+12];
    for(let high=Math.max(low+12,all.at(-1)-11);high<=Math.min(116,rest);high++){
      const cost=[low,high].reduce((n,k)=>n+(k%12?1:0)+(whites.includes(k%12)?0:2),0);
      if(cost<price){price=cost;best=[low,high];}
    }
  }
  return best;
}
export function layout(piece){
  const all=unique(piece);
  if(piece.reading&&all.length<=12&&!piece.keys)return {simple:all,ready:true};
  const octaves=[...new Set(all.map(octave))];
  const keys=piece.keys??[octaves[0],octaves[1]??(octaves[0]===8?7:octaves[0]+1)];
  const ready=octaves.every(v=>keys.includes(v));
  const starts=!ready&&!piece.keys?windowsFor(all):null;
  return {keys,ready:ready||!!starts,starts};
}
export function playable(piece,app){
  return layout(piece).ready||!!app.desk.kit.connected;
}
export function keyboardChoice(parent,piece,app,save,separate){
  const {ready,keys,starts}=layout(piece);
  if(!keys)return;
  if(starts){
    node("small",parent,"Клавиши · "+starts.map(p=>pitchName(p)+"–"+pitchName(p+11)).join(" и "),"keyRanges");
    return;
  }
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
  if(piece.keys&&layout({...piece,keys:null}).ready)action(fold,"Подобрать ряды",()=>save(null));
  const map=createTimeMap(piece);
  const start=piece.notes[0].startBeat;
  const first=map.barAtBeat(start).bar;
  const notes=piece.notes.filter(n=>n.startBeat<map.beatAtBar(first+1));
  const separateNotes=list=>{
    const a=list[0].startBeat,end=Math.max(...list.map(n=>n.startBeat+n.durationBeats));
    separate({...piece,notes:list,start:a,end,seconds:(map.beatToSeconds(end)-map.beatToSeconds(a))*100/piece.tempo,
      entries:[],reading:true,keys:undefined});
  };
  if(layout({notes,reading:true}).ready)action(fold,"Такт "+(first+1)+" · без зачёта",()=>separateNotes(notes));
  for(const hand of ["left","right"]){
    const notes=piece.notes.filter(n=>n.hand===hand);
    if(!notes.length)continue;
    let part=notes;
    if(!layout({notes,reading:true}).ready){
      const distinct=new Set();
      const end=notes.find(n=>distinct.add(n.pitch).size>12)?.startBeat;
      part=notes.filter(n=>n.startBeat<end);
    }
    if(part.length)action(fold,(hand==="left"?"Разобрать левую":"Разобрать правую")+
      (part===notes?"":" · начало"),()=>separateNotes(part));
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
    function up(){
      if(pointer===null)return;
      pointer=null;button.classList.remove("pressedKey");release(pitch);
    }
    button.addEventListener("piano:release",up);
    button.onpointerup=button.onpointercancel=button.onlostpointercapture=e=>{if(e.pointerId===pointer)up();};
    button.onclick=e=>{if(!e.detail)attack(pitch,80);};
    return button;
  }
  const {simple,keys,starts}=layout(piece);
  if(simple){for(const pitch of simple)key(keyboard,pitch);return;}
  keyboard.classList.add("splitKeys");
  const ranges=starts??keys.map(k=>(k+1)*12);
  for(const [i,num] of [ranges[1],ranges[0]].entries()){
    const row=node("div",keyboard,"","octaveRow");
    row.setAttribute("role","group");
    row.setAttribute("aria-label",i?"Нижний ряд":"Верхний ряд");
    const boundary=whites.includes(num%12)?0:.42;
    const end=whites.includes((num+11)%12)?0:.42;
    const span=7+boundary+end;
    row.style.paddingInline=(boundary*100/span)+"% "+(end*100/span)+"%";
    let n=0;
    for(let k=0;k<12;k++){
      const pitch=num+k,black=!whites.includes(pitch%12);
      const b=key(row,pitch,black);
      if(black)b.style.left=(100*(n+boundary)/span)+"%";else n++;
    }
  }
}
