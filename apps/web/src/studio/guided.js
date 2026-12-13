import { dayKey,loadHistory } from "../practice-history.js";
import { buildLesson,layoutFor,lessonStamp,progressFor,qualifying,tasksFor,validChoice } from "./lesson-path.js";
import {weekProgress,weekTask,reasonFor} from "./week-record.js";
import {scope} from "./import-cache.js";
import { action,node } from "./elements.js";

const SETTINGS="piano-trainer:lesson-goals:v1";
const settingsKey=()=>scope()==="local"?SETTINGS:SETTINGS+":"+scope();
function preferences() {
  try {
    const rows=JSON.parse(localStorage.getItem(settingsKey())||"[]");
    return Array.isArray(rows)?rows.filter(r=>r && r.day===dayKey(new Date())):[];
  } catch {return [];}
}

export function guidedLesson(app) {
  const {doc,state,elements}=app;
  const card=elements.resultCard;
  const control=action(card,"",advance,"lessonContinue");
  card.querySelector(".resultStudy").before(control);
  const line=node("small",control);
  const label=node("strong",control);
  const chevron=node("span",control,"›");
  chevron.setAttribute("aria-hidden","true");
  let active=null,follow=null,local=null;
  clear();

  function clear() {
    control.hidden=true;
    active=null;follow=null;
  }
  function current() {
    const preference=preferences().find(r=>r.document===doc.documentId);
    const saved=local?.profile===scope() && local?.document===doc.documentId && (!preference || local.changed>preference.changed) ? local : preference;
    const rows=loadHistory(localStorage);
    return buildLesson(doc,rows,state.tempoPercent,saved,new Date(),app.checkpoints.reviews(rows));
  }
  function select(choice) {
    if(!validChoice(choice,layoutFor(doc))) return;
    local={...choice,profile:scope(),document:doc.documentId,custom:true,changed:Date.now(),day:dayKey(new Date())};
    try {
      const others=preferences().filter(row=>row.document!==doc.documentId);
      localStorage.setItem(settingsKey(),JSON.stringify([local,...others].slice(0,32)));
    } catch {
      app.notify("Настройки занятия сохранятся до закрытия вкладки.");
    }
    app.open("plan");
  }
  function start(task) {
    clear();
    if(!task.choice && !task.week) return;
    active={task,song:doc.song,version:doc.version,day:dayKey(new Date()),profile:scope()};
  }
  function valid() {
    if(!active || active.song!==doc.song || active.version!==doc.version || active.profile!==scope()) return false;
    return active.task.week ? app.checkpoints.week()?.id===active.task.week.id : active.day===dayKey(new Date());
  }
  function leadIn() {
    return valid() ? active.task.mode==="practice" && (active.task.week?active.task.leadIn:active.task.choice.leadIn) : undefined;
  }
  function grade(first,last,mode,hand) {
    const score=layoutFor(doc).score;
    if(!valid() || state.attempt.shortened) return {score};
    const task=active.task;
    if(task.first!==first || task.last!==last || task.hand!==hand || task.mode!==mode) return {score};
    if(task.week) return {score,week:{...task.week,minimum:state.attempt.minimumTempo}};
    const lesson=lessonStamp(task,state.attempt.minimumTempo);
    return {score,lesson,goalTempo:task.goalTempo};
  }
  function result(summary) {
    control.hidden=true;
    if(!valid()) return;
    if(active.task.week) {
      const {id,index}=active.task.week;
      const stamp=summary.insight?.week;
      const plan=app.checkpoints.week();
      if(stamp?.id!==id || stamp.index!==index || !plan?.marks[index].last) return;
      const {completed,next}=weekProgress(plan);
      const mark=plan.marks[index];
      const why=reasonFor(index,active.task,mark.last);
      const retry=!!why && !mark.best;
      follow=retry?active.task:weekTask(plan,next,active.task.weekLeadIn??true);
      line.textContent=retry?why:"Программа недели · Зачтено "+completed+" из 7";
      label.textContent=retry?"Повторить задание "+(index+1)+" · "+active.task.tempo+" %":
        follow?"День "+(next+1)+" · "+follow.title:"Неделя пройдена · Итоги";
      control.classList.toggle("reached",!retry);
      control.hidden=false;
      elements.resultRetryButton.classList.remove("primaryButton");
      return;
    }
    if(!summary.insight?.lesson) return;
    const {task}=active;
    const {today,layout}=current();
    const {next,completed}=progressFor(tasksFor(task.choice,layout),today);
    const passed=qualifying(summary,task);
    const number=task.step+1;
    if(passed) {
      line.textContent="Шаг "+number+" пройден · Готово "+completed+" из 3";
      label.textContent=next?"Шаг "+(next.step+1)+" · "+next.title:"Занятие завершено · Итоги";
      follow=next;
    } else {
      const tooSlow=task.mode==="practice" && summary.insight.lesson.minimum<task.tempo;
      line.textContent=tooSlow?"Держите темп от "+task.tempo+" % весь проход":"Цель · точность от 80 %";
      label.textContent="Повторить шаг "+number+" · "+task.tempo+" %";
      follow=task;
    }
    control.classList.toggle("reached",passed);
    control.hidden=false;
    elements.resultRetryButton.classList.remove("primaryButton");
  }
  function advance() {
    if(!valid()) return app.open("plan");
    if(active.task.week) {
      const plan=app.checkpoints.week();
      if(!follow || plan.marks[follow.week.index].best) return app.open("teacher");
      if(!app.checkpoints.focusWeek(plan,follow.week.index,plan.id,follow.weekLeadIn)) return app.open("teacher");
    }
    if(!follow) return app.open("plan");
    app.run(follow);
  }
  return {clear,current,select,start,leadIn,grade,result,lastChoice:()=>Math.max(
    local?.profile===scope() && local.document===doc.documentId?local.changed:0,
    preferences().find(r=>r.document===doc.documentId)?.changed??0)};
}
