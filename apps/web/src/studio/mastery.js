import {stageSummary} from "./stage.js";
import {dayKey} from "../practice-history.js";
import {action,hands,node} from "./elements.js";

// Calendar days avoid DST offsets. A quick series of repetitions on one day
// cannot defer practice of another hand, a different measure or a new score.
function ordinal(date) {
  return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
}
const intervals=[1,1,2,4,7,14];
const order=["left","right","both","memory"];
const label=side=>side==="memory"?"Наизусть":hands[side];

export function reviewDates(rows,now=Date.now(),seed=[]) {
  const records=new Map(),known=new Set();
  const today=ordinal(new Date(now));
  const keyOf=(id,score,bar,side)=>JSON.stringify([id,score??"",bar,side]);
  const cutoff=new Map();
  for(const item of seed) {
    const key=keyOf(item.documentId,item.score,item.bar,item.side);
    const date=new Date(item.at);
    if((cutoff.get(key)??-Infinity)>=date.getTime()) continue;
    cutoff.set(key,date.getTime());
    known.add(item.documentId);
    records.set(key,{...item,day:dayKey(date),due:ordinal(date)+intervals[item.streak]-today});
  }
  const ordered=rows.filter(r=>r && r.documentId && !r.partial && r.insight?.recital?.complete!==false && !r.insight?.passage?.short && r.insight?.mode==="practice" &&
    Number.isFinite(Date.parse(r.at))).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  function add(row,bar,side,accuracy,stable,legacy=false) {
    const key=keyOf(row.documentId,row.insight.score,bar,side);
    if(cutoff.has(key) && Date.parse(row.at)<=cutoff.get(key)) return;
    const last=records.get(key);
    const date=new Date(row.at),day=dayKey(date);
    const success=accuracy>=90 && stable;
    const repeat=!legacy && day===last?.day;
    const streak=success?Math.min(5,repeat?Math.max(1,last.streak):(last?.streak||0)+1):0;
    const interval=legacy?[1,2,4,7,14][Math.min(streak,4)]:intervals[streak];
    records.set(key,{documentId:row.documentId,localRecent:row.localRecent,title:row.title,score:row.insight.score,
      at:row.at,tempo:row.tempo,bar,side,accuracy,streak,day,due:ordinal(date)+interval-today,legacy});
  }
  for(const r of ordered) {
    const {hand,bars,memory}=r.insight;
    if(!Array.isArray(bars) || !["left","right","both"].includes(hand)) {
      // Old diaries stored only a piece-level summary. Never give a particular
      // hand or bar credit for these.
      if(!hand) add(r,null,null,r.accuracy,true,true);
      continue;
    }
    if(memory?.stage===4 && memory.assisted) continue;
    const side=memory?.stage===4 && hand==="both"?"memory":hand;
    for(const b of bars) {
      if(!b || !Number.isInteger(b.index) || b.index<0 || !Number.isInteger(b.count) || b.count<=0 ||
         !Number.isInteger(b.missed) || b.missed<0 || b.missed>b.count) continue;
      const pct=Math.round((b.count-b.missed)*100/b.count);
      known.add(r.documentId);
      add(r,b.index,side,pct,!b.extra && (b.late||0)<=b.count*.2 && !memory?.assisted);
    }
  }
  return [...records.values()].filter(r=>!r.legacy || !known.has(r.documentId))
    .sort((a,b)=>a.due-b.due || a.accuracy-b.accuracy || a.bar-b.bar);
}

export function practiceCell(app,bar,side) {
  app.memory.choose({first:bar,last:bar,stage:side==="memory"?4:1,hand:side==="memory"?"both":side});
}

