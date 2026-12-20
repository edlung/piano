import {concertCalendar} from "./concert-calendar.js";
import {addEntryButton} from "./entry-training.js";
import {entryReason,proofText} from "./entry-focus.js";
import {levels} from "./piano-score.js";
import {node,action,rangeName} from "./elements.js";
import {recentGoal,targetFor} from "./performance-goal.js";
import {openIntent} from "./study-agenda.js";

export function goalCard(app,hero,session,count,commit,choose,start){
  const book=()=>app.doc.provenance?.piano17;
  const saved=book()?.practice20?.goal;
  session.goal20={entries:[],reading:false,...saved};
  const card=node("details",hero,"","concertGoal");
  const title=node("summary",card,"Моя пьеса");
  const status=node("p",card);status.setAttribute("role","status");
  const grid=node("div",card,"","goalGrid");
  const type=/** @type {HTMLSelectElement} */(node("select",node("label",grid,"Условие контроля")));
  type.setAttribute("aria-label","Условие контроля");
  type.add(new Option("Наизусть","memory"));type.add(new Option("С нотами","reading"));
  type.value=saved?.reading?"reading":"memory";
  const date=/** @type {HTMLInputElement} */(node("input",node("label",grid,"Дата выступления")));
  date.type="date";date.value=saved?.date??"";
  const speed=/** @type {HTMLSelectElement} */(node("select",node("label",grid,"Цель, % темпа")));
  speed.setAttribute("aria-label","Цель, % темпа");
  for(let t=40;t<=120;t+=5)speed.add(new Option(t+" %",String(t)));
  const label=node("label",card,"Обязательные вступления по номерам тактов");
  const entry=/** @type {HTMLInputElement} */(node("input",label));
  entry.placeholder="Например, 3, 6";entry.maxLength=180;
  entry.value=targetFor(saved,{},count).entries.map(i=>i+1).join(", ");
  const tip=node("small",card,"Если оставить пустым, учитываются общие условия. Цель — обе руки, от 90 % точности и 75 % ритма без пауз, помощи и лишних нот.");
  const feedback=node("small",card);feedback.setAttribute("role","status");
  let view,task,locked,notes;
  const apply=action(card,"Сохранить цель",()=>{
    const parts=entry.value.trim()?entry.value.trim().split(/[,\s]+/).map(Number):[];
    if(parts.length>32||parts.some(n=>!Number.isInteger(n)||n<1||n>count||
      !notes.some(note=>app.doc.barIndexAtBeat(note.startBeat)===n-1))){
      feedback.textContent="Укажите до 32 тактов с началом ноты в пределах пьесы.";return;
    }
    const goal={chosen:true,reading:type.value==="reading",date:date.value,entries:[...new Set(parts)].map(x=>x-1)};
    session.goal20=goal;session.config.tempo=Number(speed.value);
    if(task)session.control20={...task,stage:"whole",tempo:session.config.tempo,config:session.config,failures:0};
    session.edition20=targetFor(goal,{...task,full:view.full,mode:session.mode,level:session.level,
      span:session.span,tempo:session.config.tempo},count).id;
    if(!commit()){feedback.textContent="Цель не сохранена. Скачайте MIDI перед закрытием.";return;}
    feedback.textContent="Цель сохранена · "+(goal.reading?"с нотами":"наизусть");
    app.open("arrange");
  });
  const go=action(card,"Исполнить для цели",()=>{if(task&&!locked)start({...task,stage:"whole",failures:0});},"primaryButton");
  const parts=node("div",card,"","goalParts");
  for(const input of [entry,speed,date,type])input.oninput=()=>{
    go.disabled=true;feedback.textContent="Сохраните изменения перед контролем.";
  };
  return (ctx,selected,v,blocked)=>{
    view=ctx;task=selected;locked=blocked;notes=v.notes;
    const goal=targetFor(session.goal20,{...task,full:view.full,mode:session.mode,level:session.level,
      span:session.span,tempo:session.config.tempo},count);
    session.control20=task?{...task,stage:"whole",failures:0}:null;
    const plan=book()?.practice20;
    const progress=recentGoal(plan,goal.id);
    const tempo=session.config.tempo;
    speed.value=String(tempo);go.disabled=locked||!task;apply.disabled=locked;
    title.textContent="Моя пьеса · "+(progress.wins.length?progress.label:tempo+" %");
    status.textContent=[proofText(progress),"Уровень «"+levels[session.level]+"»",goal.reading?"С нотами":"Наизусть","Обе руки","Темп "+tempo+" %",
      saved?.date,goal.entries.length?"Входы "+goal.entries.map(i=>i+1).join(", "):"Общий контроль"].filter(Boolean).join(" · ");
    if(progress.latest)status.textContent+=". "+progress.latest.day+" · точность "+progress.latest.accuracy+" % · "+entryReason(progress.latest,plan);
    tip.hidden=false;parts.replaceChildren();
    if(plan?.edition===goal.id)addEntryButton(app,parts,book());
    for(const p of ctx.route.slice(0,64)){
      const hits=ctx.rows.filter(t=>t.same&&t.joined&&t.first<=p.first&&t.last>=p.last);
      const best=Math.max(0,...hits.map(t=>t.tempo),...(progress.wins.length?[tempo]:[]));
      const last=Math.max(0,...hits.map(t=>t.at??0),progress.wins.at(-1)?.at??0);
      const bar=progress.latest?.missedBar;
      const reason=bar>=p.first&&bar<=p.last?"Проверить такт "+(bar+1):best>=tempo?"Сыграно":best?"Поднять темп":"Разобрать";
      const b=action(parts,[p.part.title??p.part.label,rangeName(p.first,p.last),reason,best?best+" %":null,
        last?new Date(last).toLocaleDateString("ru-RU"):null].filter(Boolean).join(" · "),()=>choose(p.first,p.last));
      b.disabled=locked;
    }
  };
}
export function showGoal(head,app,book){
  const plan=book.practice20;
  if(!plan?.edition||!plan.goal&&!plan.results?.length)return;
  const progress=recentGoal(plan);
  const box=node("section",head,"","goalSummary");
  node("strong",box,proofText(progress));
  node("small",box,["Уровень «"+levels[book.level]+"»","Обе руки","Темп "+book.config.tempo+" %",plan.goal?.reading?"С нотами":"Наизусть",plan.goal?.date].filter(Boolean).join(" · "));
  if(progress.latest)node("small",box,progress.latest.day+" · точность "+progress.latest.accuracy+" % · "+
      (progress.confirmed&&progress.latest.qualified?"Поддерживайте форму короткими повторами.":entryReason(progress.latest,plan)));
  addEntryButton(app,box,book,false);
  concertCalendar(box,app,book);
  action(box,"Открыть цель пьесы",()=>openIntent(app,{goal:true}));
  if(progress.rows.length)action(box,"Сохранённые исполнения",()=>app.open("takes"));
}
