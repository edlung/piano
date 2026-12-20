import {helpTargets} from "./concert-help.js";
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
import {followUp,stepIndex,weekPanel} from "./recital-week.js";
export {followUp} from "./recital-week.js";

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
  if(!history?.length){
    if(state.fragments?.some(e=>e.kind==="win"&&e.tempo===e.ref.tempo)){
      const clock=app.clock.active();
      weekPanel(panel,state,followUp(state),app,tools,clock?tools.left(clock):(app.day.minutes()||10)*60);
    }
    return;
  }
  const block=node("section",panel,"","concertReport");
  block.tabIndex=-1;
  const [now,...past]=history;
  node("strong",block,"Итоги программы");
  const clock=app.clock.active();
  const budget=clock?tools.left(clock):(app.day.minutes()||10)*60;
  const options=reviewQueue(state,budget);
  const week=followUp(state);
  const pendingHelp=helpTargets(state,options,reviewQueue,week,budget);
  let events=state.steps??[],reflect=()=>{};
  function protect(pending,start){
    if(!pending.length){start();return Promise.resolve(true);}
    return tools.protect(pending,steps=>{
      events=steps;
      for(const o of pending)o.work.assisted=true;
      reflect();
      if(block.isConnected)start();
    });
  }
  function comparison(row){
    const key=pieceKey(row.ref);
    const relevant=pendingHelp(row.ref);
    const piece=[...state.line,...(state.frozen??[])].find(p=>pieceKey(reference(p))===key);
    function guard(bar,start,region=null){
      const pending=bar==null?pendingHelp(row.ref):
        pendingHelp(row.ref,region?.first??bar,region?.last??bar);
      void protect(pending,start);
    }
    function repeat(bar){
      const part=fragment(piece.score,bar,0,true);
      const map=createTimeMap(part),start=map.beatAtBar(bar),end=Math.min(part.end,map.beatAtBar(bar+1));
      const score={...part,start,end,first:bar,last:bar,notes:part.notes.filter(n=>n.startBeat>=start),
        reading:true,entries:[],seconds:(map.beatToSeconds(end)-map.beatToSeconds(start))*100/part.tempo};
      if(!playable(score,app)){app.notify("Для этого такта подключите MIDI или разберите руки.");return;}
      guard(bar,()=>tools.practice(score,row.title+" · такт "+(bar+1)+" · без зачёта",()=>tools.back(requested)));
    }
    return {guard,repeat:piece?repeat:null,warning:relevant.some(o=>!o.work.assisted)};
  }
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
      if(row.rhythm!=null){
        if(row.hits===row.expected&&!row.extras)facts.push("ритм "+row.rhythm+" %");
        else facts.push("ритм оценён по "+row.hits+" из "+row.expected+" нот"+(row.rhythm<100?" · "+row.rhythm+" %":""));
      }
      if(diff!=null)facts.push((diff>0?"+":"")+diff+" п. п. к прошлому прогону");
    }else facts.push("без оценки");
    node("small",block,facts.join(" · "));
    if(row.seams?.length)node("small",block,row.seams.some(s=>s.kind==="seamUnknown")?
      "Не хватило данных MIDI об удержании или педали. Проверьте переход вместе.":"Проверьте удержание на переходе.");
    if(row.flow){
      node("small",block,row.flow.text,"flowReport");
      const current=state.line.find(p=>pieceKey(reference(p))===pieceKey(row.ref));
      if(current)action(block,"Играть дальше · такт "+(row.flow.bar+1),()=>tools.recover(current,row.flow.bar,row.flow.hand,row.flow.back));
    }
    if(row.timing)node("small",block,(row.timing.bar==null?"":"Такт "+(row.timing.bar+1)+" · ")+row.timing.message,"timingAdvice");
    const {guard,repeat,warning}=comparison(row);
    explain(block,row,tools.samples?.get(now.id+"/"+i),tools.listen,guard,repeat,warning);
  }
  if(now.rows.some(r=>["silent","wrong"].includes(statusOf(r))))
    action(block,"Проверить MIDI и экранные клавиши",()=>app.open("device"));
  for(const feedback of week.results.filter(e=>e.run===now.id))
    node("small",block,feedback.title+" · такт "+(feedback.bar+1)+" · "+feedback.label);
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
    reflect=()=>{hint=work.assisted||hint;redraw();};
    redraw();
    function assisted(run,first=bar,last=first){
      if(saving)return;
      const pending=pendingHelp(row.ref,first,last);
      if(!pending.length){run();return;}
      saving=true;
      const buttons=box.querySelectorAll("button");
      buttons.forEach(b=>b.disabled=true);
      status.textContent="Сохраняем подсказку…";
      const done=()=>{
        saving=false;hint=work.assisted||hint;redraw();
        buttons.forEach(b=>b.disabled=false);
        playButton.disabled=!playable(score,app);
        if(box.isConnected)run();
      };
      void protect(pending,done).then(ok=>{
        if(!ok&&saving)status.textContent="Подсказка не сохранена. Повторите сохранение перед проверкой.";
      });
    }
    if(score.reading&&pitch!=null)node("small",box,"Нота · "+pitchName(pitch));
    else if(pitch!=null){
      if(!hint)node("small",box,"Показ ноты и прослушивание будут учтены как подсказка.");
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
    if(tools.direct&&requested===code&&!tools.wholeIntent)queueMicrotask(()=>{if(playButton.isConnected)playButton.click();});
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
      },score.first,score.last);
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
  weekPanel(block,state,week,app,tools,budget);
  if(requested||tools.returnToDay)action(block,"Вернуться к занятию",tools.home);
  const log=node("details",block);
  node("summary",log,"Все прогоны · "+history.length);
  const list=node("div",log);
  let start=0;
  function page(){
    list.replaceChildren();
    for(const h of history.slice(start,start+20))node("small",list,new Date(h.at).toLocaleString("ru-RU")+" · "+
      h.rows.map(row=>row.title+" · "+(statusOf(row)==="full"?row.accuracy+" %":titles[statusOf(row)])).join(" / "));
    if(start)action(list,"Новее",()=>{start-=20;page();});
    if(start+20<history.length)action(list,"Раньше",()=>{start+=20;page();});
  }
  page();
}