export function renderMap(panel,app) {
  const {sessions,layout}=app.guide.current();
  const data=app.checkpoints.reviews(sessions);
  const byCell=new Map(data.map(r=>[r.bar+"-"+r.side,r]));
  const card=node("section",panel,"","studioBlock masteryCard");
  const header=node("div",card,"","studioLine");
  node("h3",header,"Карта освоения");
  action(header,"Наизусть",()=>app.open("memory"));
  const playable=layout.playable;
  if(!playable.length) return node("p",card,"Нет тактов с нотами.");
  const due=data.filter(r=>r.due<=0 && Number.isInteger(r.bar) && layout.parts.has(r.bar));
  const metrics=node("div",card,"","masterySummary");
  for(const [title,n] of [["Тактов",playable.length],["Обе руки",data.filter(r=>r.side==="both" && r.streak).length],
    ["Наизусть",data.filter(r=>r.side==="memory" && r.streak).length]]) {
    const box=node("span",metrics,title);node("strong",box,n);
  }
  if(due.length) {
    const r=due[0];
    action(card,"Повторить сегодня · Такт "+(r.bar+1)+" · "+label(r.side),()=>practiceCell(app,r.bar,r.side),"masteryDue");
  }
  node("p",card,"Точность последнего прохода с оценкой. Выберите ячейку, чтобы сыграть такт. В «Наизусть» попадает игра обеими руками без подсказок.");
  stageSummary(app,card,layout.score);
  const strip=node("div",card,"","mapOverview");
  // Each section links to a page. Bound the number of controls on long scores.
  const blockSize=8*Math.ceil(playable.length/(8*16));
  for(let i=0;i<playable.length;i+=blockSize) {
    const bars=playable.slice(i,i+blockSize);
    const complete=bars.filter(bar=>byCell.get(bar+"-both")?.streak).length;
    const first=bars.findIndex(bar=>!byCell.get(bar+"-both")?.streak);
    const b=action(strip,"",()=>show(i+8*Math.max(0,Math.floor(first/8))));
    b.title="Такты "+(bars[0]+1)+"–"+(bars.at(-1)+1)+" · Обе руки · "+complete+" из "+bars.length;
    b.setAttribute("aria-label",b.title);
    b.style.setProperty("--covered",100*complete/bars.length+"%");
  }
  const nav=node("div",card,"","studioLine mapNav");
  const back=action(nav,"‹",()=>show(start-8));
  back.setAttribute("aria-label","Предыдущие такты");
  const where=node("strong",nav);
  const forward=action(nav,"›",()=>show(start+8));
  forward.setAttribute("aria-label","Следующие такты");
  const grid=node("div",card,"","masteryGrid");
  const detail=node("p",card,"Бирюзовый цвет означает от 90 %, сиреневый — от 70 %. Тире означает, что попыток ещё нет.");
  detail.setAttribute("role","status");
  let start=0;
  function show(at) {
    start=Math.max(0,Math.min(Math.floor((playable.length-1)/8)*8,at));
    for(const [i,b] of Array.from(strip.children).entries())
      b.setAttribute("aria-pressed",String(i===Math.floor(start/blockSize)));
    grid.replaceChildren();
    for(const text of ["Такт","Левая","Правая","Вместе","Наизусть"]) node("small",grid,text);
    back.disabled=!start;forward.disabled=start+8>=playable.length;
    const items=playable.slice(start,start+8);
    where.textContent="Такты "+(items[0]+1)+"–"+(items.at(-1)+1);
    for(const [i,bar] of items.entries()) {
      node("b",grid,bar+1);
      for(const side of order) {
        const item=byCell.get(bar+"-"+side);
        const can=side==="left"?layout.parts.get(bar)&1:side==="right"?layout.parts.get(bar)&2:true;
        const value=item?item.accuracy+" %":"—";
        const button=action(grid,can?value:"·",()=>practiceCell(app,bar,side));
        button.disabled=!can;
        button.dataset.side=side;button.dataset.bar=String(bar);
        button.style.setProperty("--delay",i*20+"ms");
        if(item) button.className=item.accuracy>=90?"solid":item.accuracy>=70?"building":"weak";
        const due=item?(item.due<=0?"сегодня":"через "+item.due+" дн."):"";
        const text="Такт "+(bar+1)+" · "+label(side)+" · "+(!can?"нет нот":item?
          value+" · темп "+item.tempo+" % · повтор "+due:"ещё не сыгран");
        button.setAttribute("aria-label",text);
        button.title=text;
        button.onfocus=button.onmouseenter=()=>{detail.textContent=text;};
        if(item?.due<=0) button.classList.add("due");
      }
    }
  }
  const bar=app.doc.barIndexAtBeat(app.currentBeat());
  show(8*Math.floor(Math.max(0,playable.indexOf(bar))/8));
}
