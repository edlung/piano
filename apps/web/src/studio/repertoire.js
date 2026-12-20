import {concertPanel} from "./concert.js";
import {addEntryButton} from "./entry-training.js";
import {proofText} from "./entry-focus.js";
import {recentGoal} from "./performance-goal.js";
import {eventId} from "./diary.js";
import {queueState,watchQueue,saveDraft,chooseDraft,syncQueue} from "./queue-draft.js";
import {localPieces,slotTitle,makeLine} from "./itinerary.js";
import {combineStage,confirmed,familiar} from "./performance.js";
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
  const mark={id:take.id??crypto.randomUUID(),at:Date.now(),tempo,accuracy:result.accuracy,rhythm:result.insight.rhythm,
    flow:result.insight.flow,hits:take.hits,expected:take.expected,complete:take.complete,qualified:take.qualified,label:take.label};
  const row=m=>({tempo:m.tempo,accuracy:m.accuracy,insight:{score:journal.score,first:0,last:app.doc.barCount()-1,
    mode:"practice",hand:"both",rhythm:m.rhythm}});
  const change=comparison([...(journal.recitals??[])].filter(m=>m.complete).reverse().map(row),row(mark));
  const stage=combineStage(journal.stage,{wins:[mark]});
  keep(app.doc.documentId,{...journal,stage,recitals:[mark,...(journal.recitals??[])].slice(0,12)});
  return take.complete?change||"Первый контроль в этом темпе.":"";
}

// Each slot is a ceiling on practice time, never the length of a performance.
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
  return tasks.map((task,i)=>{
    const allowance=Math.floor(minutes/tasks.length)+Number(i<minutes%tasks.length);
    const j=task.journal;
    const full=familiar(j,j.goal.tempo) && task.rank>=2 && task.whole<=allowance*60;
    return {...task,full,minutes:allowance};
  });
}

