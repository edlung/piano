import {feedback as explain} from "./stage-feedback.js";
import {nextTempo} from "./review-progress.js";
import {createTimeMap} from "../musical-time.js";
import {pitchName} from "../piano-utils.js";
import {node,action,hands,rangeName} from "./elements.js";
import {phaseFor,progress,slowTempo} from "./review-progress.js";
export {progress} from "./review-progress.js";
import {civilDay} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {statusOf,previous,pieceKey,reference,refAt,stepsOf} from "./programme-events.js";
import {keyboardChoice,playable} from "./stage-keys.js";

const titles={stopped:"Прервано",silent:"Нет входных нот",wrong:"Были нажатия, совпадений нет",
  partial:"Сыграно частично",full:"Полное исполнение"};
const today=()=>civilDay(new Date(),diaryZone());
const reasons={miss:"Пропуск",early:"Ранний вход",late:"Поздний вход",extra:"Лишнее нажатие"};

export function fragment(piece,bar,wins,due=false){
  const first=Math.max(0,bar-(wins>=2?2:1));
  const map=createTimeMap(piece);
  const start=map.beatAtBar(first),end=Math.min(piece.end,map.beatAtBar(bar+(wins>=2?2:1)));
  const notes=piece.notes.filter(n=>n.startBeat>=start&&n.startBeat<end);
  const tempo=wins>=2?piece.tempo:slowTempo(piece.tempo);
  const seconds=(map.beatToSeconds(end)-map.beatToSeconds(start))*100/tempo;
  const last=map.barAtBeat(end-.00001).bar;
  return {...piece,notes,tempo,entries:[bar],start,end,seconds,first,last,reading:piece.reading&&!due};
}
export function followUp(state){
  let trained=0,checked=0,clean=0,unverified=0,independent=0,recalls=0;
  const results=[];
  const indices=stepIndex(state.steps);
  for(const [index,run] of state.history.entries())for(const [slot,row] of run.rows.entries()){
    if(!run.id)continue;
    for(const issue of row.issues??[]){
      const {bar}=issue;
      const steps=indices.get(run.id+"/"+slot+"/"+bar);
      if(!steps?.length)continue;
      const work=progress(steps,run.id,slot,bar);
      const trainedAt=work.trainedAt;
      if(!trainedAt)continue;
      trained++;if(work.legacy)unverified++;
      for(let i=index-1;i>=0;i--){
        const next=state.history[i];
        if(next.at<=trainedAt||next.at>trainedAt+7*86400000)continue;
        const same=previous([next],pieceKey(row.ref));
        if(!same)continue;
        checked++;
        const clear=!same.issues?.some(e=>e.bar===bar);
        if(clear)clean++;
        const helped=steps.some(e=>e.at>=trainedAt&&e.at<=next.at&&e.result==="hint");
        const memory=!work.legacy&&row.ref.reading===false;
        if(memory){recalls++;if(clear&&!helped)independent++;}
        results.push({run:next.id,title:row.title,bar,clear,helped,memory});
        break;
      }
    }
  }
  return {trained,checked,clean,results,unverified,independent,recalls};
}

