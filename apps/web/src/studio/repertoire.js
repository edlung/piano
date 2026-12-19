import {localPieces} from "./itinerary.js";
import {combineStage,confirmed} from "./performance.js";
import {sessionCursor} from "./diary.js";
import {action,node,hands} from "./elements.js";
import {makeJournal,keep,previous,overview,fetchOverview} from "./journal.js";
import {comparison} from "./repetition.js";
import {learner,durations} from "./learner.js";
import {loadHistory} from "../practice-history.js";
import {layoutFor} from "./lesson-path.js";
import {scope} from "./import-cache.js";
import {loadProject} from "../project-store.js";

function current(app) {
  const rows=loadHistory(localStorage);
  const layout=layoutFor(app.doc);
  return makeJournal(app,rows,{score:layout.score});
}
function clock(seconds) {
  const total=Math.ceil(seconds);
  return Math.floor(total/60)+":"+String(total%60).padStart(2,"0");
}
export function storeRecital(app,result,tempo) {
  const take=result.insight?.recital;
  if(!take || app.state.attempt.shortened || !result.expected)return "";
  const journal=current(app);
  const mark={id:crypto.randomUUID(),at:Date.now(),tempo,accuracy:result.accuracy,rhythm:result.insight.rhythm,
    flow:result.insight.flow,complete:take.complete,qualified:take.qualified,label:take.label};
  const row=m=>({tempo:m.tempo,accuracy:m.accuracy,insight:{score:journal.score,first:0,last:app.doc.barCount()-1,
    mode:"practice",hand:"both",rhythm:m.rhythm}});
  const change=comparison([...(journal.recitals??[])].filter(m=>m.complete).reverse().map(row),row(mark));
  const stage=combineStage(journal.stage,{wins:[mark]});
  keep(app.doc.documentId,{...journal,stage,recitals:[mark,...(journal.recitals??[])].slice(0,12)});
  return take.complete?change||"Первый контроль в этом темпе.":"";
}

// Allocate complete minutes. A full take must fit, including time to start.
// Reserve one minute per other piece, then spend the remainder on review.
export function programme(rows,minutes,now=Date.now(),order=[]) {
  const tasks=rows.filter(r=>r.journal?.goal?.active && r.journal.seconds>0 &&
    r.journal.goal.tempo>=40 && r.journal.goal.tempo<=120).map(r=>{
    const j=r.journal;
    const point=j.review?.[0];
    const due=point && point.when<=now;
    const whole=Math.ceil(j.seconds*100/j.goal.tempo)+8;
    const finished=j.stage?.wins?.some(t=>t.qualified && t.tempo===j.goal.tempo) || j.recitals?.some(t=>t.qualified && t.tempo===j.goal.tempo);
    return {...r,point,due,whole,finished,rank:due?0:j.bridge?1:!finished?2:3};
  }).sort((a,b)=>priority(a)-priority(b) || a.rank-b.rank || (a.point?.when??Infinity)-(b.point?.when??Infinity) || a.title.localeCompare(b.title))
    .slice(0,Math.min(3,minutes));
  function priority(t){const i=order.indexOf(t.documentId);return i<0?Infinity:i;}
  let left=minutes;
  const plan=tasks.map((task,i)=>{
    const max=left-(tasks.length-i-1);
    const full=task.rank>=2 && task.whole<=max*60;
    const length=full?Math.ceil(task.whole/60):Math.min(max,Math.max(1,Math.floor(left/(tasks.length-i))));
    left-=length;
    return {...task,full,minutes:length};
  });
  if(left && plan.length) plan[0].minutes+=left;
  return plan;
}