export function renderRepertoire(panel,app) {
  const {doc,state}=app;
  const active=!!doc.arrangement && !!doc.song;
  const user=scope();
  let journal=active?current(app):null;
  const block=node("section",panel,"","studioBlock repertoire");
  node("h3",block,"Репертуар");
  concertPanel(block,app,!!app.openProgram);app.openProgram=false;
  const agenda=node("div",panel,"","studioBlock agenda");
  const items=node("div",agenda,"","scoreRows");
  const details=node("section",panel,"","studioBlock");
  let locals=[],latest=[],replaceIndex=null;
  let rows=overview(),minutes=app.day?.minutes()??learner().minutes;
  if(active) {
    node("strong",block,doc.song.title);
    const book=doc.provenance?.piano17;
    if(book?.practice20?.edition){
      node("small",block,proofText(recentGoal(book.practice20)));
      addEntryButton(app,block,book);
    }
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
      const draft=queueState().draft;
      const ref=eventId(doc.documentId);
      if(draft?.line.some(t=>t.ref===ref && t.score===journal.score)) {
        const line=draft.line.filter(t=>goal.active || t.ref!==ref).map(t=>t.ref===ref?{...t,tempo:goal.tempo}:t);
        saveDraft(line.length?{...draft,line,pinned:draft.pinned && line[0].ref===draft.line[0].ref}:null);
      }
      app.library.schedule();
      draw();history();
    }
    enabled.onchange=tempo.onchange=store;
    node("small",block,app.library.linked()?"Цель сохраняется с пьесой на Mac mini.":"Добавьте пьесу в «Мои пьесы», чтобы включить её в план на других устройствах.");
    const start=action(block,"Сыграть целиком без подсказок",()=>{
      store();
      if(tempo.value && tempo.reportValidity()) app.workshop.recital(Number(tempo.value),count.checked);
    });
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
  const options=node("div",agenda,"","labButtons agendaTime");
  agenda.prepend(title,options);
  function persist(selection,pinned=false) {
    if(user!==scope() || selection.length>3)return;
    const balanced=selection.map((t,i)=>({...t,minutes:Math.floor(minutes/selection.length)+Number(i<minutes%selection.length)}));
    replaceIndex=null;
    saveDraft(balanced.length?{line:makeLine(app,balanced),pinned,minutes}:null);
  }
  for(const n of durations)action(options,n+" мин",()=>{
    minutes=n;
    if(!sessionCursor() || sessionCursor().closed)app.day?.resize(n);
    if(latest.length)persist(latest,queueState().draft?.pinned);
    else draw();
  });
  const labelFor=v=>v?v.minutes+" мин · "+v.line.map(s=>slotTitle(app,s)).join(" → "):"Без очереди";
  function draw() {
    if(user!==scope())return;
    const {draft,conflict,dirty}=queueState();
    if(draft)minutes=draft.minutes;
    const pinned=!!draft?.pinned;
    const focused=items.contains(document.activeElement)?document.activeElement.textContent:"";
    items.replaceChildren();
    for(const b of options.children) b.setAttribute("aria-pressed",String(b.textContent===minutes+" мин"));
    const link=app.library.linked();
    const all=rows.filter(r=>link?r.id!==link.id:!active || r.documentId!==doc.documentId);
    if(journal) all.unshift({id:null,title:doc.song.title,journal,documentId:doc.documentId});
    for(const local of locals)if(!all.some(t=>t.documentId===local.documentId))all.push(local);
    const available=all.filter(row=>row.journal?.goal?.active);
    const byRef=new Map(available.map(row=>[eventId(row.documentId),row]));
    const now=Date.now();
    const plan=draft?draft.line.map((slot,i)=>{
      const found=byRef.get(slot.ref);
      const budget=Math.floor(minutes/draft.line.length)+Number(i<minutes%draft.line.length);
      const match=found?.journal?.score===slot.score && programme([found],budget,now)[0];
      return match || {slot,title:slotTitle(app,slot),unavailable:true,minutes:budget};
    }):programme(available,minutes,now);
    latest=plan;
    const chosen=new Set(plan.map(t=>t.unavailable?t.slot.ref:eventId(t.documentId)));
    const rest=available.filter(t=>!chosen.has(eventId(t.documentId)));
    if(conflict) {
      node("strong",items,"Очередь изменена на другом устройстве");
      action(items,"Оставить здесь · "+labelFor(draft),()=>chooseDraft(true));
      action(items,"Принять другую · "+labelFor(conflict.draft),()=>chooseDraft(false));
    } else if(draft) {
      node("small",items,user==="local"?"Выбор сохранён на этом устройстве":dirty?"Выбор ожидает синхронизации":"Выбор сохранён в профиле");
    }
    const current=sessionCursor();
    if(current && !current.closed) {
      action(items,current.route?.line?.length?"Продолжить очередь":"Продолжить занятие",()=>app.day.quickStart(),"primaryButton");
      action(items,"Изменить порядок или завершить",()=>app.open("home"));
      node("small",items,"Ниже можно подготовить следующее занятие. Текущая игра сохранится.");
    } else if(plan.length && !conflict) {
      if(current?.route?.promise)action(items,"Продолжить с сохранённого места",()=>app.day.quickStart(),"primaryButton");
      action(items,"Начать очередь · "+plan.length+" из "+(rest.length+plan.length),
        ()=>{if(user===scope())app.day.startLine(plan,minutes);},current?.route?.promise?"":"primaryButton");
      node("small",items,"Доступно "+minutes+" мин игры. Остаток перейдёт к следующей пьесе.");
    }
    if(!plan.length) node("p",items,"Отметьте пьесу «В работе» и задайте целевой темп. Можно выбрать несколько пьес через библиотеку.");
    for(const [i,t] of plan.entries()) {
      const controls=node("div",items,"","labButtons queueEdit");
      controls.setAttribute("role","group");
      controls.setAttribute("aria-label","Очередь · "+t.title);
      const pin=action(controls,pinned && !i?"Открепить":"Закрепить первой",()=>{
        persist([t,...plan.filter(other=>other!==t)],i!==0 || !pinned);
      });
      pin.setAttribute("aria-pressed",String(pinned && !i));
      if(i>Number(pinned))action(controls,"Выше",()=>{
        const list=plan.slice();
        [list[i-1],list[i]]=[list[i],list[i-1]];
        persist(list,pinned);
      });
      if(rest.length)action(controls,"Заменить",()=>{replaceIndex=i;draw();});
      if(plan.length>1)action(controls,"Убрать",()=>persist(plan.filter(p=>p!==t),pinned && i!==0));
      if(t.unavailable) {
        const missing=node("strong",items,t.title+" · Нет этой редакции. Откройте файл или поставьте другой первым.");
        controls.before(missing);
        continue;
      }
      const reason=t.due?"Пора повторить такт "+(t.point.bar+1)+" · "+(hands[t.point.hand]??"Наизусть"):
        t.rank===1?"Стык тактов "+(t.journal.bridge.bar+1)+"–"+(t.journal.bridge.bar+2):
        t.full?"Контрольный проход":"Разобрать первую фразу";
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
      controls.before(go);
      node("strong",go,t.title+" · до "+t.minutes+" мин");
      node("small",go,reason+" · "+(t.full?t.journal.goal.tempo:Math.max(40,t.journal.goal.tempo-15))+
        " % · Музыка "+clock(t.whole-8)+(t.full?" + отсчёт":" · в своём темпе"));
    }
    if(rest.length) {
      const picking=replaceIndex!==null && !!plan[replaceIndex];
      node("strong",items,picking?"Вместо «"+plan[replaceIndex].title+"»":"Ещё в работе · "+rest.length);
      if(picking)action(items,"Отмена замены",()=>{replaceIndex=null;draw();});
      for(const row of rest) {
        const add=action(items,(picking?"Выбрать":plan.length<3?"Добавить":"Вместо последней")+" · "+row.title,()=>{
          const next=plan.slice();
          const index=picking?replaceIndex:Math.min(2,plan.length);
          next[index]=programme([row],minutes,now)[0];
          persist(next,pinned && index!==0);
        },"queuePick");
        if(picking && row===rest[0])add.focus();
      }
    }
    if(draft)action(items,"Вернуть рекомендации",()=>saveDraft(null));
    if(focused && replaceIndex===null)Array.from(items.querySelectorAll("button")).find(b=>b.textContent===focused)?.focus({preventScroll:true});
  }
  draw();
  app.disposeWithPanel(watchQueue(draw));
  void syncQueue();
  void localPieces(app).then(list=>{
    if(panel.isConnected && user===scope()){locals=list;draw();}
  });
  if(user!=="local") void fetchOverview().then(list=>{
    if(panel.isConnected && user===scope()){rows=list;draw();}
  }).catch(()=>node("small",agenda,"Без сети доступны последние сохранённые цели."));
}
