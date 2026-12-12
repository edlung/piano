import { dailyPlan, troubleSpots } from "./coach.js";
import { node, action, rangeName, hands } from "./elements.js";
import { dayKey, loadHistory } from "../practice-history.js";

const metric = v => Number.isFinite(v) ? Math.round(v) + " %" : "—";
const dates = new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});

export function renderPlan(panel, app) {
  const {doc,state} = app;
  if (!doc.song) return node("p",panel,"Сначала откройте пьесу в библиотеке.");
  const sessions = loadHistory(localStorage).filter(s=>s.documentId===doc.documentId && s.title===doc.song.title &&
    !s.partial && Array.isArray(s.insight?.bars) && Number.isFinite(Date.parse(s.at)));
  const today = sessions.filter(s=>dayKey(new Date(s.at))===dayKey(new Date()));
  const latest = sessions.at(-1);
  const spots = troubleSpots(sessions);
  const bars = Math.max(1,doc.barCount());
  const first = doc.allNotes().reduce((n,note)=>Math.min(n,doc.barIndexAtBeat(note.startBeat)),bars-1);
  const target = today[0]?.insight?.goalTempo ?? today[0]?.tempo ?? latest?.tempo ?? state.tempoPercent;
  const tempo = Number.isFinite(target) ? Math.max(40, Math.min(120, target)) : 100;
  const plan = dailyPlan(sessions,bars,tempo,first);
  const block = node("section",panel,"","studioBlock training");
  const row = node("div",block,"","studioLine");
  node("h3",row,"Сегодня");
  node("span",row, "Попытки · " + today.length + " · " + Math.round(today.reduce((n,r)=>n+(r.seconds||0),0)/60) + " мин","quiet");
  node("small",block,"Задание засчитывается при точности от 80 % в заданном темпе.");
  for (const [i,task] of plan.entries()) {
    const done = today.some(s=>s.insight.first===task.first && s.insight.last===task.last &&
      s.insight.hand===task.hand && s.insight.mode===task.mode && s.tempo>=task.tempo && s.accuracy>=80);
    const button = action(block,"",()=>app.run(task),"trainingStep");
    node("span",button,done ? "✓" : String(i+1),done ? "index done" : "index");
    const labels=node("span",button);
    node("strong",labels,task.title);
    node("small",labels,rangeName(task.first,task.last)+" · "+hands[task.hand]+" · "+task.tempo+" %");
    node("span",button,"▶","startStep");
  }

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
  const selected=spots.find(s=>s.weight>.04 && s.index>=first && s.index<bars)?.index ?? first;
  function choose(index,el) {
    const b=byBar.get(index);
    for (const item of grid.children) item.setAttribute("aria-pressed",String(item===el));
    const count=doc.onsetsIn(doc.beatAtBarIndex(index),doc.beatAtBarIndex(index+1),"both").length;
    detail.textContent="Такт "+(index+1)+" · "+(b ? "Пропуски "+b.missed+" · Мимо ритма "+b.late+" · Лишние "+b.extra : count ? "Ещё не сыгран" : "Пауза");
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
