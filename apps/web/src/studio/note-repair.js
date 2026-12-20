import {pitchName} from "../piano-utils.js";
import {attackRepair} from "./attack-repair.js";
import {applyEdits} from "./piano-edits.js";
import {action,node,rangeName} from "./elements.js";
import {names} from "./astra-controls.js";
import {sameTheme} from "./song-form.js";

const tick=b=>Math.round(480*b);
const starts=(n,b)=>tick(n.startBeat)>=tick(b.a)&&tick(n.startBeat)<tick(b.b);
const held=(n,b)=>tick(n.startBeat+n.durationBeats)>tick(b.b);
export function repairNote(score,version,barIndex,note,operation,source=null,repeat=null){
  const indices=repeat==null?[barIndex]:[barIndex,repeat].sort((a,b)=>a-b);
  const selection={first:indices[0],last:indices.at(-1),hand:source?"right":note?.hand};
  const changes=[];
  const first=score.bars[barIndex];
  if(!first||!["up","down","drop","restore"].includes(operation))throw Error("Выберите такт и ноту.");
  for(const index of indices){
    const bar=score.bars[index];
    const before=version.notes.filter(n=>starts(n,bar)&&n.hand===selection.hand);
    const edit={intent:"note",revision:version.revision,bar:index+1,keep:[],review:[],add:[]};
    const add=(n,delta)=>edit.add.push({hand:selection.hand,role:"melody",pitch:n.pitch+delta,
      velocity:Math.round(n.velocity??72),tick:tick(n.startBeat-bar.a),length:tick(n.durationBeats)});
    if(operation==="restore"){
      if(!source)throw Error("Выберите другую версию.");
      edit.restore=true;
      edit.keep=before.filter(n=>held(n,bar)).map(n=>n.id);
      const donor=source.notes.filter(n=>n.hand==="right"&&starts(n,bar)&&!held(n,bar));
      if(!donor.length)throw Error("В этом варианте нет целых нот мелодии для замены.");
      for(const n of donor)if(!before.some(b=>held(b,bar)&&b.pitch===n.pitch&&starts(n,bar)&&n.startBeat>=b.startBeat))add(n,0);
    }else{
      const possible=note&&before.filter(n=>index===barIndex?n.id===note.id:
        n.pitch===note.pitch&&Math.abs((n.startBeat-bar.a)-(note.startBeat-first.a))<.1);
      if(possible?.length>1)throw Error("В повторе несколько подходящих нот. Исправьте его отдельно.");
      const target=possible?.[0];
      if(!target)throw Error("В повторе нет такой ноты в том же месте. Проверьте его отдельно.");
      if(held(target,bar))throw Error("Эта нота продолжается в следующем такте и защищена.");
      edit.keep=before.filter(n=>n!==target).map(n=>n.id);
      if(operation!=="drop")add(target,operation==="up"?12:-12);
    }
    changes.push(edit);
  }
  const result=applyEdits(score,version,selection,changes);
  return {...result,edit:{selection,changes}};
}

export function noteRepair(parent,app,scores,parts,listen,read,show,reset){
  const box=node("details",parent,"","handSettings repairNotes");
  node("summary",box,"Исправить ноты на слух");
  const heading=node("small",box);
  const fields=node("div",box,"","pianoFields");
  function pick(label){
    return /** @type {HTMLSelectElement} */(node("select",node("label",fields,label)));
  }
  const note=pick("Какая нота"),donor=pick("Вернуть мелодию из"),repeat=pick("Сравнить с повтором");
  const players=node("div",box,"","pianoButtons");
  const original=action(players,"Слушать оригинал",()=>listen.source(original,active,active));
  original.disabled=!listen.hasSource;
  const before=action(players,"Слушать такт",()=>listen.phrase(before,read().version.notes,active,active));
  const source=action(players,"Слушать замену",()=>listen.phrase(source,scores[donor.value].notes,active,active));
  const another=action(players,"Слушать повтор",()=>{
    if(!repeat.value){status.textContent="Укажите такт повтора для сравнения.";repeat.focus();return;}
    compared=true;both.disabled=false;
    listen.phrase(another,read().version.notes,+repeat.value,+repeat.value);});
  const disputed=attackRepair(box,app,show,reset);
  const options=node("div",box,"","pianoButtons");
  const down=action(options,"На октаву ниже",()=>attempt("down"));
  const up=action(options,"На октаву выше",()=>attempt("up"));
  const drop=action(options,"Убрать ноту",()=>attempt("drop"));
  const restore=action(options,"Вернуть мелодию",()=>attempt("restore"));
  const label=node("label",box,"","applyAgain");
  const both=/** @type {HTMLInputElement} */(node("input",label));
  both.type="checkbox";node("span",label,"Изменить и прослушанный повтор");
  const status=node("small",box);
  status.setAttribute("role","status");
  let active=0,compared=false,last,items=[],signature="";
  function forget(){
    compared=false;both.disabled=true;both.checked=false;
  }
  function attempt(op){
    try{
      const {score,version}=read();
      const other=compared&&both.checked?Number(repeat.value):null;
      if(other!=null){
        if(!sameTheme(parts,active,active).some(p=>p.first===other))throw Error("Граница изменилась. Выберите повтор заново.");
        const protectedBar=read().history?.some(v=>v.edit?.changes?.some(e=>e.bar===other+1));
        if(protectedBar)throw Error("Такт "+(other+1)+" уже исправлен вручную. Измените его отдельно.");
      }
      const result=repairNote(score,version,active,items[note.selectedIndex],op,op==="restore"?scores[donor.value]:null,other);
      status.textContent="";
      reset();show(result,{first:active,last:active,hand:result.edit.selection.hand},
        other==null?"Правка ноты":"Из такта "+(active+1)+" в такт "+(other+1)+" · "+result.edit.changes.map(c=>{
          const before=version.notes.filter(n=>starts(n,score.bars[c.bar-1])&&n.hand===result.edit.selection.hand&&!c.keep.includes(n.id));
          const names=list=>list.map(n=>pitchName(n.pitch)).join(", ")||"пауза";
          return "т. "+c.bar+" · "+names(before)+" → "+names(c.add);
        }).join(" / "));
    }catch(err){status.textContent=err.message;}
  }
  repeat.onchange=forget;
  return (score,version,i)=>{
    const key=sameTheme(parts,i,i).map(o=>o.first).join(",");
    if(last===version&&active===i&&signature===key)return;
    signature=key;
    last=version;active=i;forget();status.textContent="";
    heading.textContent=rangeName(i,i)+" · ноты, звучащие за его границей, защищены.";
    disputed(score,version,i);
    items=version.notes.filter(n=>starts(n,score.bars[i]));
    note.replaceChildren(...items.map((n,k)=>new Option(app.pitchName(n.pitch)+" · "+(n.hand==="left"?"Л":"П")+
      " · доля "+(1+n.startBeat-score.bars[i].a).toFixed(2),String(k))));
    down.disabled=up.disabled=drop.disabled=!items.length;
    donor.replaceChildren(...Object.keys(scores).filter(k=>scores[k]!==score).map(k=>new Option(names[k],k)));
    if(!donor.length)donor.add(new Option("Исходные ноты","local"));
    const others=sameTheme(parts,i,i);
    repeat.replaceChildren(...others.map(x=>new Option("Такт "+(x.first+1),String(x.first))));
    if(others.length>1){repeat.add(new Option("Выберите повтор",""),0);repeat.selectedIndex=0;}
    repeat.parentElement.hidden=label.hidden=another.hidden=!others.length;
    restore.disabled=source.disabled=!donor.length;
  };
}
