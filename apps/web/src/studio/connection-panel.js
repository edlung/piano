import {settings,origin} from "./flow-practice.js";
import {scope} from "./import-cache.js";
import {node,action,rangeName,hands} from "./elements.js";
import {sectionScore} from "./keyboard-route.js";
import {bridges,duration,phrases,span} from "./continuity.js";
import {fullRuns} from "./fragment-week.js";
import {achieved,makeEvent,dayHere} from "./fragment-events.js";
import {addDays} from "./review-calendar.js";
import {pieceKey,reference} from "./programme-events.js";
import {left} from "./practice-clock.js";

export function connectionPanel(panel,ctx){
  const {item,app,tools,joins,rows,tempo,part,index,last,hold,feedback,run,commit,draw,ready}=ctx;
  const score=item.score,key=pieceKey(reference(item));
  const checks=tools.checks().joints.filter(j=>j.key===key);
  const runs=fullRuns(tools.get()).get(key);
  const edges=bridges(score,joins,rows,tempo,runs);
  const midi=app.desk.kit.connected;
  const can=p=>p.ready||midi;
  const budget=app.clock.active()?left(app.clock.active()):Infinity;
  const edge=edges.find(e=>!e.joint&&can(e.part));
  if(ready&&edge&&!last){
    const p=edge.part;
    node("small",panel,edge.reason);
    action(panel,"Вместе · "+rangeName(p.first,p.last),()=>run(p),"primaryButton");
    if(midi)action(panel,"Сразу целиком",()=>tools.whole(item,"parts"));
  }
  if(edges.length){
    const map=node("details",panel,"","bridgeMap");
    node("summary",map,"Вместе · "+edges.filter(j=>j.joint).length+" из "+edges.length);
    for(const e of edges){
      const p=e.part,check=checks.findLast(x=>x.last===p.last);
      const line=node("div",map,"","bridgeRow");
      node("b",line,"Переход "+(p.first+1)+" → "+(p.last+1));
      const verdict=!check?"—":check.disputed?"нужна проверка":check.waiting?"ожидает":!check.run?"срок прошёл":
        !check.clear?"ошибка":check.helped?"с помощью":check.reading?"с нотами":"самостоятельно";
      node("small",line,"По рукам "+(e.separate?"✓":"—")+" · Вместе "+(e.joint?"✓":"—")+" · В пьесе "+verdict);
      if(sectionScore(score,p,tempo).crosses)node("small",line,"Удержание и педаль проверяются при наличии сигнала MIDI.");
      if(can(p))action(line,"Проверить вместе · "+rangeName(p.first,p.last),()=>run(p));
      else node("small",line,"Ожидает MIDI. На экране доступны отдельные партии.");
    }
  }
  const focus=feedback?.which??last??edges[0]?.part??part;
  const options=phrases(score,focus,app);
  const box=node("details",panel,"","chainRoute");
  box.open=!!feedback&&(focus.bridge||!!focus.mode)&&feedback.result?.complete;
  node("summary",box,"Связная фраза и возврат в ритм");
  node("small",box,"Держите пульс через границу тактов. Эти повторы не меняют зачёт фрагментов.");
  const session=JSON.stringify([scope(),app.clock.active()?.id??dayHere(),key]);
  let skipped=app.skippedPhrase===session;
  try{skipped||=sessionStorage.getItem("piano-skip-phrase")===session;}catch{ /* memory fallback */ }
  const next=!skipped&&options.find(p=>can(p)&&p.last-p.first>focus.last-focus.first&&!achieved(rows,p,tempo).target);
  for(const p of options){
    const seconds=duration(sectionScore(score,p,tempo));
    const label=(achieved(rows,p,tempo).target?"✓ ":"")+rangeName(p.first,p.last)+" · "+hands[p.hand]+
      " · "+seconds+" с"+(seconds>budget?" · сверх времени":"");
    action(box,label,()=>run(p),p===next&&seconds<=budget?"primaryButton":"").disabled=!can(p);
  }
  if(next){
    const later=action(box,"Оставить фразу на завтра",async()=>{
      later.disabled=true;
      if(await commit(makeEvent(item,rows,next,"skip",index,tempo,hold,addDays(dayHere(),1)))){
        draw();
        const notice=node("small",panel,"Фраза отложена до завтра. Можно завершить занятие.");
        notice.setAttribute("role","status");notice.scrollIntoView({block:"nearest"});
      }
      else later.disabled=false;
    });
    action(box,"Пропустить фразу",()=>{
      app.skippedPhrase=session;
      try{sessionStorage.setItem("piano-skip-phrase",session);}catch{ /* memory fallback */ }
      draw();
      const status=node("small",panel,"Пропущено до конца занятия. Ручной выбор доступен.");
      status.setAttribute("role","status");
      panel.querySelector(".chainRoute summary")?.focus();
    });
  }
  const flow=last?.mode==="flow"?last:can(focus)?focus:part;
  const group=node("div",box,"","flowAnchor");
  group.setAttribute("role","group");group.setAttribute("aria-label","Вернуться в начале такта");
  node("small",group,"Вернуться в начале такта");
  let anchor=flow.anchor??Math.min(flow.first+1,flow.last);
  const buttons=[];
  for(let b=flow.first;b<=flow.last;b++){
    const button=action(group,String(b+1),()=>{
      anchor=b;
      for(const option of buttons)option.setAttribute("aria-pressed",String(button===option));
    });
    button.setAttribute("aria-pressed",String(b===anchor));buttons.push(button);
  }
  const flags=settings(box,flow);
  const start=help=>{
    const p=span(score,flow.first,flow.last,flow.hand,"flow");
    if(p)void run({...p,anchor,guide:flags(),returnTo:origin(flow)},1,false,false,help);
  };
  node("small",box,"Вступите в выбранном такте. Пульс и показ нот считаются помощью.");
  action(box,"Играть дальше",()=>start(false)).disabled=!can(flow);
  action(box,"С подсказкой нот",()=>start(true)).disabled=!can(flow);
}
