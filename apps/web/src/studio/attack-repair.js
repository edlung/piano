import {node,action} from "./elements.js";
import {applyEdits} from "./piano-edits.js";

const tick=x=>Math.round(x*480);
export function disputed(song,version,bar){
  const data=song.analysis?.comparison;
  if(!Array.isArray(data?.filteredPrimary))return [];
  return data.filteredPrimary.filter(n=>Number.isInteger(n?.pitch)&&n.pitch>=21&&n.pitch<=108&&
    Number.isFinite(n.start)&&n.start>=bar.a&&n.start<bar.b&&Number.isFinite(n.duration)&&n.duration>0&&
    !version.notes.some(v=>v.pitch===n.pitch&&Math.abs(v.startBeat-n.start)<.045));
}
export function returnAttack(score,version,i,n){
  const bar=score.bars[i];
  if(!n||!bar||n.start<bar.a||n.start>=bar.b)throw Error("Укажите ноту этого такта.");
  const hand=n.hand==="left"?"left":"right";
  const selection={first:i,last:i,hand};
  const keep=version.notes.filter(v=>v.hand===hand&&tick(v.startBeat)>=tick(bar.a)&&tick(v.startBeat)<tick(bar.b)).map(v=>v.id);
  const add=[{pitch:n.pitch,tick:tick(n.start-bar.a),length:tick(n.duration),hand,
    role:"melody",velocity:Math.round(n.velocity??72)}];
  if(add[0].tick+add[0].length>tick(bar.b-bar.a))throw Error("Нота звучит за границей такта. Восстановите её в разделе «Запись».");
  const changes=[{intent:"note",restore:true,filtered:true,revision:version.revision,bar:i+1,keep,review:[],add}];
  const proposed=applyEdits(score,version,selection,changes);
  return {...proposed,edit:{selection,changes}};
}
export function attackRepair(parent,app,show,reset){
  const area=node("div",parent,"","progressLine");
  const label=node("label",area,"Спорные атаки · исключены при распознавании");
  const select=/** @type {HTMLSelectElement} */(node("select",label));
  const status=node("small",area);
  status.setAttribute("role","status");
  return (score,version,index)=>{
    const pending=disputed(app.doc.song,version,score.bars[index]);
    area.hidden=!pending.length;
    if(!pending.length)return;
    select.replaceChildren(...pending.map((n,i)=>new Option(app.pitchName(n.pitch)+" · доля "+
      (1+n.start-score.bars[index].a).toFixed(2),String(i))));
    status.textContent="Сравните оригинал и такт выше. Проверьте возвращённую ноту до сохранения.";
    area.querySelector("button")?.remove();
    action(area,"Проверить возврат ноты",()=>{
      try{
        const result=returnAttack(score,version,index,pending[select.selectedIndex]);
        reset();show(result,result.edit.selection,"Возврат спорной ноты");
      }catch(e){status.textContent=e.message;}
    });
  };
}