function stepIndex(steps){
  const groups=new Map();
  for(const e of steps??[]){
    const key=e.id+"/"+e.slot+"/"+e.bar;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(e);
  }
  return groups;
}
export function reviewQueue(state,budget,day=today()){
  const {history,steps,line}=state;
  const options=[],seen=new Set(),indices=stepIndex(steps);
  for(const [index,run] of history.entries())for(const [slot,row] of run.rows.entries()){
    const key=pieceKey(refAt(run,slot));
    if(!key||!["partial","full"].includes(statusOf(row)))continue;
    const piece=[...line,...(state.frozen??[])].find(item=>pieceKey(reference(item))===key);
    for(const issue of row.issues??[]){
      const {bar}=issue;
      if(seen.has(key+"/"+bar))continue;
      const group=indices.get(run.id+"/"+slot+"/"+bar);
      if(!group&&seen.has(key))continue;
      const work=progress(group??[],run.id,slot,bar);
      if(seen.has(key)&&!work.due)continue;
      seen.add(key+"/"+bar);
      if(work.finished)continue;
      const score=piece&&fragment(piece.score,bar,work.wins,!!work.due||work.wins>=2);
      const repeated=history.slice(index+1).some(h=>h.rows.some((r,i)=>pieceKey(refAt(h,i))===key&&r.issues?.some(t=>t.bar===bar)));
      const rank=(work.due&&work.due<=day?32:0)+(score?16:0)+(issue.mandatory?8:0)+(work.wins?4:0)+(repeated?2:0)+(score?.seconds<=budget?1:0);
      const when=work.defer>work.due?work.defer:work.due;
      options.push({issue,row,slot,run,score,piece,work,rank,when,later:when>day,code:run.id+"/"+slot+"/"+bar});
    }
    if(statusOf(row)==="full")seen.add(key);
  }
  options.sort((a,b)=>Number(a.later)-Number(b.later)||b.rank-a.rank||a.when.localeCompare(b.when));
  return options;
}

