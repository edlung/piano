import {action,node,hands,rangeName} from "./elements.js";
import {dayKey} from "../practice-history.js";
import {recurringBoundary} from "./passages.js";
import {recurring} from "./mentor.js";
import {fingerHints} from "../motion/playing-aids.js";

// Only aggregate timing goes to the diary. Compare hands at the same
// written onset, averaging the fingers of a chord before measuring the gap.
export function timingEvidence(notes,errors,barOf,seconds) {
  const beats=new Map(),stats=new Map();
  for(const note of notes) {
    const delta=errors.get(note.id);
    if(!Number.isFinite(delta)) continue;
    const b=note.startBeat;
    const ms=(seconds(b+delta)-seconds(b))*1000;
    if(!Number.isFinite(ms)) continue;
    const index=barOf(b);
    const s=stats.get(index)??{index,early:0,late:0,pairs:0,gap:0};
    if(delta<-.14) s.early++;
    if(delta>.14) s.late++;
    const pair=beats.get(b)??{left:[],right:[]};
    if(note.hand==="left" || note.hand==="right") pair[note.hand].push(ms);
    stats.set(index,s);beats.set(b,pair);
  }
  for(const [beat,pair] of beats) {
    if(!pair.left.length || !pair.right.length) continue;
    const s=stats.get(barOf(beat));
    const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
    s.gap+=mean(pair.left)-mean(pair.right);s.pairs++;
  }
  return [...stats.values()].filter(s=>s.early || s.late || s.pairs)
    .map(s=>({...s,gap:s.pairs?Math.round(s.gap/s.pairs):0}));
}

const speed=v=>Number.isFinite(v)?Math.max(40,Math.min(120,Math.round(v/5)*5)):70;

export function teacherAdvice(course) {
  const {sessions,choice,layout}=course;
  const observations=new Map();
  const clean=sessions.filter(r=>!r.partial && Array.isArray(r.insight?.bars) && !r.insight.memory?.assisted &&
    !r.insight.passage?.short && r.insight.score===layout.score).slice(-12);
  for(const r of clean) {
    const {mode,hand,bars,timing}=r.insight;
    const timed=mode==="practice";
    const evidence=new Map(Array.isArray(timing)?timing.filter(e=>e).map(e=>[e.index,e]):[]);
    for(const b of bars) {
      if(!b || !layout.parts.has(b.index) || !(b.count>0)) continue;
      const t=evidence.get(b.index);
      const gap=timed && hand==="both" && t?.pairs && layout.parts.get(b.index)===3 ? t.gap : 0;
      const side=b.left>b.right?"left":b.right>b.left?"right":hand;
      const kind=Math.abs(gap)>=65 ? gap<0?"leftFirst":"rightFirst":b.missed>0?"miss":
        b.extra>0?"extra":timed && b.late>0 ? t?.early>t?.late?"early":t?.late>t?.early?"late":"pulse":"ok";
      const key=b.index+"/"+hand+"/"+mode+"/"+r.tempo;
      const prev=observations.get(key);
      const same=prev?.kind===kind;
      const prior=same?prev.times:0;
      observations.set(key,{kind,bar:b.index,times:prior+1,hand:side,tempo:r.tempo,
        gap:(Math.abs(gap)+(same?prev.gap:0)*prior)/(prior+1),at:Date.parse(r.at)});
    }
  }
  const repeat=[...observations.values()].filter(v=>v.kind!=="ok" && v.times>=2)
    .sort((a,b)=>b.at-a.at || b.times-a.times)[0];
  const bar=repeat?.bar??choice.anchor;
  const aligned=repeat?.kind==="leftFirst" || repeat?.kind==="rightFirst";
  let hand=aligned?"both":repeat?.hand??choice.hand;
  if(!((layout.parts.get(bar)??0)&(hand==="left"?1:hand==="right"?2:3))) hand="both";
  const label=repeat?.kind==="leftFirst"?"Левая":"Правая";
  const recent=clean.filter(row=>row.insight.mode==="practice" && row.insight.bars.some(b=>b?.index===bar)).slice(-2);
  const stable=!repeat && recent.length===2 && recent[0].tempo===recent[1].tempo &&
    recent[0].insight.hand===recent[1].insight.hand && recent.every(r=>r.accuracy>=90 &&
      (r.insight.rhythm??0)>=80 && r.insight.bars.every(b=>b && !b.extra && !b.missed && !b.late));
  const tempo=repeat?speed(Math.min(choice.tempo,repeat.tempo)*.75):
    stable?speed(recent[1].tempo+5):speed(choice.tempo*.85);
  const reasons={
    miss:"В одном месте снова пропущены ноты. Остановитесь перед трудным созвучием и заранее поставьте пальцы.",
    early:"Нажатия опережают долю. Произнесите счёт вслух и дождитесь следующей доли.",
    late:"Нажатия запаздывают. Перенесите руку к следующей позиции, пока звучит предыдущая нота.",
    pulse:"Интервалы между нажатиями меняются. Повторите такт под ровный счёт.",
    extra:"Появляются лишние нажатия. Найдите крайние ноты, затем добавьте остальные.",
  };
  const why=aligned?label+" рука начинает общее созвучие раньше в среднем на "+Math.round(repeat.gap)+
    " мс. Подготовьте обе руки до доли и опустите их одновременно.":repeat?reasons[repeat.kind]:
    stable?"Два уверенных прохода. Попробуйте немного ускориться.":choice.weak?
    "В этом такте есть ошибки. Повторите его медленно, затем соедините с соседними тактами.":
    "Сыграйте с оценкой два раза в одном темпе. Сравню ритм и отмечу повторяющиеся ошибки.";
  return {bar,hand,tempo,why,times:repeat?.times??0,kind:repeat?.kind,stable:!!stable};
}

