import {resumeWeek} from "./week-view.js";
import {launchers} from "./launchers.js";
import {recurringBoundary} from "./passages.js";
import { renderResume } from "./resume-line.js";
import { troubleSpots } from "./coach.js";
import { renderLesson } from "./lesson-card.js";
import { node, action, rangeName, hands } from "./elements.js";

const metric = v => Number.isFinite(v) ? Math.round(v) + " %" : "—";
const dates = new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});

export function renderPriority(panel,app,course) {
  const {next,choice,due,chosenBy,layout}=course;
  const modes=app.checkpoints.order();
  const fixed=chosenBy==="manual" || chosenBy==="locked";
  const continuing=!fixed && !modes.length && resumeWeek(panel,app);
  if(!continuing && next && layout.playable.length && (fixed || !modes.length)) {
    const reason={manual:"Ваша цель",locked:"Продолжите занятие",weak:"Недавние ошибки",
      start:"Начните здесь",due:"Пора повторить · "+due?.accuracy+" %"};
    const go=action(panel,"",()=>app.run(next),"priorityPlay");
    const caption=node("span",go);
    node("small",caption,reason[chosenBy]);
    node("strong",caption,"Такт "+(choice.anchor+1)+" · "+hands[next.hand]+" · Темп "+next.tempo+" %");
    node("span",go,"▶","jumpIcon").setAttribute("aria-hidden","true");
    go.setAttribute("aria-label",reason[chosenBy]+" · такт "+(choice.anchor+1)+" · "+hands[next.hand]+" · темп "+next.tempo+" % · "+next.title);
  }
  for(const [index,kind] of modes.entries()){
    const button=renderResume(panel,app,kind);
    if(!index && !(fixed && next)) button?.classList.add("priorityResume");
  }
  if(fixed || modes.length) resumeWeek(panel,app);
}

export function renderPlan(panel, app) {
  const {doc,state} = app;
  if (!doc.song) return node("p",panel,"Сначала откройте пьесу в библиотеке.");
  const course=app.guide.current();
  const {sessions,layout:{first,count:bars},choice:{tempo}}=course;
  const latest=sessions.at(-1);
  const spots=troubleSpots(sessions);
  renderPriority(panel,app,course);
  launchers(panel,app);
  const block=renderLesson(panel,app,course);
  const paths=node("div",block,"","studyPaths");
  action(paths,"Карта освоения",()=>app.open("mastery"));
  action(paths,"Наизусть",()=>app.open("memory"));
  action(paths,"Репертуар",()=>app.open("repertoire"));
  action(paths,"Стыки тактов",()=>app.open("passages"));
  const bridge=recurringBoundary(sessions);
  if(bridge) action(block,"Повторяется задержка · Такты "+(bridge.bar+1)+" → "+(bridge.bar+2)+" · Разобрать переход",()=>app.open("passages"),"masteryDue");
  action(block,"Мои упражнения и отчёт за неделю",()=>app.open("mentor"));
  const lastReview=state.lastResult?.review;
  if(lastReview && lastReview.document===doc.documentId && lastReview.version===doc.version)
    action(block,"Разобрать последнюю попытку",()=>app.openReview(lastReview));
  const stats=node("section",panel,"","studioBlock");
  node("h3",stats,"Динамика игры");
  if (!sessions.length) {
    node("p",stats,"Завершите первую попытку, чтобы увидеть точность и ошибки. Для оценки ритма выберите «Сыграть с оценкой».");
  } else {
    const line=node("div",stats,"","statLine");
    const values = ["Точность","Ритм","Плавность"].map(label=>{
      const cell=node("div",line);
      node("small",cell,label);
      return node("strong",cell);
    });
    const caption=node("p",stats);
    const graph=node("div",stats,"","sessionGraph");
    const select=(s,button)=>{
      for (const cell of graph.children) cell.setAttribute("aria-pressed",String(cell===button));
      values[0].textContent=metric(s.accuracy);
      values[1].textContent=metric(s.insight.rhythm);
      values[2].textContent=metric(s.insight.flow);
      caption.textContent=dates.format(new Date(s.at))+" · "+s.fragment+" · "+s.tempo+" %";
    };
    for (const s of sessions.slice(-14)) {
      const b=action(graph,"",()=>select(s,b));
      b.setAttribute("aria-label",dates.format(new Date(s.at))+" · точность "+metric(s.accuracy));
      node("span",b).style.height=Math.max(4,Math.min(100,s.accuracy))+"%";
      if (s===latest) select(s,b);
    }
    node("small",stats,"Ритм учитывает отклонения от доли. Плавность показывает, насколько ровно звучат последовательные нажатия. В разборе эти оценки отключены.");
  }

  const map=node("section",panel,"","studioBlock");
  node("h3",map,"Карта ошибок");
  node("p",map,"Выберите такт для повтора. Цвет учитывает последние 12 попыток.");
  const key=node("div",map,"","legend");
  for (const [label,kind] of [["Пока нет данных","empty"],["Ровно","ok"],["Повторить","warm"],["Разобрать","hot"]]) {
    node("small",key,label,kind);
  }
  const byBar=new Map(spots.map(s=>[s.index,s]));
  const grid=node("div",map,"","errorMap");
  const detail=node("p",map);
  const drill=action(map,"",()=>{},"primaryButton");
  const add=action(map,"",()=>{});
  const selected=spots.find(s=>s.weight>.04 && s.index>=first && s.index<bars)?.index ?? course.choice.anchor;
  function choose(index,el) {
    const b=byBar.get(index);
    for (const item of grid.children) item.setAttribute("aria-pressed",String(item===el));
    const count=doc.onsetsIn(doc.beatAtBarIndex(index),doc.beatAtBarIndex(index+1),"both").length;
    detail.textContent="Такт "+(index+1)+" · "+(b ? "Пропуски "+b.missed+" · Мимо ритма "+b.late+" · Лишние "+b.extra : count ? "Ещё не сыгран" : "Пауза");
    add.disabled=!count;
    add.textContent="Взять такт "+(index+1)+" в план";
    add.onclick=()=>app.guide.select({...course.choice,anchor:index,hand:"both",weak:Boolean(b?.weight>.04)});
    drill.disabled=!count;
    drill.textContent="Повторять такт "+(index+1);
    drill.onclick=()=>app.run({first:index,last:index,hand:"both",mode:"wait",tempo:Math.max(40,tempo-10),repeat:true});
  }
  // Limit the mounted controls even for a MIDI with several thousand measures.
  const pager=node("div",map,"","studioLine");
  const back=action(pager,"Назад",()=>draw(page-1));
  const caption=node("small",pager);
  const next=action(pager,"Дальше",()=>draw(page+1));
  let page=0;
  function draw(p) {
    page=p;
    grid.replaceChildren();
    pager.hidden=bars<=64;
    back.disabled=!p;
    next.disabled=(p+1)*64>=bars;
    caption.textContent=rangeName(p*64,Math.min(bars,(p+1)*64)-1);
    let candidate;
    for(let i=p*64;i<Math.min(bars,(p+1)*64);i++){
      const b=byBar.get(i);
      const kind=!b?"empty":b.weight>.45?"hot":b.weight>.04?"warm":"ok";
      const button=action(grid,String(i+1),()=>choose(i,button),kind);
      button.setAttribute("aria-label","Такт "+(i+1)+(b?.weight>.04?" · повторить":""));
      if(i===selected || !candidate) candidate={i,button};
    }
    if(candidate) choose(candidate.i,candidate.button);
  }
  draw(Math.floor(selected/64));
}
