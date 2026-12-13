import {node,action} from "./elements.js";
import {changeAttack,confirmAttack,scoreNotes} from "./attack-review.js";
import {preview} from "./listen.js";

// Proposals are optional. Keep the existing score unless the user confirms
// individual checkboxes, and never re-open an already resolved disagreement.
export function chordProposal(pending,n,seconds,score) {
  if(!n || n.done) return [];
  const time=seconds(n.beat);
  const near=other=>Math.abs(seconds(other.beat)-time)<=.060001;
  const group=pending.filter(other=>!other.done && near(other));
  const chord=score.filter(m=>Math.abs(seconds(m.startBeat)-time)<=.065);
  return group.map(item=>{
    const overtone=item.remove && item.origin==="primary" && item.risk>=75 &&
      chord.some(other=>[12,19,24,28,31,36].includes(item.pitch-other.pitch) && other.velocity>=item.velocity);
    const add=!item.remove && item.origin==="alternate" && !item.filtered &&
      item.velocity>=45 && seconds(item.beat+item.duration)-seconds(item.beat)>=.18 &&
      !chord.some(m=>m.pitch===item.pitch);
    const why=overtone?"Тихий обертон под вопросом · риск "+item.risk+"/100":
      add?"Устойчивое нажатие второй модели":item.filtered?"Уже отфильтрована":"Проверьте на слух";
    return {item,selected:overtone||add,why};
  });
}

export function applyGroup(base,proposals) {
  let next=base;
  for(const {item,selected} of proposals) {
    if(item.done) continue;
    if(selected && !item.remove) {
      const duplicate=scoreNotes(next).some(n=>n.pitch===item.pitch && Math.abs(n.startBeat-item.beat)<.04);
      if(duplicate) return null;
    }
    next=selected?changeAttack(next,item):confirmAttack(next,item);
  }
  return next.leftHand.length+next.rightHand.length ? next : null;
}

export function chordReview(parent,app,group,player,clip,commit) {
  parent.replaceChildren();
  if(group.length<2) return;
  const version=app.doc.version;
  node("strong",parent,"Проверить аккорд · "+group.length+" спорных нот");
  node("p",parent,"Отмеченные ноты изменятся. Для остальных сохранится текущее звучание. Все решения отменяются одним шагом.");
  for(const proposal of group) {
    const n=proposal.item;
    const label=node("label",parent);
    const toggle=/** @type {HTMLInputElement} */(node("input",label));
    toggle.type="checkbox";toggle.checked=proposal.selected;
    const copy=node("span",label);
    node("b",copy,(n.remove?"Убрать ":"Добавить ")+app.pitchName(n.pitch));
    node("small",copy,proposal.why);
    toggle.onchange=()=>{player.stop();proposal.selected=toggle.checked;update();};
  }
  const choices=node("div",parent,"","labButtons");
  let next=null;
  preview(app,choices,"Послушать аккорд с правками",()=>clip(scoreNotes(next)),player);
  const play=/** @type {HTMLButtonElement} */(choices.querySelector("button"));
  const apply=action(choices,"",()=>{
    if(!next || app.doc.version!==version || !parent.isConnected) return;
    commit(next,group.some(p=>p.selected));
  },"primaryButton");
  const message=node("small",parent);
  function update() {
    next=applyGroup(app.doc.baseArrangement,group);
    const changes=group.filter(p=>p.selected).length;
    apply.textContent=changes?"Принять аккорд · правок "+changes:"Оставить весь аккорд";
    apply.disabled=play.disabled=!next;
    message.textContent=next?"":"Нельзя удалить все ноты или добавить дубликат.";
  }
  update();
}
