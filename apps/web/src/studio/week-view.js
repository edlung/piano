import {nextWeek} from "./week-coach.js";
import {summary,historyView} from "./week-series.js";
import {dayKey} from "../practice-history.js";
import {action,node,hands,rangeName} from "./elements.js";
import {scope} from "./import-cache.js";
import {goalFor,reasonFor,newWeek,weekProgress,weekTask} from "./week-record.js";

const dateAt=(day,i)=>{
  const date=new Date(day+"T12:00:00");
  date.setDate(date.getDate()+i);
  return date;
};
const shortDate=d=>d.toLocaleDateString("ru-RU",{day:"numeric",month:"short"});
const pct=x=>x+" %";
const taskLine=t=>rangeName(t.first,t.last)+" · "+hands[t.hand]+" · "+
  (t.mode==="wait"?"Ожидание":"С оценкой")+" · "+pct(t.tempo);

function launch(app,plan,index,prior,leadIn,owner) {
  if(scope()!==owner || !app.checkpoints.focusWeek(plan,index,prior?.id??null,leadIn)) {
    app.notify("Программа изменилась. Проверьте задания перед стартом.");
    return app.open("teacher");
  }
  app.run(weekTask(plan,index,leadIn));
}

function meter(parent,count) {
  const ring=node("span",parent,"","weekCount");
  ring.style.setProperty("--angle",String(360*count/7)+"deg");
  node("b",ring,count+"/7");
  ring.setAttribute("aria-hidden","true");
}

export function resumeWeek(panel,app) {
  const plan=app.checkpoints.week();
  if(!plan) return;
  const {completed,next}=weekProgress(plan);
  const owner=scope();
  const done=next<0;
  const wrap=node("div",panel,"","weekJump");
  const go=action(wrap,"",()=>done?app.open("teacher"):
    launch(app,plan,next,plan,plan.focus?.leadIn??true,owner),"weekGo");
  meter(go,completed);
  const caption=node("span",go);
  node("small",caption,done?"Зачтены все 7 заданий":"Продолжить неделю · День "+(next+1));
  node("strong",caption,done?"Итоги недели":plan.tasks[next].title);
  if(!done) {
    const task=plan.tasks[next];
    go.setAttribute("aria-label","Продолжить неделю · Зачтено "+completed+" из 7 · День "+(next+1)+" · "+task.title+" · "+taskLine(task));
    go.title=taskLine(task);
    action(wrap,"Все дни",()=>app.open("teacher"),"weekBrowse");
  }
  return !done;
}

function goalLine(index,task) {
  const goal=goalFor(index,task);
  return "Точность от "+pct(goal.accuracy)+", без лишних нажатий"+
    (goal.tempo==null?". Ритм свободный.":". Ритм от "+pct(goal.rhythm)+", темп не ниже "+pct(goal.tempo)+" весь проход.");
}

