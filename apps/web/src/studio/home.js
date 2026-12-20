import {pendingEntry} from "./entry-focus.js";
import {showGoal} from "./goal-card.js";
import {sessionCursor,diaryZone} from "./diary.js";
import {preparedQueue} from "./queue-draft.js";
import {renderHub} from "./hub.js";
import {agenda} from "./study-agenda.js";
import {action,node} from "./elements.js";
import {civilDay} from "./review-calendar.js";
import {teacherAdvice} from "./teacher.js";
import {renderPriority} from "./plan.js";
import {launchers} from "./launchers.js";

// The first phrase of the open score becomes its cover. Limit the number of
// marks even when opening a long transcription on a small touch screen.
function phraseCover(parent,doc) {
  const notes=doc.allNotes().slice(0,54).sort((a,b)=>a.startBeat-b.startBeat);
  if(!notes.length) return;
  const cover=node("div",parent,"","scoreCover");
  cover.setAttribute("aria-hidden","true");
  const start=notes[0].startBeat;
  const end=Math.max(start+1,...notes.map(n=>n.startBeat+n.durationBeats));
  const low=Math.min(...notes.map(n=>n.pitch));
  const span=Math.max(12,Math.max(...notes.map(n=>n.pitch))-low);
  for(const n of notes) {
    const mark=node("i",cover,"",n.hand);
    mark.style.left=(n.pitch-low)/span*95+"%";
    mark.style.bottom=(n.startBeat-start)/(end-start)*95+"%";
    mark.style.height=Math.max(4,95*n.durationBeats/(end-start))+"%";
  }
}

export function renderHome(panel,app) {
  const {doc}=app;
  const today=new Date(),zone=diaryZone()||undefined;
  const date=civilDay(today,zone);
  const head=node("section",panel,"","studioBlock academyLead dayHero");
  node("small",head,new Date(date+"T12:00Z").toLocaleDateString("ru-RU",{timeZone:"UTC",weekday:"long",day:"numeric",month:"long"}),"academyKicker");
  node("h3",head,"Мой день");
  if(!doc.song) {
    node("p",head,"Начните с тренировки слуха или выберите пьесу.");
    renderHub(panel,app,app.day.render(head));
    launchers(panel,app,true);
    action(panel,"Выбрать пьесу",()=>app.open("shelf"));
    return;
  }
  const phrase=doc.provenance?.piano17;
  const refresh=app.day.render(head);
  const course=app.guide.current();
  const {sessions,layout}=course;
  const attempts=sessions.filter(r=>civilDay(new Date(r.at),zone)===date);
  const data=app.checkpoints.reviews(sessions).filter(r=>layout.parts.has(r.bar));
  const dueBars=new Set(data.filter(r=>r.due<=0).map(r=>r.bar));
  const issue=pendingEntry(phrase?.practice20,date);
  if(issue)dueBars.add(issue.bar);
  const due=dueBars.size;
  const learned=data.filter(r=>r.streak && r.side==="both").length;
  phraseCover(head,doc);
  const continuation=sessionCursor();
  if(attempts.length||continuation||preparedQueue())node("p",head,attempts.length?"Сегодня сыграно проходов · "+attempts.length:
    continuation && (!continuation.closed || continuation.route?.promise)?"Продолжите сохранённое занятие":
      preparedQueue()?"Ваша очередь готова":"Выберите удобную длительность");
  const metrics=node("div",head,"","dayStats");
  for(const [label,value,page] of [
    ["Обе руки",learned+" / "+layout.playable.length,"mastery"],
    ["Тактов к повтору",due,"mastery"],
    ["Точность",attempts.length?Math.round(attempts.reduce((a,r)=>a+r.accuracy,0)/attempts.length)+" %":"—","plan"],
  ]) {
    const b=action(metrics,"",()=>app.open(page));
    node("strong",b,value);node("small",b,label);
  }
  app.clock.controls(head);
  app.desk.controls(head);
  if(phrase?.format===1){showGoal(head,app,phrase);agenda(head,app,phrase,today);}
  renderHub(panel,app,refresh);
  renderPriority(panel,app,course);
  launchers(panel,app,true);
  if(layout.playable.length) {
    const advice=teacherAdvice(course);
    const note=node("section",panel,"","studioBlock");
    node("h3",note,"Совет преподавателя · такт "+(advice.bar+1));
    node("p",note,advice.why);
    action(note,"Открыть программу недели",()=>app.open("week"));
  }
  const foot=node("div",panel,"","labButtons");
  action(foot,"От курса к пьесе",()=>app.open("bridge"));
  action(foot,"Репертуар",()=>app.open("repertoire"));
  action(foot,"Проверить устройство",()=>app.open("host"));
}

export function scoreBadge(button,journal) {
  if(!journal || !Number.isInteger(journal.bars) || !(journal.bars>0)) return;
  const n=Math.max(0,Math.min(journal.bars,Number(journal.covered)||0));
  const caption="Обе руки · "+n+" из "+journal.bars;
  button.setAttribute("aria-label",button.textContent);
  button.setAttribute("aria-description",caption);
  const ribbon=node("small",button,caption,"scoreBadge");
  ribbon.setAttribute("aria-hidden","true");
  ribbon.style.setProperty("--covered",100*n/journal.bars+"%");
}

export function deviceHealth(panel,app) {
  const block=node("section",panel,"","studioBlock deviceHealth");
  node("h3",block,"Это устройство");
  const {render,samples}=/** @type {any} */(window).pianoDiagnostics();
  const ctx=app.audio.context;
  const ms=x=>Number.isFinite(x)?Math.round(1000*x)+" мс":"—";
  const mib=n=>Math.round(n/1048576)+" МиБ";
  function metric(title,value) {
    const row=node("div",block,"","studioLine");
    node("span",row,title);node("strong",row,value);
  }
  metric("Время кадра · медиана / 95 %",render.frames?render.p50.toFixed(1)+" / "+render.p95.toFixed(1)+" мс":"Начните игру");
  metric("Память сэмплов",mib(samples.bytes)+" / "+mib(samples.limitBytes));
  metric("Задержка вывода по оценке браузера",ms(ctx?.outputLatency));
  metric("Поправка нажатий",Math.round(app.state.latency.latencyMs)+" мс");
  metric("MIDI",app.elements.midiStatusButton.textContent.trim() || "Нет данных");
  if(render.frames && !render.withinBudget) node("p",block,"Кадры занимают больше "+render.budgetMs+" мс. Попробуйте отключить искры и тени в настройках.");
  const buttons=node("div",block,"","labButtons");
  for(const control of [app.elements.latencyButton,app.elements.midiStatusButton]) {
    const label=control===app.elements.latencyButton?"Калибровка задержки":"Настроить MIDI";
    action(buttons,label,()=>{app.close();control.click();});
  }
  navigator.storage?.estimate?.().then(({usage,quota})=>{
    if(block.isConnected && usage!=null && quota) metric("Хранилище сайта",mib(usage)+" / "+mib(quota));
  }).catch(()=>{});
}
