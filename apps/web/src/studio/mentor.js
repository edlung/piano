import { fingerHints } from "../motion/playing-aids.js";
import { loadHistory,dayKey } from "../practice-history.js";
import { EXAMPLES } from "../examples.js";
import { node,action,hands } from "./elements.js";
import { writeArrangementMidi } from "../midi-writer.js";

const rising=["До","До♯","Ре","Ре♯","Ми","Фа","Фа♯","Соль","Соль♯","Ля","Ля♯","Си"];
const noteName=p=>rising[p%12]+(Math.floor(p/12)-1);

// Attribute misses to the *suggested* fingering. MIDI says which key sounded,
// never which physical finger pressed it. Chord tones aren't successive jumps.
export function technique(notes,evaluation,mode) {
  const hints=fingerHints(notes);
  const result=new Map();
  function update(key,data,error) {
    const row=result.get(key)??{...data,count:0,errors:0};
    row.count++; row.errors+=Number(error);
    result.set(key,row);
  }
  for(const hand of ["left","right"]){
    let prev;
    for(const n of notes.filter(n=>n.hand===hand).sort((a,b)=>a.startBeat-b.startBeat || a.pitch-b.pitch)) {
      const delta=evaluation.timingErrorsByNote.get(n.id);
      const error=!Number.isFinite(delta) || (mode==="practice" && Math.abs(delta)>.14);
      const finger=hints.get(n.id);
      if(finger) update([hand,finger].join("-"),{hand,finger,pitch:n.pitch},error);
      if(prev && n.startBeat-prev.startBeat>.04 && n.startBeat-prev.startBeat<=3)
        update([hand,prev.pitch,n.pitch].join("-"),{hand,from:prev.pitch,pitch:n.pitch},error);
      prev=n;
    }
  }
  return [...result.values()].sort((a,b)=>b.errors-a.errors).slice(0,32);
}

export function recurring(rows) {
  const groups=new Map();
  for(const attempt of rows.slice(-12)) {
    const list=attempt.insight?.technique;
    if(!Array.isArray(list)) continue;
    for(const t of list) {
      if(!t || !Number.isFinite(t.count) || !Number.isFinite(t.pitch) || !Number.isFinite(t.errors)) continue;
      const key=[t.hand,t.finger || t.from,t.finger?"":t.pitch].join("/");
      const row=groups.get(key)??{...t,count:0,errors:0,repeat:0};
      row.count+=t.count;row.errors+=t.errors;
      if(t.errors) row.repeat++;
      groups.set(key,row);
    }
  }
  return [...groups.values()].filter(t=>t.errors>0)
    .sort((a,b)=>b.repeat-a.repeat || b.errors/(b.count+2)-a.errors/(a.count+2));
}

export function weekly(rows,now=new Date()) {
  const days=[];
  for(let i=6;i>=0;i--){
    const day=new Date(now);
    day.setDate(day.getDate()-i);
    const attempts=rows.filter(r=>dayKey(new Date(r.at))===dayKey(day));
    days.push({day:day.toLocaleDateString("ru-RU",{weekday:"short"}),count:attempts.length,
      seconds:attempts.reduce((v,r)=>v+Math.max(0,Number(r.seconds)||0),0)});
  }
  const recent=rows.filter(r=>!r.partial && r.insight?.mode==="practice").slice(-6);
  const accuracy=recent.length?Math.round(recent.reduce((v,r)=>v+r.accuracy,0)/recent.length):null;
  const level=accuracy>=92 && recent.length>=3 ? 3 : accuracy>=75 ? 2 : 1;
  const played=new Set(rows.slice(-4).map(r=>r.title));
  const suggestion=EXAMPLES.find(e=>e.level===level && !played.has(e.title))??EXAMPLES.find(e=>e.level===level);
  return {days,accuracy,suggestion};
}

export function reviewDates(rows,now=Date.now()) {
  const pieces=new Map();
  for(const row of rows) {
    if(!row.documentId || row.partial || !row.insight || !Number.isFinite(Date.parse(row.at))) continue;
    const old=pieces.get(row.documentId);
    const streak=row.accuracy>=90 && row.insight.mode==="practice" ? (old?.streak??0)+1 : 0;
    const interval=[1,2,4,7,14][Math.min(streak,4)];
    const dueAt=new Date(row.at);
    dueAt.setDate(dueAt.getDate()+interval);
    pieces.set(row.documentId,{...row,streak,due:Math.ceil((dueAt.getTime()-now)/86400000)});
  }
  return [...pieces.values()].sort((a,b)=>a.due-b.due);
}

export function simplify(notes,level) {
  const chosen=[];
  for(const side of ["left","right"]) {
    const part=notes.filter(n=>n.hand===side).sort((a,b)=>a.startBeat-b.startBeat);
    let last=-Infinity;
    for(let i=0;i<part.length;){
      let j=i+1;
      while(j<part.length && part[j].startBeat-part[i].startBeat<.08) j++;
      if(level!==1 || part[i].startBeat-last>=(side==="left"?1:.48)) {
        const group=part.slice(i,j).sort((a,b)=>side==="left"?a.pitch-b.pitch:b.pitch-a.pitch);
        chosen.push(...group.slice(0,level===1?1:2));
        last=part[i].startBeat;
      }
      i=j;
    }
  }
  return chosen.sort((a,b)=>a.startBeat-b.startBeat);
}