export function renderWeek(panel,app,course,days,phrase) {
  const saved=app.checkpoints.week();
  const owner=scope();
  const box=node("section",panel,"","studioBlock academyWeek");
  if(saved) panel.prepend(box);
  let leadIn=saved?.focus?.leadIn??true;
  const coach=nextWeek(saved,course.layout);
  function showTop(button) {
    button?.focus({preventScroll:true});
    box.scrollIntoView({block:"start"});
  }
  function preview(preferred) {
    const tasks=preferred?(coach.tasks??phrase(coach.bar)):days;
    draw(make(tasks),true,preferred);
    showTop(box.querySelector(".weekOptions [aria-pressed=true],.dayRail [aria-pressed=true]"));
  }
  function draw(plan,replacing=false,preferred=false,selected=null) {
    box.replaceChildren();
    if(!plan) return node("p",box,"Обновите план после выбора такта с нотами.");
    const {completed,next}=weekProgress(plan);
    const done=next<0;
    const head=node("div",box,"","weekHead");
    const title=node("div",head);
    node("small",title,shortDate(dateAt(plan.day,0))+" — "+shortDate(dateAt(plan.day,6))+" · "+completed+" из 7","academyKicker");
    node("h3",title,done?"Неделя пройдена":replacing?"Новая программа":"Программа на неделю");
    meter(head,completed);
    if(done) {
      summary(box,plan);
      const tip=node("div",box,"","weekTip");
      node("small",tip,"Совет на следующую неделю","academyKicker");
      node("strong",tip,coach.title);
      node("p",tip,coach.detail);
      action(tip,"Составить следующую неделю",()=>preview(true),"primaryButton weekChange");
    } else if(replacing) {
      if(coach) {
        const options=node("div",box,"","weekOptions");
        options.setAttribute("role","group");
        options.setAttribute("aria-label","Основа новой программы");
        for(const [label,option] of [["По совету",true],["По плану",false]]) {
          const b=action(options,label,()=>preview(option));
          b.setAttribute("aria-pressed",String(preferred===option));
        }
        node("small",box,preferred?coach.title+" · "+coach.detail:
          "Задания по текущему плану занятия с учётом последних попыток.","weekRationale");
      }
      node("small",box,coach?"Итоги сохранятся в истории после запуска новой программы.":
        "Новая программа заменит незавершённую при запуске. История, дневник и карта освоения сохранятся.");
    } else node("small",box,saved?"Выбирайте любой день. Пропущенные задания сохраняются.":
      "С первого запуска задания закрепятся за пьесой. Начните сегодня или выберите другой день.");
    const entries=done?[plan,...(plan.history??[])]:plan.history??[];
    if(!replacing && entries.length) {
      const label=done && entries.length>1?"Сравнить в истории недель":"История недель";
      action(box,label+" · "+entries.length,()=>historyView(box,entries,()=>{
        draw(plan,false,false,index);
        showTop(box.querySelector(".weekHistory"));
      }),"weekHistory");
    }
    const rail=node("div",box,"","dayRail");
    rail.setAttribute("role","group");rail.setAttribute("aria-label","Семь заданий преподавателя");
    const info=node("div",box,"","dayDetail");
    info.setAttribute("aria-live","polite");
    const label=node("label",box,"","lessonCount");
    const check=/** @type {HTMLInputElement} */(node("input",label));
    check.type="checkbox";check.checked=leadIn;
    check.onchange=()=>{leadIn=check.checked;};
    node("span",label,"Такт отсчёта перед игрой с оценкой");
    const button=action(box,"",()=>launch(app,plan,index,saved,leadIn,owner),"primaryButton weekStart");
    let index=0;
    function choose(i) {
      index=i;
      const t=plan.tasks[i],{last,best}=plan.marks[i];
      for(const [j,b] of Array.from(rail.children).entries()) b.setAttribute("aria-pressed",String(j===i));
      info.replaceChildren();
      node("strong",info,"День "+(i+1)+" · "+t.title);
      node("p",info,taskLine(t));
      node("small",info,goalLine(i,t));
      if(best) node("strong",info,"Зачтено · "+pct(best.accuracy)+(best.rhythm!=null?" · Ритм "+pct(best.rhythm):""),"weekEarned");
      if(last && (!best || last.at!==best.at)) {
        const why=reasonFor(i,t,last);
        node("small",info,"Последняя попытка · "+pct(last.accuracy)+(last.rhythm!=null?" · Ритм "+pct(last.rhythm):"")+
          (why?" · "+why:""),why?"weekRetry":"");
      }
      label.hidden=t.mode==="wait";
      button.textContent=replacing?"Начать новую неделю":best?"Сыграть ещё раз":last?"Повторить задание":"Сыграть задание";
    }
    for(const [i,t] of plan.tasks.entries()) {
      const date=dateAt(plan.day,i);
      const {last,best}=plan.marks[i];
      const b=action(rail,"",()=>choose(i));
      const state=best?"Зачтено":last?"Повторить":i===next?"Следующее задание":"Впереди";
      b.dataset.state=best?"done":last?"retry":i===next?"next":"future";
      b.setAttribute("aria-label","День "+(i+1)+" · "+shortDate(date)+" · "+t.title+" · "+state);
      b.title=state+" · "+t.title;
      node("small",b,date.toLocaleDateString("ru-RU",{weekday:"short"}));
      node("b",b,date.getDate());
      node("span",b,best?"✓":last?"↻":i===next?"●":"·").setAttribute("aria-hidden","true");
      if(dayKey(date)===dayKey(new Date())) b.setAttribute("aria-current","date");
    }
    choose(selected??(done?6:next));
    if(saved && !replacing && !done) action(box,"Пересмотреть программу",()=>preview(false),"weekChange");
    if(replacing) action(box,"Оставить текущую программу",()=>{
      draw(saved);showTop(box.querySelector(".weekChange"));
    });
    node("small",box,app.library.linked()?"Прогресс передаётся вместе с пьесой через библиотеку.":
      "Прогресс хранится здесь. Добавьте пьесу в «Мои пьесы», чтобы продолжать на другом устройстве.");
    action(box,"К плану занятия",()=>app.open("plan"));
  }
  const make=(tasks=days)=>newWeek(course.layout,tasks,dayKey(new Date()),Math.max(Date.now(),(saved?.created??0)+1));
  draw(saved??make());
  return box;
}
