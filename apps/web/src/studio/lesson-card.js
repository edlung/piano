import {dayTotals,eventsFor,overview,previous,unionEvents,zoneOf} from "./journal.js";
import { node,action,hands,rangeName } from "./elements.js";

const clock=s=>Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
const taskName=t=>rangeName(t.first,t.last)+" · "+hands[t.hand]+" · "+t.tempo+" %";
export function renderLesson(panel,app,plan) {
  const {layout,choice,completed,progress,today,next}=plan;
  const block=node("section",panel,"","studioBlock training");
  if(!layout.playable.length) {
    node("h3",block,"План занятия");
    node("p",block,"В пьесе нет нот для упражнения. Откройте пьесу с нотами.");
    return block;
  }
  const head=node("div",block,"","lessonHeader");
  const ring=node("span",head,"","lessonRing");
  ring.style.setProperty("--amount",(completed*120)+"deg");
  ring.setAttribute("aria-label","Выполнено шагов "+completed+" из 3");
  node("b",ring,completed+"/3");
  const info=node("div",head);
  node("h3",info,next?"План на сегодня":"Занятие завершено");
  const events=unionEvents([previous(app.doc.documentId)?.events,eventsFor(today)]);
  const active=dayTotals(events,zoneOf(overview())).at(-1);
  node("small",info,"Попытки "+active.count+" · "+clock(Math.round(active.seconds)));
  const toggle=action(head,"Настроить",()=>edit(settings.hidden),"lessonToggle");
  toggle.setAttribute("aria-expanded","false");
  const settings=node("div",block,"","lessonEditor");
  settings.hidden=true;
  function edit(open) {
    toggle.setAttribute("aria-expanded",String(open));
    toggle.textContent=open?"Свернуть":"Настроить";
    settings.hidden=!open;
    if(open && matchMedia("(pointer:fine)").matches) settings.querySelector("input")?.focus({preventScroll:true});
  }
  renderSettings(settings,app,plan);
  const goal=node("div",block,"","lessonTarget");
  node("span",goal,"Такт "+(choice.anchor+1));
  node("span",goal,"Цель "+choice.tempo+" %");
  node("span",goal,choice.leadIn?"Отсчёт 1 такт":"Без отсчёта");
  const list=node("div",block,"","lessonSteps");
  for(const {task,done,best,last} of progress) {
    const current=task===next;
    const button=action(list,"",()=>app.run(task),"trainingStep");
    if(current) button.setAttribute("aria-current","step");
    const status=done?"Выполнено":current?"Текущий шаг":"Шаг";
    const index=node("span",button,done?"✓":task.step+1,done?"index done":"index");
    index.setAttribute("aria-hidden","true");
    const labels=node("span",button);
    node("strong",labels,task.title);
    node("small",labels,taskName(task));
    const mark=node("span",button,"","stepMark");
    if(done || last) mark.title=done?"Лучшая точность на этом шаге":"Точность последней попытки";
    if(done || last) node("b",mark,(done?best:last.accuracy)+" %");
    node("span",mark,"▶","startStep");
    button.setAttribute("aria-label",status+" "+(task.step+1)+". "+task.title+". "+taskName(task)+
      (done?". Лучший результат "+best+" %":last?". Последний результат "+last.accuracy+" %":""));
  }
  if(next) {
    node("small",block,"По одному проходу на шаг с точностью от 80 %. На шагах 2 и 3 держите заданный темп.","lessonTip");
  } else {
    const after=layout.playable.find(i=>i>plan.tasks[2].last);
    if(after!=null) action(block,"Дальше от такта "+(after+1),()=>app.guide.select({...choice,anchor:after,hand:"both",weak:false}),"primaryButton");
    else node("p",block,"Все три шага пройдены. Выберите другой такт в настройках или повторите любой шаг.");
  }
  return block;
}

function renderSettings(settings,app,plan) {
  const {choice,layout,automatic}=plan;
  const fields=node("div",settings,"","lessonFields");
  const measure=node("label",fields,"Главный такт");
  const bar=/** @type {HTMLInputElement} */(node("input",measure));
  bar.type="number";bar.min="1";bar.max=String(layout.count);bar.inputMode="numeric";
  bar.value=String(choice.anchor+1);
  const warmup=node("label",fields,"Разминка");
  const side=/** @type {HTMLSelectElement} */(node("select",warmup));
  for(const key of ["both","left","right"]) {
    const option=/** @type {HTMLOptionElement} */(node("option",side,hands[key]));
    option.value=key;
  }
  side.value=choice.hand;
  const meter=node("div",settings,"","studioLine lessonSpeed");
  const text=node("strong",meter);
  const slider=/** @type {HTMLInputElement} */(node("input",meter));
  slider.type="range";slider.min="40";slider.max="120";slider.step="5";
  slider.value=String(choice.tempo);
  slider.setAttribute("aria-label","Целевой темп");
  const count=node("label",settings,"","lessonCount");
  const lead=/** @type {HTMLInputElement} */(node("input",count));
  lead.type="checkbox";lead.checked=choice.leadIn;
  node("span",count,"Такт отсчёта перед шагами 2 и 3");
  const warning=node("p",settings,"","lessonWarning");
  warning.setAttribute("role","status");
  const move=action(settings,"",()=>{
    const i=Number(bar.value)-1;
    const target=layout.playable.find(b=>b>i)??layout.playable.at(-1);
    bar.value=String(target+1);refresh();
  });
  const row=node("div",settings,"","lessonSave");
  action(row,"По рекомендациям",()=>app.guide.select(automatic));
  const save=action(row,"Применить",apply,"primaryButton");
  function apply() {
    refresh();
    if(save.disabled) return;
    app.guide.select({...choice,anchor:Number(bar.value)-1,tempo:Number(slider.value),
      hand:side.value,leadIn:lead.checked,weak:false});
  }
  function refresh() {
    const n=Number(bar.value);
    const valid=Number.isInteger(n) && n>=1 && n<=layout.count;
    const notes=layout.parts.get(n-1)??0;
    const rest=valid && !notes;
    warning.textContent=!valid?"Введите номер такта от 1 до "+layout.count+".":rest?"В этом такте пауза.":"";
    bar.setAttribute("aria-invalid",String(!valid || rest));
    warning.hidden=!warning.textContent;
    move.hidden=!rest;
    move.textContent=layout.playable.at(-1)<n?"К последнему такту с нотами":"К следующему такту с нотами";
    save.disabled=!valid || !notes;
    side.options[1].disabled=!(notes&1);
    side.options[2].disabled=!(notes&2);
    if(notes && side.selectedOptions[0]?.disabled) side.value="both";
    text.textContent="Темп "+slider.value+" %";
    slider.setAttribute("aria-valuetext",slider.value+" %");
  }
  bar.oninput=slider.oninput=refresh;
  bar.onkeydown=e=>{if(e.key==="Enter") {e.preventDefault();apply();}};
  refresh();
}