export function report(panel,state,app,tools,requested=null){
  const {history,steps,line}=state;
  if(!history?.length)return;
  const block=node("section",panel,"","concertReport");
  block.tabIndex=-1;
  const [now,...past]=history;
  node("strong",block,"Итоги программы");
  for(const [i,row] of now.rows.entries()){
    const status=statusOf(row);
    const before=previous(past,pieceKey(refAt(now,i)));
    const diff=before&&status==="full"?row.accuracy-before.accuracy:null;
    const facts=[(i+1)+". "+row.title,titles[status]];
    if(status==="stopped"&&row.stopReason)facts.push(row.stopReason);
    if(status==="wrong")facts.push("Проверьте октаву");
    if(status!=="silent")facts.push("Нужные ноты "+row.hits+" из "+row.expected);
    if(status!=="silent")facts.push("лишних "+row.extras);
    if(status==="full"){
      facts.push("сыграно "+row.accuracy+" % партии");
      if(row.rhythm!=null)facts.push("ритм "+row.rhythm+" %");
      if(diff!=null)facts.push((diff>0?"+":"")+diff+" п. п. к прошлому прогону");
    }else facts.push("без оценки");
    node("small",block,facts.join(" · "));
    explain(block,row,tools.samples?.get(now.id+"/"+i),tools.listen);
  }
  if(now.rows.some(r=>["silent","wrong"].includes(statusOf(r))))
    action(block,"Проверить MIDI и экранные клавиши",()=>app.open("device"));
  const week=followUp(state);
  for(const feedback of week.results.filter(e=>e.run===now.id))
    node("small",block,feedback.title+" · такт "+(feedback.bar+1)+(feedback.clear?" · получилось в пьесе":" · ошибка вернулась"));
  const clock=app.clock.active();
  const budget=clock?tools.left(clock):(app.day.minutes()||10)*60;
  const options=reviewQueue(state,budget);
  function show(item){
    const {row,slot,run,issue,piece,score,work,when,code}=item;
    const {bar,hand,kind}=issue;
    const box=node("section",block,"","repairChoice");
    if(run!==now)node("small",box,"Осталось с прошлого прогона");
    node("h4",box,row.title+" · такт "+(bar+1));
    node("p",box,hands[hand]+" · "+reasons[kind]+(issue.mandatory?" · обязательное вступление":""));
    if(work.legacy)node("small",box,"История 2.2 · данных о помощи недостаточно.");
    if(work.answer){
      const a=work.answer;
      node("small",box,(a.late?"После пропуска · ":"")+
        (a.assisted?"С подсказкой":a.pass?(a.repeat?"Самостоятельно после повтора":"Самостоятельно с первой попытки"):"Нужен повтор"));
    }
    if(work.conflict)node("small",box,"Устройства прислали разные результаты. Нужна новая проверка.");
    if(item.later){node("small",box,"Следующая проверка · "+when);return;}
    if(!score?.notes.length){node("small",box,"Нужна закреплённая редакция этой пьесы. Подготовьте программу заново.");return;}
    const pitch=score.notes.find(n=>n.id===issue.note)?.pitch;
    const target=piece.score.tempo;
    let hint=work.assisted,saving=false;
    let events=steps??[];
    const pace=work.pace||target;
    const section=phaseFor(work);
    const practice=section==="context"&&pace<target;
    const proof=(choice=score,phase=section,side="both",hold=work.hold)=>({
      phase,parent:work.parent,first:choice.first,last:choice.last,target,tempo:choice.tempo,
      hand:side,reading:choice.reading,assisted:hint,hold,due:work.due||null});
    const mark=(result,details)=>({attempt:crypto.randomUUID(),at:Math.max(Date.now(),(events.at(-1)?.at||0)+1),
      day:today(),id:run.id,slot,bar,result,proof:details});
    const status=node("small",box);
    status.setAttribute("role","status");
    const redraw=()=>{
      const label=hint?"С подсказкой":work.due?"Проверка без помощи":practice?"Тренировка без зачёта":
        work.wins>=2?"В контексте":"Точно · "+work.wins+" из 2";
      const tempo=practice?pace:score.tempo;
      status.textContent=label+" · темп "+tempo+" %"+(score.seconds*score.tempo/tempo>budget?" · дольше остатка занятия":"");
      status.classList.toggle("reviewNeedsHelp",hint);
    };
    redraw();
    function assisted(run){
      if(saving)return;
      if(hint||score.reading){run();return;}
      saving=true;
      const buttons=box.querySelectorAll("button");
      buttons.forEach(b=>b.disabled=true);
      status.textContent="Сохраняем подсказку…";
      const updated=stepsOf(events,[mark("hint",{...proof(),assisted:true})]);
      const done=()=>{
        saving=false;events=updated;hint=true;redraw();
        buttons.forEach(b=>b.disabled=false);
        playButton.disabled=!playable(score,app);
        if(box.isConnected)run();
      };
      void tools.save(updated,code,done).then(ok=>{
        if(!ok&&saving)status.textContent="Подсказка не сохранена. Повторите сохранение перед проверкой.";
      });
    }
    if(score.reading&&pitch!=null)node("small",box,"Нота · "+pitchName(pitch));
    else if(pitch!=null){
      const reveal=action(box,"Показать ноту",()=>assisted(()=>{
        reveal.hidden=true;
        node("small",box,"Нота · "+pitchName(pitch));
      }));
    }
    function update(result,details=proof()){
      if(saving)return;
      saving=true;
      void tools.save(stepsOf(events,[mark(result,details)]),result==="defer"?null:code);
    }
    function play(speed,side="both",study=false){
      if(saving)return;
      const partner=side==="both"?null:score.notes.filter(n=>n.hand!==side);
      const notes=side==="both"?score.notes:score.notes.filter(n=>n.hand===side);
      const choice={...score,notes,partner,tempo:speed,seconds:score.seconds*score.tempo/speed,reading:study?true:score.reading};
      if(!playable(choice,app)){app.notify("Проверьте октавы перед началом или подключите MIDI.");return;}
      tools.practice(choice,row.title+" · "+rangeName(score.first,score.last)+(partner?" · играйте "+(side==="left"?"левой":"правой"):""),result=>{
        if(result.status==="stopped"||result.status==="silent"){
          tools.back(code);app.notify(result.status==="silent"?"Нет входных нот. Проверьте MIDI или клавиши.":"Повтор остановлен.");
          return;
        }
        const pass=result.hits===result.expected&&!result.extras&&!result.issues.length;
        update(pass?"win":"fail",proof(choice,study?"practice":section,side));
      });
    }
    const launch=(speed,side="both",study=false)=>{
      const go=()=>play(speed,side,study);
      if(!tools.changed(piece)){go();return;}
      if(box.querySelector(".reviewEdition"))return;
      const choice=node("div",box,"","pianoButtons reviewEdition");
      node("small",choice,"Рабочая редакция изменилась. Упражнение относится к программе.");
      action(choice,"Сыграть закреплённую редакцию",go).focus();
      action(choice,"Остаться в итогах",()=>tools.back(code));
    };
    const playButton=action(box,"Сыграть "+rangeName(score.first,score.last).toLowerCase(),
      ()=>launch(practice?pace:score.tempo,"both",practice),"primaryButton");
    if(!playable(score,app)){
      playButton.disabled=true;
      keyboardChoice(box,score,app,keys=>{
        score.keys=keys;playButton.disabled=!playable(score,app);
      },part=>tools.practice(part,"Разбор без зачёта",()=>tools.back(code)));
    }
    if(section==="context"){
      const controls=node("details",box);
      controls.open=practice;
      node("summary",controls,"Темп и дуэт · цель "+target+" %");
      const scale=node("div",controls,"","stepScale");
      const set=(tempo,hold=false)=>update("pace",proof({...score,tempo},"practice","both",hold));
      for(let speed=slowTempo(target);;speed=nextTempo(speed,target)){
        const value=speed;
        action(scale,value+" %",()=>set(value)).setAttribute("aria-pressed",String(value===pace));
        if(speed===target)break;
      }
      if(practice)action(controls,work.hold?"Повышать после успеха":"Закрепить темп",()=>set(pace,!work.hold));
      if(practice)action(controls,"Сразу проверить в темпе пьесы",()=>launch(target));
      if(["left","right"].every(h=>score.notes.some(n=>n.hand===h))){
        for(const h of ["left","right"])action(controls,"Дуэт · играю "+(h==="left"?"левой":"правой"),()=>launch(pace,h,true));
      }
      node("small",controls,"Медленная игра и дуэт идут в практику. Для зачёта вернитесь к полной партии.");
    }
    if(tools.direct&&requested===code)queueMicrotask(()=>{if(playButton.isConnected)playButton.click();});
    const rowButtons=node("div",box,"","pianoButtons");
    const cursor=node("span",box,"","pairCursor");cursor.hidden=true;
    const listen=action(rowButtons,"Послушать "+({left:"левую",right:"правую",both:"обе руки"}[hand]),()=>{
      assisted(()=>{
      const map=createTimeMap(score);
      const music=score.notes.filter(n=>hand==="both"||n.hand===hand).map(n=>({
        pitch:n.pitch,time:map.beatToSeconds(n.startBeat),velocity:78,
        length:map.beatToSeconds(n.startBeat+n.durationBeats)-map.beatToSeconds(n.startBeat)}));
      void tools.listen.play({music,start:map.beatToSeconds(score.start),
        duration:score.seconds*score.tempo/100},"music",listen,cursor,score.tempo/100);
      });
    });
    action(rowButtons,"Отложить",()=>update("defer"));
  }
  if(options.length){
    const selected=options.find(o=>o.code===requested&&!o.later)??options[0];
    show(selected);
    if(options.length>1){
      const rest=node("details",block);
      node("summary",rest,"Другие места · "+(options.length-1));
      for(const o of options)if(o!==selected){
        const name=o.row.title+" · № "+(o.slot+1)+" · такт "+(o.issue.bar+1);
        if(o.later)node("small",rest,name+" · "+o.when);
        else action(rest,name,()=>tools.back(o.code));
      }
    }
  }
  if(week.trained){
    node("small",block,"В течение 7 дней проверено в пьесе · "+week.checked+" из "+week.trained+
      (week.checked?". Без ошибки в первом полном прогоне · "+week.clean+" из "+week.checked+".":". Ждём полного прогона."));
    if(week.recalls)node("small",block,"Наизусть без помощи · "+week.independent+" из "+week.recalls);
    if(week.unverified)node("small",block,"Из них по прежним правилам · "+week.unverified+". Помощь не подтверждена.");
  }
  if(requested)action(block,"Вернуться к занятию",()=>app.open("home"));
  const log=node("details",block);
  node("summary",log,"Все прогоны · "+history.length);
  for(const h of history)node("small",log,new Date(h.at).toLocaleString("ru-RU")+" · "+
    h.rows.map(row=>row.title+" · "+(statusOf(row)==="full"?row.accuracy+" %":titles[statusOf(row)])).join(" / "));
}