function exercise(notes,title,bpm,app) {
  const bytes=writeArrangementMidi({tempoEvents:[{beat:0,bpm}]},
    {rightHand:notes.filter(n=>n.hand==="right"),leftHand:notes.filter(n=>n.hand==="left")});
  return app.study(bytes,title);
}
export function progression(root=60,broken=false) {
  const notes=[];
  for(const [bar,start] of [root,root+5,root+7,root].entries()){
    for(const [i,delta] of [0,4,7].entries()) {
      notes.push({pitch:start+delta,hand:"right",startBeat:4*bar+(broken?i:0),durationBeats:broken?.8:3.5,velocity:80});
    }
    notes.push({pitch:start-12,hand:"left",startBeat:4*bar,durationBeats:3.5,velocity:70});
  }
  return notes;
}

export function renderMentor(panel,app) {
  const {doc}=app;
  const rows=loadHistory(localStorage);
  const sessions=rows.filter(r=>!r.partial && r.documentId===doc.documentId);
  const stats=weekly(rows);
  const head=node("section",panel,"","studioBlock");
  node("h3",head,"Последние 7 дней");
  const secs=stats.days.reduce((a,b)=>a+b.seconds,0);
  const count=stats.days.reduce((a,b)=>a+b.count,0);
  node("p",head,Math.round(secs/60)+" мин · Попытки "+count+" · Дни за инструментом "+stats.days.filter(d=>d.count).length+"/7");
  const chart=node("div",head,"","weekChart");
  const peak=Math.max(1,...stats.days.map(d=>d.seconds));
  for(const day of stats.days) {
    const col=node("div",chart);
    col.title=day.day+" · "+day.seconds+" с";
    node("small",col,String(day.count));
    node("i",col).style.height=(4+40*day.seconds/peak)+"px";
    node("span",col,day.day);
  }
  const next=stats.suggestion;
  if(next) {
    node("p",head,(stats.accuracy==null?"Начните с простой пьесы.":"Точность последних проходов с оценкой · "+stats.accuracy+" %.")+" Уровень "+next.level+" · "+next.title);
    action(head,"Открыть рекомендацию",()=>app.study(next.createMidi(),next.title),"primaryButton");
  }

  const detail=node("section",panel,"","studioBlock");
  node("h3",detail,"Где теряется точность");
  const weak=recurring(sessions);
  if(!weak.length) node("p",detail,"Сыграйте пьесу с оценкой. Здесь появятся трудные переходы и упражнения для них.");
  else {
    node("p",detail,"За 12 последних попыток. Номера пальцев относятся к подсказкам на клавишах. Клавиатура не определяет фактическую аппликатуру.");
    for(const t of [...weak.filter(t=>t.finger).slice(0,2),...weak.filter(t=>t.from).slice(0,3)]){
      const label=hands[t.hand]+" · "+(t.finger?"палец "+t.finger:noteName(t.from)+" → "+noteName(t.pitch));
      node("strong",detail,label+" · ошибок "+t.errors+" из "+t.count);
      const pair=[t.from??Math.min(108,t.pitch+2),t.pitch];
      action(detail,"Тренировать · "+label,()=>exercise(Array.from({length:12},(_,i)=>({
        pitch:pair[i%2],startBeat:i,durationBeats:.78,velocity:82,hand:t.hand,
      })),label,72,app));
    }
  }

  const schedule=node("section",panel,"","studioBlock");
  node("h3",schedule,"Повторить по памяти");
  const due=reviewDates(rows).slice(0,6);
  node("p",schedule,"После удачных проходов интервал растёт от одного дня до двух недель.");
  for(const r of due) {
    const title=r.title+" · "+(r.due<=0?"сегодня":"через "+r.due+" дн.");
    if(r.documentId===doc.documentId) action(schedule,title,()=>app.open("plan"));
    else if(r.localRecent) action(schedule,title,()=>{app.close();app.openRecent(r.localRecent);});
    else node("p",schedule,title);
  }
  if(!due.length) node("small",schedule,"Расписание появится после первого занятия.");

  const block=node("section",panel,"","studioBlock");
  node("h3",block,"От мелодии к полному тексту");
  node("p",block,"Откройте отдельное упражнение. После двух проходов с точностью от 90 % переходите на следующую ступень.");
  if(doc.song){
    const ladder=app.ladder?.current===doc.song ? app.ladder : {
      source:doc.song,notes:doc.allNotes(),level:3,current:doc.song,
    };
    async function choose(level) {
      if(level===ladder.level) return app.open("plan");
      const notes=level===3?ladder.notes:simplify(ladder.notes,level);
      const bytes=writeArrangementMidi(ladder.source,{
        rightHand:notes.filter(n=>n.hand==="right"),leftHand:notes.filter(n=>n.hand==="left"),
      });
      const name=ladder.source.title+(level===3?"":" · "+level);
      if(await app.study(bytes,name)) app.ladder={...ladder,current:doc.song,level};
    }
    const recent=sessions.filter(r=>r.insight?.mode==="practice").slice(-2);
    if(ladder.level<3 && recent.length===2 && recent.every(r=>r.accuracy>=90))
      action(block,"Следующая ступень",()=>choose(ladder.level+1),"primaryButton");
    ["Мелодия и бас","До двух нот на руку","Полная пьеса"].forEach((label,i)=>{
      action(block,(i+1)+" · "+label,()=>choose(i+1)).setAttribute("aria-pressed",String(ladder.level===i+1));
    });
  }
  const chords=node("section",panel,"","studioBlock");
  node("h3",chords,"Аккорды · I – IV – V – I");
  node("p",chords,"Сыграйте три звука одновременно, удерживая бас. Затем разложите каждый аккорд на отдельные звуки.");
  for(const [root,label] of [[60,"C · F · G · C"],[55,"G · C · D · G"],[53,"F · B♭ · C · F"]]){
    const row=node("div",chords,"","studioLine");
    action(row,label,()=>exercise(progression(Number(root)),String(label),68,app));
    action(row,"Арпеджио",()=>exercise(progression(Number(root),true),"Арпеджио · "+label,76,app));
  }
}
