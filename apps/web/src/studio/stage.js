import {sections} from "./sections.js";
import {previous,keep,makeJournal} from "./journal.js";
import {loadHistory} from "../practice-history.js";
import {node,action,rangeName} from "./elements.js";
import {combineStage,confirmed} from "./performance.js";

export function recordSection(app,row) {
  const journal=makeJournal(app,loadHistory(localStorage),{score:row.score});
  const mark={first:row.first,last:row.last,tempo:row.target,join:!!row.route?.join,at:Date.now()};
  keep(app.doc.documentId,{...journal,stage:combineStage(journal.stage,{sections:[mark]})});
}
export function offerRecall(app,controls,row) {
  const journal=previous(app.doc.documentId);
  const win=journal?.score===row.score && journal?.stage?.wins?.find(w=>w.tempo===(journal.goal?.tempo??row.target));
  if(!win || !confirmed({...win,last:Date.now()},journal.zone))return;
  const first=app.guide.current().layout.first;
  action(controls,confirmed(win,journal.zone)?"Сыграть начало наизусть":"Короткая проверка без подсказок",()=>app.memory.choose({stage:4,hand:"both",tempo:win.tempo,
    first,last:Math.min(first+3,app.doc.barCount()-1),autoHelp:false}));
}
export function stageSummary(app,card,score) {
  const journal=previous(app.doc.documentId);
  if(!journal || journal.score!==score) {
    sectionMap(app,card,score,[],app.state.tempoPercent,null);
    return;
  }
  const tempo=journal.goal?.tempo??journal.stage?.wins?.[0]?.tempo??app.state.tempoPercent;
  const stage=journal.stage;
  const win=stage?.wins?.find(w=>w.tempo===tempo);
  const latest=journal.recitals?.find(m=>m.tempo===tempo);
  const box=node("div",card,"","pieceStage");
  node("strong",box,"Путь к целой пьесе · "+tempo+" %");
  for(const [join,label] of [[false,"Разобраны"],[true,"Соединены"]]) {
    const parts=(stage?.sections??[]).filter(s=>s.join===join && s.tempo===tempo).sort((a,b)=>a.first-b.first);
    node("small",box,label+" · "+(parts.map(s=>rangeName(s.first,s.last)).join(", ")||"пока нет"));
  }
  sectionMap(app,box,score,stage?.sections??[],tempo,journal.bridge);
  const repeat=confirmed(win,journal.zone);
  node("small",box,win?(repeat?"Подтверждено в другой день":"Цель достигнута")+" · Лучшее исполнение · Точность "+
    win.accuracy+" % · Ритм "+win.rhythm+" %":"Вся пьеса · цель пока не достигнута");
  if(latest)node("small",box,"Последняя попытка · "+(latest.label??"Архив")+" · Точность "+latest.accuracy+" %");
  action(box,win&&!repeat?"Подтвердить целиком":"Проверить целиком",()=>app.workshop.recital(tempo,true));
  if(win)action(box,"Короткая проверка без подсказок",()=>app.memory.choose({stage:4,hand:"both",tempo,autoHelp:false,first:0,last:Math.min(3,app.doc.barCount()-1)}));
}

function sectionMap(app,card,score,marks,tempo,bridge) {
  const {doc}=app;
  if(doc.barCount()<=8)return;
  const pane=node("section",card,"","sectionPractice");
  function render(offset) {
    pane.replaceChildren();
    node("strong",pane,"Части и переходы · "+tempo+" %");
    const late=bridge?.tempo===tempo && bridge.hand==="both"?bridge:null;
    for(const part of sections(doc,marks,tempo,late,offset)) {
      const {first,last,total,covered,link}=part;
      if(!total)continue;
      node("small",pane,rangeName(first,last)+" · Проверено "+covered+" из "+total);
      const bar=/** @type {HTMLProgressElement} */(node("progress",pane));
      bar.max=total;bar.value=covered;bar.setAttribute("aria-label",rangeName(first,last));
      if(link)action(pane,"Переход "+(last+1)+"–"+(last+2)+" · "+link,()=>{
        const task=app.day.choose({score,tempo,anchor:last,hand:"both"},last+1,"piece");
        app.day.start({...task,mode:"practice",lead:true,block:"control",tempo,
          route:{...task.route,join:true,origin:"choice",previous:null}});
      });
    }
    if(offset)action(pane,"Назад на 64 такта",()=>render(offset-64));
    if(offset+64<doc.barCount())action(pane,"Дальше на 64 такта",()=>render(offset+64));
  }
  render(0);
}
