import {action,hands,node,rangeName} from "./elements.js";
import {weekStats,compareControls} from "./week-coach.js";

const date=day=>new Date(day+"T12:00:00");
const stamp=day=>date(day).toLocaleDateString("ru-RU",{day:"numeric",month:"short",year:"numeric"});
const pct=value=>value+" %";
const change=value=>(value>0?"+":value<0?"−":"")+Math.abs(value)+" п. п.";
const passage=task=>rangeName(task.first,task.last)+" · "+hands[task.hand];

export function summary(box,plan) {
  const stats=weekStats(plan);
  const row=node("div",box,"","weekSummary");
  for(const [label,value] of [["Точность",stats.accuracy],["Ритм",stats.rhythm],["Темп контроля",stats.tempo]]) {
    const item=node("div",row);
    node("small",item,label);node("strong",item,pct(value));
  }
  node("small",box,"Средние оценки лучших проходов и минимальный темп контроля.");
}

function comparison(box,older,recent) {
  const result=compareControls(older,recent);
  const {same,steady,before,after}=result;
  const card=node("section",box,"","weekCompare");
  node("strong",card,"Контроль · день 7");
  if(same) node("small",card,passage(recent.tasks[6]));
  else {
    node("small",card,"Раньше · "+passage(older.tasks[6]));
    node("small",card,"Теперь · "+passage(recent.tasks[6]));
  }
  const table=node("table",card);
  table.setAttribute("aria-label","Контрольные исполнения двух программ");
  const head=node("tr",node("thead",table));
  for(const label of ["Показатель","Раньше","Теперь",...(same?["Разница"]:[])]) {
    node("th",head,label).setAttribute("scope","col");
  }
  const body=node("tbody",table);
  for(const [key,label] of [["accuracy","Точность"],["rhythm","Ритм"],["minimum","Темп"]]) {
    const diff=key==="minimum"?result.tempo:result[key];
    const row=node("tr",body);
    node("th",row,label).setAttribute("scope","row");
    node("td",row,pct(before[key]));node("td",row,pct(after[key]));
    if(same) node("td",row,diff===null?"—":diff===0?"0":change(diff),diff>0?"up":diff<0?"down":"");
  }
  node("small",card,!same?"Задания различаются. Изменение оценок не рассчитывается.":
    !steady?"Темп изменился. Разницу в точности и ритме показываем при одинаковом темпе.":
    "Тот же фрагмент и темп. Разница показана в процентных пунктах.");
}

function details(panel,plan,older) {
  panel.replaceChildren();
  summary(panel,plan);
  if(older) comparison(panel,older,plan);
  else node("small",panel,"Это первая сохранённая неделя. После следующей сможете сравнить контрольные исполнения.");
  node("strong",panel,"Лучшие проходы по дням");
  const list=node("ol",panel,"","weekPasses");
  for(const [i,t] of plan.tasks.entries()) {
    const best=plan.marks[i].best;
    const row=node("li",list);
    const values=node("div",row);
    node("b",values,t.title);node("small",values,passage(t));
    node("small",values,t.mode==="wait"?"Ожидание":"Ритм "+pct(best.rhythm)+" · Темп "+pct(best.minimum));
    const mark=node("strong",row,pct(best.accuracy));
    mark.setAttribute("aria-label","Точность "+pct(best.accuracy));
  }
}

export function historyView(box,entries,back) {
  box.replaceChildren();
  const close=action(box,"Вернуться к программе",back,"weekBack");
  node("h3",box,"История недель");
  node("small",box,"Выберите неделю по дате начала. Столбцы показывают среднюю точность.");
  const group=node("div",box,"","weekGraph");
  group.setAttribute("role","group");group.setAttribute("aria-label","Завершённые недели");
  const selected=node("small",box,"","academyKicker");
  selected.setAttribute("role","status");
  const info=node("div",box,"","weekSnapshot");
  function choose(index) {
    for(const [i,button] of Array.from(group.children).entries()) button.setAttribute("aria-pressed",String(i===index));
    selected.textContent="Начало · "+stamp(entries[index].day)+" · "+(entries.length-index)+" из "+entries.length;
    details(info,entries[index],entries[index+1]);
  }
  for(const [i,plan] of entries.entries()) {
    const avg=weekStats(plan).accuracy;
    const button=action(group,"",()=>choose(i));
    button.setAttribute("aria-label","Программа "+(entries.length-i)+" из "+entries.length+" · "+stamp(plan.day)+" · Точность "+pct(avg));
    node("b",button,pct(avg));
    const bar=node("span",button,"","weekBar");
    bar.style.setProperty("--value",avg+"%");
    const sameDay=entries.filter(e=>e.day===plan.day);
    const label=date(plan.day).toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"});
    node("small",button,sameDay.length>1?label+" · "+(sameDay.length-sameDay.indexOf(plan)):label);
  }
  choose(0);
  action(box,"К программе",back);
  close.focus({preventScroll:true});
  box.scrollIntoView({block:"start"});
}