export function weekProgramme(course,advice,now=new Date()) {
  const {layout,choice,sessions}=course;
  const bridge=recurringBoundary(sessions);
  const i=advice.bar;
  const pos=layout.playable.indexOf(i);
  const left=layout.playable[Math.max(0,pos-1)]??i;
  const right=layout.playable[Math.min(layout.playable.length-1,pos+1)]??i;
  const base=advice.tempo;
  const target=Math.max(base,speed(choice.tempo));
  const other=advice.hand==="left"?"right":"left";
  const hasOther=layout.parts.get(i)===3;
  const pair=bridge && layout.parts.has(bridge.bar) && layout.parts.has(bridge.bar+1);
  const tasks=[
    [advice.kind==="miss"?"Найдите пропущенные ноты":"Проверьте пульс",i,i,advice.hand,base,advice.kind==="miss"?"wait":"practice"],
    [hasOther?"Разберите вторую партию":"Повторите мелодию",i,i,hasOther?other:"both",base,"wait"],
    ["Соедините фразу",pair?bridge.bar:left,pair?bridge.bar+1:right,"both",base,"practice"],
    ["Удержите ровный темп",i,i,"both",Math.min(target,base+5),"practice"],
    ["Начните тактом раньше",left,i,"both",Math.min(target,base+5),"practice"],
    ["Пройдите без остановки",left,right,"both",Math.min(target,base+10),"practice"],
    ["Контроль недели",left,right,"both",target,"practice"],
  ];
  return tasks.map(([title,first,last,hand,tempo,mode],index)=>{
    const date=new Date(now);
    date.setHours(12,0,0,0);date.setDate(date.getDate()-(date.getDay()+6)%7+index);
    const key=dayKey(date);
    const completed=sessions.filter(row=>dayKey(new Date(row.at))===key && row.insight.score===layout.score);
    return {date,first,last,mode,tempo,hand,title,today:key===dayKey(now),completed:completed.length};
  });
}

export function renderTeacher(panel,app) {
  const course=app.guide.current();
  if(!course.layout.playable.length) return node("p",panel,"Откройте пьесу с нотами.");
  const advice=teacherAdvice(course);
  const box=node("section",panel,"","studioBlock academyLead");
  node("small",box,advice.times?"Повторилось подряд · "+advice.times:"Персональное занятие","academyKicker");
  node("h3",box,"Такт "+(advice.bar+1)+" · "+hands[advice.hand]);
  node("p",box,advice.why);
  const notes=app.doc.onsetsIn(app.doc.beatAtBarIndex(advice.bar),app.doc.beatAtBarIndex(advice.bar+1),advice.hand);
  const hints=fingerHints(notes);
  for(const side of ["left","right"]) {
    const part=notes.filter(n=>n.hand===side && hints.has(n.id));
    if(part.length) node("small",box,hands[side]+" · "+part.slice(0,6).map(n=>app.pitchName(n.pitch)+" ("+hints.get(n.id)+")").join("  →  "));
  }
  node("small",box,"В скобках — рекомендуемые пальцы. Фактическую аппликатуру клавиатура не передаёт.");
  const target={first:advice.bar,last:advice.bar,hand:advice.hand,mode:advice.kind==="miss"?"wait":"practice",tempo:advice.tempo};
  action(box,"Отработать такт · "+target.tempo+" %",()=>app.run(target),"primaryButton");
  const jump=recurring(course.sessions).find(r=>r.from && r.repeat>=2);
  if(jump) action(box,"Упражнение · "+app.pitchName(jump.from)+" → "+app.pitchName(jump.pitch),()=>app.open("technique"));
  const week=node("section",panel,"","studioBlock academyWeek");
  node("h3",week,"Программа на неделю");
  node("small",week,"Точки отмечают дни с завершёнными проходами. Задания обновляются по результатам игры.");
  const rail=node("div",week,"","dayRail");
  const info=node("div",week,"","dayDetail");
  info.setAttribute("aria-live","polite");
  const days=weekProgramme(course,advice);
  function choose(d) {
    for(const [i,b] of Array.from(rail.children).entries()) b.setAttribute("aria-pressed",String(d===days[i]));
    info.replaceChildren();
    node("strong",info,d.title);
    node("p",info,rangeName(d.first,d.last)+" · "+hands[d.hand]+" · "+d.tempo+" % · "+(d.mode==="wait"?"Ожидание":"С оценкой"));
    if(d.completed) node("small",info,"Завершено проходов за день · "+d.completed);
    action(info,"Сыграть задание",()=>app.run(d),"primaryButton");
  }
  for(const d of days) {
    const b=action(rail,"",()=>choose(d),d.completed?"visited":"");
    node("small",b,d.date.toLocaleDateString("ru-RU",{weekday:"short"}));node("b",b,d.date.getDate());
    if(d.today) b.setAttribute("aria-current","date");
  }
  choose(days.find(d=>d.today)??days[0]);
  action(week,"К плану занятия",()=>app.open("plan"));
}
