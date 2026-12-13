import {action,node,rangeName} from "./elements.js";
import {scope} from "./import-cache.js";
import {overview,fetchOverview,previous,makeJournal,keep} from "./journal.js";
import {loadHistory} from "../practice-history.js";
import {loadProject} from "../project-store.js";
import {weekProgress} from "./week-record.js";
import {learner,goals,styles} from "./learner.js";
import {phraseEnd,duration} from "./daily-plan.js";
import {layoutFor} from "./lesson-path.js";
import {findExample} from "../examples.js";
import {recurringBoundary} from "./passages.js";

export const recommendation={classic:"ode",pop:"twinkle",jazz:"jacques"};

function overviewOfPhrases(app,parent) {
  const {layout,sessions}=app.guide.current();
  const played=app.checkpoints.reviews(loadHistory(localStorage));
  const covered=new Set(played.filter(r=>r.side==="both" && r.streak && r.score===layout.score).map(r=>r.bar));
  const group=node("section",parent,"","studioBlock");
  node("h3",group,"От фраз к целой пьесе");
  const list=node("div",group,"","phraseMap");
  const ranges=[];
  for(const first of layout.playable) {
    const last=ranges.at(-1);
    if(last && first<=last.end)continue;
    ranges.push({first,end:phraseEnd(app.doc,first)});
    if(ranges.length===64)break;
  }
  let complete=0;
  for(const {first,end} of ranges) {
    const ready=layout.playable.filter(i=>i>=first && i<=end).every(i=>covered.has(i));
    if(ready)complete++;
    const b=action(list,(first+1)+(first===end?"":"–"+(end+1)),()=>app.open("mastery"));
    b.setAttribute("aria-label",rangeName(first,end)+(ready?" · обе руки освоены":" · к повтору"));
    b.classList.toggle("ready",ready);
  }
  node("small",group,"Фразы обеими руками · "+complete+" из "+ranges.length+
    (ranges.at(-1)?.end<layout.playable.at(-1)?" показанных. Остальные такты видны на карте.":""));
  const bridge=recurringBoundary(sessions);
  if(bridge)action(group,"Пауза на стыке тактов "+(bridge.bar+1)+" и "+(bridge.bar+2)+" · "+bridge.ms+" мс",()=>app.open("passages"));
  const active=app.checkpoints.week();
  const nav=node("div",group,"","labButtons");
  action(nav,"Карта освоения",()=>app.open("mastery"));
  action(nav,active?"Программа недели · "+weekProgress(active).completed+"/7":"Составить неделю",()=>app.open("week"));
  action(nav,"Контроль целиком",()=>app.open("repertoire"));
}

export function renderBridge(panel,app) {
  const owner=scope();
  const {doc}=app;
  const p=learner();
  const ex=findExample(recommendation[p.style]);
  const current=doc.arrangement && !doc.song?.exerciseKind && doc.noteCount>0;
  const header=node("section",panel,"","studioBlock academyLead");
  node("small",header,styles[p.style]+" · "+p.minutes+" мин","academyKicker");
  node("h3",header,"От курса к своей пьесе");
  node("p",header,({classic:"Мелодия на пяти нотах и протяжный бас.",pop:"Знакомый мотив и повторяющийся пульс.",jazz:"Потренируйте короткие вступления и восьмые."})[p.style]);
  action(header,"Открыть пример · "+ex.title,async()=>{
    if(!await app.drafts.allowChange() || owner!==scope() || !panel.isConnected)return;
    app.loadExample(ex.id);
    if(doc.song?.title===ex.title)app.open("bridge");
  },current?"bridgeExample":"bridgeExample primaryButton");
  const library=node("div",header,"","labButtons");
  function books(items) {
    if(owner!==scope())return;
    library.replaceChildren();
    for(const item of items.slice(0,6))action(library,item.title,async()=>{
      try {
        const project=await loadProject(item.id);
        if(owner===scope() && panel.isConnected && await app.library.resume(project,true))app.open("bridge");
      } catch {app.notify("Не удалось открыть пьесу. Проверьте соединение.");}
    });
    action(library,"Все мои пьесы",()=>app.open("shelf"));
  }
  books(overview());
  if(owner!=="local")void fetchOverview().then(rows=>{if(panel.isConnected)books(rows);}).catch(()=>{});
  if(!current)return;
  const layout=layoutFor(doc);
  const goal=previous(doc.documentId);
  const setup=node("section",panel,"","studioBlock bridgeSetup");
  node("h3",setup,doc.song.title);
  let aim=p.goal;
  const options=node("div",setup,"","labButtons");
  for(const [id,label] of Object.entries(goals)) {
    const b=action(options,label,()=>{
      aim=id;
      for(const key of options.children)key.setAttribute("aria-pressed",String(key===b));
      update();
    });
    b.setAttribute("aria-pressed",String(aim===id));
  }
  const fields=node("div",setup,"","bridgeFields");
  function field(title,value,min,max,step=1) {
    const label=node("label",fields,title);
    const input=/** @type {HTMLInputElement} */(node("input",label));
    input.type="number";input.min=String(min);input.max=String(max);input.required=true;
    input.step=String(step);input.value=String(value);
    return input;
  }
  const first=field("С такта",layout.first+1,1,layout.count);
  const last=field("По такт",phraseEnd(doc,layout.first)+1,1,layout.count);
  const tempo=field("Темп, %",goal?.score===layout.score?goal.goal?.tempo??80:80,40,120,5);
  const text=node("small",setup);
  let row;
  const start=action(setup,"Начать фразу",()=>{
    if(!row || owner!==scope())return;
    const journal=makeJournal(app,loadHistory(localStorage),layout);
    keep(doc.documentId,{...journal,goal:{active:true,tempo:row.target,changed:Date.now()}});
    app.library.schedule();
    void app.day.start(row);
  },"primaryButton bridgeStart");
  function update() {
    const a=first.valueAsNumber-1,b=last.valueAsNumber-1;
    const ok=[first,last,tempo].every(input=>input.checkValidity())&&a<=b&&layout.parts.has(a)&&layout.parts.has(b);
    start.disabled=!ok;
    if(!ok){row=null;text.textContent="Выберите такты с нотами и темп от 40 до 120 % с шагом 5 %.";return;}
    row=app.day.choose({anchor:a,hand:"both",score:layout.score,tempo:tempo.valueAsNumber},b,aim);
    const seconds=duration(doc,row);
    text.textContent=rangeName(a,b)+" · Разбор "+row.tempo+" % · Цель "+row.target+" % · По нотам "+seconds+" с";
    if(seconds>row.minutes*60-row.elapsed)text.textContent+=" · Начнём с короткого повтора, контроль перенесём.";
  }
  first.oninput=()=>{
    if(layout.parts.has(first.valueAsNumber-1))last.value=String(phraseEnd(doc,first.valueAsNumber-1)+1);
    update();
  };
  last.oninput=tempo.oninput=update;
  update();
  overviewOfPhrases(app,panel);
}
