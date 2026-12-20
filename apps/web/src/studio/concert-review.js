import {createTimeMap} from "../musical-time.js";
import {pitchName} from "../piano-utils.js";
import {node,action,hands,rangeName} from "./elements.js";
import {addDays,civilDay} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {statusOf,previous,pieceKey,reference,refAt,stepsOf} from "./programme-events.js";
import {playable} from "./stage-keys.js";

const titles={stopped:"Прервано",silent:"Нет входных нот",wrong:"Были нажатия, совпадений нет",
  partial:"Сыграно частично",full:"Полное исполнение"};
const today=()=>civilDay(new Date(),diaryZone());
const reasons={miss:"Пропуск",early:"Ранний вход",late:"Поздний вход",extra:"Лишнее нажатие"};

export function fragment(piece,bar,wins,due=false){
  const first=Math.max(0,bar-(wins>=2?2:1));
  const map=createTimeMap(piece);
  const start=map.beatAtBar(first),end=Math.min(piece.end,map.beatAtBar(bar+(wins>=2?2:1)));
  const notes=piece.notes.filter(n=>n.startBeat>=start&&n.startBeat<end);
  const tempo=wins>=2?piece.tempo:Math.max(40,Math.round(piece.tempo*.8));
  const seconds=(map.beatToSeconds(end)-map.beatToSeconds(start))*100/tempo;
  const last=map.barAtBeat(end-.00001).bar;
  return {...piece,notes,tempo,entries:[bar],start,end,seconds,first,last,reading:piece.reading&&!due};
}
export function progress(steps,id,slot,bar){
  let wins=0,due="",origin="",defer="",first=null,assisted=false,finished=false;
  for(const step of stepsOf(steps)){
    if(step.id!==id||step.slot!==slot||step.bar!==bar)continue;
    if(step.result==="hint"){assisted=true;continue;}
    if(step.result==="defer"){defer=addDays(step.day,1);continue;}
    defer="";
    const pass=step.result==="win";
    if(due){
      first??={pass:pass&&!assisted,late:step.day>due,assisted};
      due=pass?[3,7].map(n=>addDays(origin,n)).find(day=>day>step.day):"";
      finished=pass&&!due;
      if(!pass)wins=0;
    }else if(!pass)wins=0;
    else if(++wins===3){origin=step.day;due=addDays(origin,1);}
    assisted=false;
  }
  return {wins,due,defer,first,finished};
}
export function followUp(state){
  let trained=0,checked=0,clean=0;
  const results=[];
  for(const [index,run] of state.history.entries())for(const [slot,row] of run.rows.entries()){
    if(!run.id)continue;
    for(const issue of row.issues??[]){
      const {bar}=issue;
      const steps=state.steps?.filter(e=>e.id===run.id&&e.slot===slot&&e.bar===bar);
      if(!steps?.length)continue;
      const trainedAt=stepsOf(steps).find((step,i,list)=>progress(list.slice(0,i+1),run.id,slot,bar).wins>=3);
      if(!trainedAt)continue;
      trained++;
      for(let i=index-1;i>=0;i--){
        const next=state.history[i];
        if(next.at<=trainedAt.at||next.at>trainedAt.at+7*86400000)continue;
        const same=previous([next],pieceKey(row.ref));
        if(!same)continue;
        checked++;
        const clear=!same.issues?.some(e=>e.bar===bar);
        if(clear)clean++;
        results.push({run:next.id,title:row.title,bar,clear});
        break;
      }
    }
  }
  return {trained,checked,clean,results};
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
    if(status!=="silent")facts.push(row.hits+"/"+row.expected);
    if(row.extras)facts.push("лишних "+row.extras);
    if(status==="full"){
      facts.push("точность "+row.accuracy+" %");
      if(row.rhythm!=null)facts.push("ритм "+row.rhythm+" %");
      if(diff!=null)facts.push((diff>0?"+":"")+diff+" п. п. к прошлому прогону");
    }else facts.push("без оценки");
    node("small",block,facts.join(" · "));
  }
  if(now.rows.some(r=>["silent","wrong"].includes(statusOf(r))))
    action(block,"Проверить MIDI и экранные клавиши",()=>app.open("device"));
  const week=followUp(state);
  for(const feedback of week.results.filter(e=>e.run===now.id))
    node("small",block,feedback.title+" · такт "+(feedback.bar+1)+(feedback.clear?" · получилось в пьесе":" · ошибка вернулась"));
  const day=today(),options=[],seen=new Set(),clock=app.clock.active();
  const budget=clock?tools.left(clock):(app.day.minutes()||10)*60;
  for(const [index,run] of history.entries())for(const [slot,row] of run.rows.entries()){
    const key=pieceKey(refAt(run,slot));
    if(!key||seen.has(key)||!["partial","full"].includes(statusOf(row)))continue;
    const piece=[...line,...(state.frozen??[])].find(item=>pieceKey(reference(item))===key);
    for(const issue of row.issues??[]){
      const {bar}=issue;
      if(seen.has(key+"/"+bar))continue;
      seen.add(key+"/"+bar);
      const work=progress(steps,run.id,slot,bar);
      if(work.finished)continue;
      const score=piece&&fragment(piece.score,bar,work.wins,!!work.due);
      const repeated=history.slice(index+1).some(h=>h.rows.some((r,i)=>pieceKey(refAt(h,i))===key&&r.issues?.some(t=>t.bar===bar)));
      const rank=(score?16:0)+(issue.mandatory?8:0)+(work.wins?4:0)+(repeated?2:0)+(score?.seconds<=budget?1:0);
      const when=work.defer||work.due;
      options.push({issue,row,slot,run,score,piece,work,rank,when,later:when>day,code:run.id+"/"+slot+"/"+bar});
    }
    if(statusOf(row)==="full")seen.add(key);
  }
  options.sort((a,b)=>Number(a.later)-Number(b.later)||b.rank-a.rank);
  function show(item){
    const {row,slot,run,issue,piece,score,work,when,code}=item;
    const {bar,hand,kind}=issue;
    const box=node("section",block,"","repairChoice");
    if(run!==now)node("small",box,"Осталось с прошлого прогона");
    node("h4",box,row.title+" · такт "+(bar+1));
    node("p",box,hands[hand]+" · "+reasons[kind]+(issue.mandatory?" · обязательное вступление":""));
    if(work.first)node("small",box,(work.first.late?"После пропуска · ":"")+(work.first.assisted?"С подсказкой":
      work.first.pass?"С первой попытки":"Потребовался повтор"));
    if(item.later){node("small",box,"Следующая проверка · "+when);return;}
    if(!score?.notes.length){node("small",box,"Нужна закреплённая редакция этой пьесы. Подготовьте программу заново.");return;}
    const pitch=score.notes.find(n=>n.id===issue.note)?.pitch;
    const mark=result=>({attempt:crypto.randomUUID(),at:Math.max(Date.now(),(steps?.at(-1)?.at||0)+1),
      day:today(),id:run.id,slot,bar,result});
    let hint=false;
    const reveal=()=>{
      if(hint)return;
      hint=true;
      if(pitch!=null)node("small",box,"Нота · "+pitchName(pitch));
    };
    if(score.reading&&pitch!=null)node("small",box,"Нота · "+pitchName(pitch));
    else if(pitch!=null)action(box,"Показать ноту",reveal);
    const label=work.due?"Проверка без помощи":work.wins>=2?"В контексте":"Точно · "+work.wins+" из 2";
    node("small",box,label+" · темп "+score.tempo+" %"+(score.seconds>budget?" · дольше остатка занятия":""));
    function update(result){
      const events=stepsOf(steps,hint?[mark("hint")]:[]);
      const step=mark(result);
      step.at=Math.max(step.at,(events.at(-1)?.at??0)+1);
      tools.save(stepsOf(events,[step]),result==="defer"?null:code);
    }
    const play=()=>{
      if(!playable(score,app)){app.notify("Проверьте октавы перед началом или подключите MIDI.");return;}
      tools.practice(score,row.title+" · "+rangeName(score.first,score.last),result=>{
        if(result.status==="stopped"||result.status==="silent"){
          tools.back(code);app.notify(result.status==="silent"?"Нет входных нот. Проверьте MIDI или клавиши.":"Повтор остановлен.");
          return;
        }
        const pass=result.hits===result.expected&&!result.extras&&!result.issues.length&&!(hint&&work.due);
        update(pass?"win":"fail");
      });
    };
    const playButton=action(box,"Сыграть "+rangeName(score.first,score.last).toLowerCase(),()=>{
      if(!tools.changed(piece)){play();return;}
      playButton.disabled=true;
      const choice=node("div",box,"","pianoButtons");
      node("small",choice,"Рабочая редакция изменилась. Упражнение относится к программе.");
      action(choice,"Сыграть закреплённую редакцию",play).focus();
      action(choice,"Остаться в итогах",()=>tools.back(code));
    },"primaryButton");
    const rowButtons=node("div",box,"","pianoButtons");
    const cursor=node("span",box,"","pairCursor");cursor.hidden=true;
    const listen=action(rowButtons,"Послушать "+({left:"левую",right:"правую",both:"обе руки"}[hand]),()=>{
      if(!score.reading)hint=true;
      const map=createTimeMap(score);
      const music=score.notes.filter(n=>hand==="both"||n.hand===hand).map(n=>({
        pitch:n.pitch,time:map.beatToSeconds(n.startBeat),velocity:78,
        length:map.beatToSeconds(n.startBeat+n.durationBeats)-map.beatToSeconds(n.startBeat)}));
      void tools.listen.play({music,start:map.beatToSeconds(score.start),
        duration:score.seconds*score.tempo/100},"music",listen,cursor,score.tempo/100);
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
  if(week.trained)node("small",block,"За 7 дней до полной проверки дошло "+week.checked+" из "+week.trained+
    " мест. Сразу без ошибки · "+week.clean+" из "+week.checked+".");
  const log=node("details",block);
  node("summary",log,"Все прогоны · "+history.length);
  for(const h of history)node("small",log,new Date(h.at).toLocaleString("ru-RU")+" · "+
    h.rows.map(row=>row.title+" · "+(statusOf(row)==="full"?row.accuracy+" %":titles[statusOf(row)])).join(" / "));
}
