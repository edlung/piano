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
  if(!win || confirmed(win,journal.zone) || !confirmed({...win,last:Date.now()},journal.zone))return;
  const first=app.guide.current().layout.first;
  action(controls,"Короткая проверка без подсказок",()=>app.memory.choose({stage:4,hand:"both",tempo:win.tempo,
    first,last:Math.min(first+3,app.doc.barCount()-1),autoHelp:false}));
}
export function stageSummary(app,card,score) {
  const journal=previous(app.doc.documentId);
  if(!journal || journal.score!==score)return;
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
  const repeat=confirmed(win,journal.zone);
  node("small",box,win?(repeat?"Подтверждено в другой день":"Цель достигнута")+" · Лучшее исполнение · Точность "+
    win.accuracy+" % · Ритм "+win.rhythm+" %":"Вся пьеса · цель пока не достигнута");
  if(latest)node("small",box,"Последняя попытка · "+(latest.label??"Архив")+" · Точность "+latest.accuracy+" %");
  action(box,win&&!repeat?"Подтвердить целиком":"Проверить целиком",()=>app.workshop.recital(tempo,true));
  if(win)action(box,"Короткая проверка без подсказок",()=>app.memory.choose({stage:4,hand:"both",tempo,autoHelp:false,first:0,last:Math.min(3,app.doc.barCount()-1)}));
}
