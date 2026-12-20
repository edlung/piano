import {layoutFor} from "./lesson-path.js";
import {pacedTask} from "./tempo-steps.js";
import {node,action} from "./elements.js";

export function sendToLesson(app,first,last,mode,tempo=85) {
  const {doc}=app;
  app.selectBarRange(first,last);
  if(mode==="duet")return app.open("duet");
  if(mode==="play")return;
  const task=app.day.choose({score:layoutFor(doc).score,tempo,anchor:first,hand:"both"},last,"piece");
  if(mode==="steps"){
    const control={...task,block:"control",mode:"practice",tempo:task.target,lead:true};
    app.day.replace(pacedTask(control,Math.max(40,tempo-20)));
  }else app.day.replace(task);
}

export function nextHint(bar) {
  const notes=bar.events.filter(e=>e.ref && e.actual);
  const left=notes.filter(e=>e.ref.hand==="left"&&e.actual.midi);
  const right=notes.filter(e=>e.ref.hand==="right"&&e.actual.midi);
  const diff=list=>list.reduce((total,e)=>total+e.actual.velocity-e.ref.velocity,0)/list.length;
  const miss=bar.events.find(e=>e.kind==="miss");
  if(miss)return "Медленно сыграйте пропуск MIDI "+miss.pitch+" "+(miss.ref.hand==="left"?"левой":"правой")+" рукой трижды без паузы перед ним.";
  if(left.length&&right.length&&diff(left)-diff(right)>15)
    return "Сыграйте бас тише. По MIDI левая рука сильнее образца относительно правой на "+Math.round(diff(left)-diff(right))+" единиц.";
  for(const [kind,tip] of [["early","Дождитесь следующей доли"],["late","Подготовьте смену позиции чуть раньше"]]){
    const errors=notes.filter(e=>e.kind===kind);
    if(errors.length)return tip+". Повторите такт под метроном и сократите число "+(kind==="early"?"ранних":"поздних")+" нажатий с "+errors.length+" до нуля.";
  }
  return bar.errors?"Сыграйте по одной руке без лишних нажатий.":"Повторите такт дважды с той же точностью.";
}

export function practiceHint(parent,app,bar){
  const group=node("details",parent,"","phraseAdvice");
  node("summary",group,"Совет для такта "+(bar.index+1));
  node("p",group,nextHint(bar));
  node("small",group,"По вашим нажатиям на этом устройстве. Запись и оценка не передаются.");
  const row=node("div",group,"","pianoButtons");
  for(const [mode,text] of [["day","Мой день"],["duet","Дуэт"],["steps","По ступеням"]])
    action(row,text,()=>sendToLesson(app,bar.index,bar.index,mode));
}
