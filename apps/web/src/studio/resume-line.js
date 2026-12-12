import {action,hands,node,rangeName} from "./elements.js";
import {stages} from "./recall-cues.js";

export function renderResume(container,app,kind) {
  const data=app.checkpoints.route(kind);
  if(!data) return;
  const memory=kind==="memory";
  const name=memory?"Наизусть":"Умный дуэт";
  const label=memory?stages[data.stage-1]:"";
  const button=action(container,"",()=>{
    // Opening a piece never plays audio. Validate again at the user gesture.
    const saved=app.checkpoints.route(kind);
    if(!saved) {app.notify("Эта тренировка уже завершена.");app.open("plan");return;}
    if(saved.first!==data.first || saved.last!==data.last || saved.hand!==data.hand ||
       saved.tempo!==data.tempo || saved.stage!==data.stage) {
      app.notify("На другом экране изменился этап. Выберите его в плане.");
      app.open("plan");return;
    }
    if(memory) app.memory.resume(saved);
    else app.duet.resume(saved);
  },"studyJump");
  button.dataset.study=kind;
  const current=memory?data.stage:data.hand==="both"?3:data.learned.length?2:1;
  const total=memory?4:3;
  const position=node("span",button,current+"/"+total,"jumpPosition");
  position.style.setProperty("--fill",current*100/total+"%");
  const text=node("span",button);
  node("strong",text,"Продолжить · "+name);
  const details=node("small",text);
  node("span",details,[rangeName(data.first,data.last),hands[data.hand]].join(" · "));
  node("span",details,(memory?label+" · ":"")+"Темп "+data.tempo+" %");
  const arrow=node("span",button,"▶","jumpIcon");
  arrow.setAttribute("aria-hidden","true");
  return button;
}