export function renderRepertoire(panel,app) {
  const {doc,state}=app;
  const active=!!doc.arrangement && !!doc.song;
  const user=scope();
  let journal=active?current(app):null;
  const block=node("section",panel,"","studioBlock repertoire");
  node("h3",block,"Репертуар");
  const agenda=node("div",panel,"","studioBlock agenda");
  const items=node("div",agenda,"","scoreRows");
  const details=node("section",panel,"","studioBlock");
  let order=[],locals=[],pinned=null;
  let rows=overview(),minutes=app.day?.minutes()??learner().minutes;
  if(active) {
    node("strong",block,doc.song.title);
    node("small",block,"Цель · Сыграть целиком");
    const setup=node("div",block,"","studioLine");
    const field=node("label",setup,"В работе","carryHistory");
    const enabled=/** @type {HTMLInputElement} */(node("input",field));
    enabled.type="checkbox";enabled.checked=!!journal.goal?.active;
    const label=node("label",setup,"Цель, % ","carryHistory");
    const tempo=/** @type {HTMLInputElement} */(node("input",label));
    tempo.type="number";tempo.step="5";tempo.min="40";tempo.max="120";
    tempo.value=String(journal.goal?.tempo??Math.min(120,Math.max(40,Math.round(state.tempoPercent/5)*5)));
    function store() {
      if(!tempo.reportValidity() || !tempo.value) return;
      const goal={active:enabled.checked,tempo:Number(tempo.value),changed:Date.now()};
      keep(doc.documentId,{...journal,goal});
      journal=previous(doc.documentId);
      app.library.schedule();
      draw();history();
    }
    enabled.onchange=tempo.onchange=store;
    node("small",block,app.library.linked()?"Цель сохраняется с пьесой на Mac mini.":"Добавьте пьесу в «Мои пьесы», чтобы включить её в план на других устройствах.");
    const start=action(block,"Сыграть целиком без подсказок",()=>{
      store();
      if(tempo.value && tempo.reportValidity()) app.workshop.recital(Number(tempo.value),count.checked);
    },"primaryButton");
    start.disabled=!journal.bars;
    const check=node("label",block,"","carryHistory");
    const count=/** @type {HTMLInputElement} */(node("input",check));
    count.type="checkbox";count.checked=true;
    node("span",check,"Такт отсчёта");
    node("small",block,"Обе партии без пауз и подсказок. Цель — точность от 90 %, ритм от 75 %, без лишних нот. При недостатке данных для ритма можно зачесть ноты.");
  } else block.hidden=true;
  function history() {
    if(!journal) {details.hidden=true;return;}
    details.replaceChildren();
    const target=journal.goal?.tempo??journal.recitals?.[0]?.tempo;
    const win=journal.stage?.wins?.find(w=>w.tempo===target);
    const best=win || journal.recitals?.find(t=>t.tempo===target && t.complete && (t.qualified!==undefined || t.accuracy>0));
    node("h3",details,"Контрольные исполнения");
    node("p",details,"Обе руки · освоено тактов "+journal.covered+" из "+journal.bars+" · "+
      (best?"Есть полный проход в целевом темпе":"Полный проход в целевом темпе ещё впереди"));
    if(win) {
      node("strong",details,(confirmed(win,journal.zone)?"Подтверждено в другой день":"Цель достигнута")+
        " · Лучшее исполнение · Точность "+win.accuracy+" % · Ритм "+win.rhythm+" %");
      action(details,"Проверить первые такты без подсказок",()=>app.memory.choose({stage:4,hand:"both",tempo:win.tempo,autoHelp:false,first:0,last:Math.min(3,doc.barCount()-1)}));
    }
    for(const r of (journal.recitals??[]).slice(0,6)) {
      const mark=x=>Number.isFinite(x)?x+" %":"—";
      node("strong",details,new Date(r.at).toLocaleDateString("ru-RU")+" · "+(r.label??"Целиком · архив")+" · Темп "+mark(r.tempo));
      node("small",details,"Точность "+mark(r.accuracy)+" · Ритм "+mark(r.rhythm)+" · Плавность "+mark(r.flow));
    }
  }
  history();
  const title=node("h3",agenda,"Занятие на сегодня");
  const options=node("div",agenda,"","labButtons");
  agenda.prepend(title,options);
  for(const n of durations) action(options,n+" мин",()=>{app.day?.resize(n);minutes=n;draw();});
  function draw() {
    items.replaceChildren();
    for(const b of options.children) b.setAttribute("aria-pressed",String(b.textContent===minutes+" мин"));
    const link=app.library.linked();
    const all=rows.filter(r=>link?r.id!==link.id:!active || r.documentId!==doc.documentId);
    if(journal) all.unshift({id:null,title:doc.song.title,journal,documentId:doc.documentId});
    for(const local of locals)if(!all.some(t=>t.documentId===local.documentId))all.push(local);
    const plan=programme(all,minutes,Date.now(),order);
    const current=sessionCursor();
    if(current && !current.closed && current.route?.line?.length) {
      action(items,"Продолжить очередь",()=>app.day.quickStart(),"primaryButton");
      action(items,"Изменить порядок или завершить",()=>app.open("home"));
    } else if(plan.length) {
      action(items,"Начать очередь · "+plan.length+" из "+all.filter(r=>r.journal?.goal?.active).length,
        ()=>{if(user===scope())app.day.startLine(plan);},"primaryButton");
      node("small",items,"Сначала повторение и стыки, затем контроль, если хватает времени. Задание недели учитывается при открытии.");
    }
    if(!plan.length) node("p",items,"Отметьте пьесу «В работе» и задайте целевой темп. Можно выбрать несколько пьес через библиотеку.");
    for(const t of plan) {
      const reason=t.due?"Пора повторить такт "+(t.point.bar+1)+" · "+(hands[t.point.hand]??"Наизусть"):
        t.rank===1?"Стык тактов "+(t.journal.bridge.bar+1)+"–"+(t.journal.bridge.bar+2):
        t.full?"Контрольный проход · "+clock(t.whole-8):"Фрагмент · на всю пьесу нужно "+clock(t.whole-8);
      const go=action(items,"",async()=>{
        if(user!==scope()) return;
        if(t.local)await app.openRecent(t.local);
        if(t.id) {
          try {
            const project=await loadProject(t.id);
            if(!panel.isConnected || user!==scope() || !await app.library.resume(project,true)) return;
          } catch {app.notify("Пьеса недоступна. Проверьте сеть.");return;}
        }
        if(layoutFor(doc).score!==t.journal.score) {app.open("repertoire");return;}
        if(t.rank===1) app.open("passages");
        else if(t.full) app.workshop.recital(t.journal.goal.tempo,true);
        else if(t.point) app.guide.select({anchor:t.point.bar,hand:hands[t.point.hand]?t.point.hand:"both",
          leadIn:true,tempo:t.journal.goal.tempo,score:t.journal.score,weak:true});
        else app.open("plan");
      },"agendaItem");
      if(plan.length>1) {
        const controls=node("div",items,"","labButtons");
        const move=()=>{
          order=[...new Set([pinned,t.documentId,...plan.map(p=>p.documentId)].filter(Boolean))];
          draw();
        };
        const pin=action(controls,pinned===t.documentId?"Открепить":"Закрепить первой",()=>{
          pinned=pinned===t.documentId?null:t.documentId;move();
        });
        pin.setAttribute("aria-pressed",String(pinned===t.documentId));
        if(plan.indexOf(t)>(pinned?1:0))action(controls,"Поднять в очереди",move);
      }
      node("strong",go,t.minutes+" мин · "+t.title);
      node("small",go,reason+" · "+t.journal.goal.tempo+" %"+(t.full?" · Начать с отсчётом":""));
    }
  }
  draw();
  void localPieces(app).then(list=>{
    if(panel.isConnected && user===scope()){locals=list;draw();}
  });
  if(user!=="local") void fetchOverview().then(list=>{
    if(panel.isConnected && user===scope()){rows=list;draw();}
  }).catch(()=>node("small",agenda,"Без сети доступны последние сохранённые цели."));
}
