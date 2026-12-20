import {loadReview,showReview} from "./review-home.js";
import {studioStart,otherReviews} from "./today-studio.js";
import {previous} from "./journal.js";
import {preparedQueue,watchQueue,syncQueue,saveDraft} from "./queue-draft.js";
import {paced,recordSpeed,tempoControls} from "./tempo-steps.js";
import {isLink} from "./sections.js";
import {scope} from "./import-cache.js";
import {courseExercise} from "./course.js";
import {learner,durations,nextLesson} from "./learner.js";
import {dayKey} from "../practice-history.js";
import {loadProject} from "../project-store.js";
import {layoutFor} from "./lesson-path.js";
import {weekTask} from "./week-record.js";
import {eventId,plainTask,routeFor,alternatives} from "./diary.js";
import {enqueue,optionalPractice,afterSlot,beginLine,choiceLabel,prepareSlot,queueControls,slotTitle} from "./itinerary.js";
import {startAgain,seal,exampleFor} from "./daily-plan.js";
import {recordSection,offerRecall} from "./stage.js";
import {sessionCursor,saveCursor,syncDiary,watchDiary,diaryStatus} from "./diary.js";
import {advanceDay,baseline,bounds,course,duration,fit,labels,piece,planFor,remaining} from "./daily-plan.js";
import {preview} from "./listen.js";
import {action,node,hands,rangeName} from "./elements.js";
import {findExample} from "../examples.js";

const clock=s=>Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
const today=()=>dayKey(new Date());
const lengthKey=()=> "piano:today:"+scope();
function caption(row) {
  if(row.route?.cause==="done" && !row.closed)return "Ритм · "+hands[row.hand];
  if(paced(row))return "По ступеням";
  if(isLink(row))return "Проверьте переход";
  if(row.route?.join && row.block==="control")return "Соедините фразы";
  if(row.block==="recital")return "Целиком без подсказок";
  return row.block==="course"?"Курс · шаг "+row.index+" · "+courseExercise(row,row.index).title:
    labels[row.block]+(row.deferred?" · контроль перенесён":"");
}
function summary(row) {
  const next=row.route?.promise;
  const reason=remaining(row)===0?"Время занятия истекло. ":row.route?.cause==="manual"?"По вашему выбору. ":
    next?"Продолжим в следующий раз. ":"Занятие завершено. ";
  return reason+"Завершено блоков · "+row.steps+" · Время игры "+clock(row.elapsed)+
    (row.block==="course"?
      ". Дальше — "+(nextLesson(learner())?"шаг "+nextLesson(learner()):"своя пьеса")+".":next?
        ". Завтра — "+rangeName(next.first,next.last).toLowerCase()+" · "+pace(next)+".":".");
}
function pace(row) {
  return (row.mode==="wait"?"Разбор ":"Темп ")+row.tempo+" % · цель "+row.target+" %";
}

export function daySession(app) {
  const {doc,state,elements}=app;
  let live=null,recap=null,busy=false;
  const box=node("section",elements.resultCard,"","dayOutcome");
  elements.resultCard.querySelector(".resultStudy").before(box);
  box.hidden=true;
  const draft=()=>sessionCursor();
  function minutes() {
    const active=draft();
    if(active && !active.closed)return active.minutes;
    if(app.clock.active())return app.clock.active().minutes;
    try {
      const saved=JSON.parse(sessionStorage.getItem(lengthKey())||"null");
      if(saved?.day===today() && durations.includes(saved.value))return saved.value;
    } catch { /* Read the profile below. */ }
    return app.clock.active()?.minutes??learner().minutes;
  }
  function resize(value) {
    if(!durations.includes(value))return;
    app.clock.resize(value);
    const saved=draft();
    if(saved && !saved.closed) {
      const update=valid();
      const delta=(value-saved.minutes)*60;
      const changed=saveCursor(routeFor({...saved,minutes:value},saved.route?.until?
        {until:Math.min(value*60,Math.max(saved.elapsed+1,saved.route.until+delta))}:{}));
      if(update)live.row=changed;
    }
    else if(preparedQueue()) {
      const queue=preparedQueue();
      const line=queue.line.map((item,i)=>({...item,
        seconds:60*(Math.floor(value/queue.line.length)+Number(i<value%queue.line.length))}));
      saveDraft({...queue,minutes:value,line});
    }
    else try {sessionStorage.setItem(lengthKey(),JSON.stringify({value,day:today()}));} catch { /* no persistent override */ }
  }
  function closeDay(row) {
    if(state.playing)pause();
    const current=draft();
    if(current?.id===row.id && !current.closed && current.changed>row.changed)row=current;
    row=app.clock.sync(row);
    app.clock.end();
    const closed=saveCursor(seal(row,remaining(row)?"manual":"time"));
    clear();
    try {sessionStorage.removeItem(lengthKey());} catch { /* private browsing */ }
    if(state.playing || state.paused)app.stopPlayback({showPartial:true});
    app.hideResultCard();
    app.open("home");
    return closed;
  }
  function valid() {
    if(!live || live.who!==scope() || live.song!==doc.song || live.version!==doc.version)return false;
    const saved=draft();
    return saved && !saved.closed && live.row.id===saved.id && live.row.changed===saved.changed;
  }
  function clear() {
    if(state.playing)pause();
    live=null;recap=null;box.hidden=true;
  }
  function progress(seconds) {
    if(!valid())return;
    const elapsed=app.clock.active()?.cursor===live.row.id?app.clock.sync(live.row).elapsed:
      Math.max(live.row.elapsed,Math.min(86400,live.from+Math.round(seconds)));
    if(elapsed!==live.row.elapsed)live.row=saveCursor(routeFor({...live.row,elapsed},{intent:"progress"}));
  }
  function pause() {if(live)live.paused=true;progress(state.attempt.seconds);}
  function attachBridge(id) {
    const row=draft();
    if(row?.id===id && !row.closed && matches(row))live={row,song:doc.song,version:doc.version,from:row.elapsed,who:scope(),bridge:true};
  }
  function record(result,seconds,partial) {
    if(!valid()) {
      const info=result.insight;
      const block=doc.song?.exerciseKind?.startsWith("course-")?"course":
        info?.week?"week":info?.recital?"recital":info?.support?"repair":"free";
      const x=app.clock.active();
      return {block,...(x?{session:x.cursor??x.id,dayGoal:x.minutes}:{}),...(partial && doc.arrangement?{scoreVersion:layoutFor(doc).score}:{})};
    }
    progress(seconds);
    const row=live.row;
    if(live.bridge)return {session:row.id,block:"repair",dayGoal:row.minutes};
    if(partial)recap={row,result,reason:"Фраза прервана. Для зачёта начните блок заново."};
    return {session:row.id,block:row.block,dayGoal:row.minutes,...(partial?{scoreVersion:row.score??layoutFor(doc).score}:{})};
  }
  function score(result,tempo) {
    if(!valid())return;
    const {row}=live;
    if(live.bridge) {
      if(!remaining(row))saveCursor(seal(row,"time"));
      live=null;
      return;
    }
    const i=result.insight;
    let reason="";
    if(row.block==="recital")reason=i?.recital?.qualified || (i?.recital?.notes && i.rhythm==null)?"":i?.recital?.reason||"Повторите контроль целиком.";
    else if(row.block==="course")reason=app.course.report()?.reason??"Повторите шаг в исходном режиме.";
    else if(row.block==="week") {
      const mark=app.checkpoints.week()?.marks[row.index];
      if(!i?.week || !mark?.best || mark.last?.at!==mark.best.at)reason="Неделя · повторите задание в заданном темпе.";
    } else if(!i || i.score!==row.score || i.first!==row.first || i.last!==row.last || i.hand!==row.hand || i.mode!==row.mode) {
      reason="Сыграйте исходный фрагмент целиком.";
    } else if(i.mode==="practice" && (tempo!==row.tempo || state.attempt.changedTempo || state.attempt.minimumTempo!==row.tempo)) {
      reason="Проверьте себя в темпе "+row.tempo+" %.";
    } else if(result.accuracy<80 || result.extras)reason="Нужно от 80 % точности без лишних нот.";
    else if(row.aim==="time" && i.mode==="practice" && !(i.rhythm>=60))reason="Держите пульс · цель по ритму от 60 %.";
    if(!reason && row.route?.join && row.block==="control" && app.workshop.boundary(row))
      reason="На стыке повторяется задержка. Отработайте переход или повторите фразы вместе.";
    if(!reason && row.block==="control")recordSection(app,row);
    const ladder=paced(row);
    if(ladder)recordSpeed(app,row,result,!!reason || live.paused || state.attempt.changedTempo);
    const task=routeFor(row,{intent:"progress",failures:reason?Math.min(20,(row.route?.failures??0)+1):0});
    let next=advanceDay(task,!reason && !ladder,learner(),doc);
    next=afterSlot(doc,next,!reason);
    if(!reason)next=optionalPractice(doc,row,next);
    if(!next.closed && (!remaining(next) || (matches(next) && !fit(doc,prepareSlot(app,next)))))next=seal(next,"time");
    if(next.closed && !next.route?.promise)next=seal(next,"done");
    if(next.closed)app.clock.end();
    if(next.closed)try {sessionStorage.removeItem(lengthKey());} catch { /* no override */ }
    recap={row:saveCursor(next),result,reason,played:row};
    live=null;
  }
  function outcome(result) {
    box.hidden=true;
    elements.resultCard.querySelector(".resultActions").hidden=false;
    if(!recap || result!==recap.result)return;
    for(const b of elements.resultCard.querySelectorAll(".lessonContinue"))b.hidden=true;
    const {row,reason}=recap;
    elements.resultCard.querySelector(".resultActions").hidden=true;
    const fix=elements.resultCard.querySelector(".fixMiss");
    if(fix)fix.hidden=true;
    elements.resultTempo.hidden=true;
    box.replaceChildren();
    const take=result.insight?.recital;
    if(take && !take.silent)elements.resultCard.querySelector(".pathRecap").hidden=true;
    const outcome=row.route?.cause==="done"?"План выполнен":reason || (take?"":"Блок пройден");
    node("small",box,row.closed?"Итог занятия":[outcome,"Осталось "+clock(remaining(row))].filter(Boolean).join(" · "));
    if(row.closed) {
      node("strong",box,summary(row));
      action(box,"К моему дню",()=>app.open("home"));
    } else {
      const same=matches(row);
      const next=same?fit(doc,prepareSlot(app,row)):row;
      if(next) {
        const name=next.block==="course"?caption(next):caption(next)+" · "+rangeName(next.first,next.last)+" · "+pace(next);
        if(same && row.block==="recital" && Number.isInteger(take?.missedBar) && reason) {
          const bar=take.missedBar;
          action(box,"Разобрать такт "+(bar+1),()=>warmup(row,{...row,first:bar,last:bar}),"primaryButton dayNext");
          action(box,"Повторить целиком",()=>resume(next));
        } else if(same && row.block==="recital" && result.insight?.mode==="wait")
          action(box,"Вернуться к контролю · "+next.tempo+" %",()=>resume(next),"primaryButton dayNext");
        else if(same && paced(next))action(box,"Остаться на "+next.tempo+" % · "+rangeName(next.first,next.last),
          ()=>resume(next),"primaryButton dayNext");
        else action(box,(row.route?.cause==="done"?"По желанию":!same?"Дальше · "+slotTitle(app,next):reason?"Повторить":"Продолжить")+" · "+name,()=>resume(next),"primaryButton dayNext");
      }
      else node("strong",box,"Целиком фраза не поместится. Контроль можно пройти завтра.");
      const controls=node("div",box,"","labButtons");
      if(same && next)tempoControls(controls,app,next,resume,recap.played);
      if(same && !paced(row) && row.route?.failures>=2 && row.block!=="course") {
        action(controls,"Медленно по нотам",()=>warmup(row,row));
        action(controls,"Перенести",()=>closeDay(row));
      }
      if(same && row.block!=="course")app.workshop.offer(controls,row);
      queueControls(controls,app,row,replace);
      action(controls,"Заменить задание",()=>app.open("change"));
      action(controls,"Завершить занятие",()=>closeDay(row));
    }
    box.hidden=false;
  }
  function matches(row) {
    if(row.block==="course")return true;
    if(!doc.arrangement || layoutFor(doc).score!==row.score)return false;
    if(row.project)return app.library.linked()?.id===row.project;
    if(row.example)return row.example===exampleFor(app);
    return !row.route?.ref || eventId(doc.documentId)===row.route.ref;
  }
  async function start(row) {
    if(busy || row.closed || (live && valid() && state.playing && live.row.id===row.id))return;
    const who=scope();
    busy=true;
    try {
      const prior=draft();
      if(prior?.id===row.id && (prior.closed || prior.steps>row.steps || prior.changed>row.changed))return app.open("home");
      if(row.route?.parent && row.route.intent==="restart" && prior?.id!==row.id && prior?.id!==row.route.parent)return app.open("home");
      if(!matches(row))return app.open("home");
      row=prepareSlot(app,app.clock.sync(row));
      const task=fit(doc,row);
      if(!task)return closeDay({...row,deferred:true});
      app.clock.attach(task);
      if(task.block==="recital")app.workshop.recital(task.tempo,task.lead);
      else if(task.block==="course") {
        if(task.style!==learner().style)return app.open("change");
        if(!await app.course.launch(courseExercise(task,task.index)))return;
      } else {
        let weekly=null;
        if(task.block==="week") {
          const plan=app.checkpoints.week();
          if(plan?.id!==task.week || plan.marks[task.index]?.best)return app.open("change");
          weekly=weekTask(plan,task.index,task.lead);
          if(!weekly || !app.checkpoints.focusWeek(plan,task.index,plan.id,task.lead))return app.open("home");
        }
        app.run(weekly??{...task,leadIn:task.lead});
      }
      if(who!==scope())return;
      const saved=saveCursor(routeFor(task,{intent:prior?.id===task.id && prior?.changed===task.changed && task.route?.intent===prior?.route?.intent?"progress":task.route?.intent,origin:task.week?"week":task.block==="course"?"course":task.route?.origin}));
      live={row:saved,song:doc.song,version:doc.version,from:saved.elapsed,who};
      recap=null;
    } finally {busy=false;}
  }
  async function resume(row) {
    const who=scope();
    if(matches(row))return start(row);
    if(busy)return;
    busy=true;
    try {
      if(row.project) {
        try {
          const project=await loadProject(row.project);
          if(who!==scope() || !await app.library.resume(project,true))return;
        } catch(error) {
          if(who!==scope() || !await reopenLocal(row))throw error;
        }
      } else if(row.example && await app.drafts.allowChange() && scope()===who)app.loadExample(row.example);
      else if(row.route?.ref && who===scope())await reopenLocal(row);
      if(who!==scope())return;
      if(matches(row)){busy=false;return start(row);}
      app.notify("Ноты отличаются. Выберите версию, с которой хотите заниматься.");
    } catch {app.notify("Сохранённая пьеса недоступна. Проверьте Tailscale или откройте её на исходном устройстве.");}
    finally {busy=false;}
    if(who===scope())app.open("home");
  }
  async function reopenLocal(row) {
    const who=scope();
    for(const entry of await app.recent.list()) {
      const item=await app.drafts.read(entry.id);
      if(who!==scope())return false;
      if(item && eventId(item.project.documentId)===row.route?.ref && state.currentRecentId!==entry.id) {
        await app.openRecent(entry.id);
        return matches(row);
      }
    }
    return false;
  }
  function recommendation() {
    const saved=draft();
    const line=preparedQueue();
    const profile=learner();
    const choice=planFor(app,profile,minutes(),saved,false,doc.documentId?previous(doc.documentId):null);
    if(line && (!saved || (saved.closed && !saved.route?.promise)) && choice.task.route?.origin!=="choice") {
      const task=enqueue(baseline(profile,line.minutes),line.line);
      return {task,why:"Ваша очередь · "+line.line.length+" пьес. "+(task.block==="phrase"?"Начните с подсказками.":"Проверка без подсказок."),prepared:true};
    }
    return {...choice,task:app.clock.sync(choice.task),prepared:false};
  }
  function pending() {
    const current=draft();
    if(current && doc.arrangement && app.guide.lastChoice()>current.changed && app.guide.current().chosenBy==="manual") {
      return {...planFor(app,learner(),minutes(),current).task,id:current.id};
    }
    if(!current || current.closed && !current.route?.promise) {
      if(!doc.arrangement || doc.song?.exerciseKind)return current;
      const choice=recommendation();
      if(choice.prepared || choice.task.block!=="course")return matches(choice.task)?prepareSlot(app,choice.task):choice.task;
      return current;
    }
    if(!current.closed)return current;
    return {...current.route.promise,id:current.id,closed:false,route:current.route};
  }
  async function quickStart() {
    const saved=draft();
    const first=recommendation();
    if(first.prepared)return activateQueue(first.task);
    if(first.task.block!=="course" || (saved && (!saved.closed || saved.route?.promise))) {
      const {task}=first;
      if(!matches(task) && !task.project && !task.example && !task.route?.ref)return app.open("home");
      return resume(task);
    }
    // The shortcut explicitly names the next course step, even when
    // listening to the built-in preview has added it to Recents.
    const profile=learner(),index=nextLesson(profile);
    if(!index)return app.open("home");
    return resume(course(baseline(profile,minutes()),index));
  }
  function replace(row) {
    const old=draft();
    const prior=old?.closed?old.route?.promise:old;
    if(prior && !row.route?.intent)row=routeFor(row,{intent:"replace",back:plainTask(prior),backRef:old.route?.ref});
    saveCursor(row);
    app.open("home");
  }
  function startLine(plan,length=minutes()) {
    if(draft() && !draft().closed)return app.open("home");
    return activateQueue(beginLine(app,learner(),length,plan,null));
  }
  function activateQueue(row) {
    const prior=draft();
    if(prior && !prior.closed)return app.open("home");
    const back=prior?.closed?prior.route?.promise:prior;
    const saved=saveCursor(back?routeFor(row,{back:plainTask(back),backRef:prior.route?.ref}):row);
    if(preparedQueue())saveDraft(null);
    return resume(saved);
  }
  function warmup(row,from) {
    return resume(routeFor({...row,first:from.first,last:from.last,hand:from.hand,block:"review",mode:"wait",
      lead:false,tempo:Math.max(40,from.target-20),week:null},{back:plainTask(row),intent:"warmup",failures:0}));
  }
  function choose(choice,last,aim,minutesOverride=minutes()) {
    const existing=draft();
    const row=existing && !existing.closed?existing:baseline(learner(),minutesOverride);
    const prior=existing?.closed?existing.route?.promise:existing;
    return routeFor(piece({...row,aim},app,choice,last),{intent:"replace",origin:"choice",back:prior?plainTask(prior):null,backRef:existing?.route?.ref});
  }
  function change(panel) {
    const active=draft();
    const block=node("section",panel,"","studioBlock academyLead");
    node("h3",block,"Заменить задание");
    node("p",block,"Время игры сохранится. Программа недели останется на месте.");
    if(doc.arrangement && !doc.song?.exerciseKind) {
      const choice=app.guide.current().choice;
      for(const [aim,label] of [["piece","Разобрать фразу"],["time","Отработать ритм"],["ear","Послушать и повторить"]]) {
        action(block,label+" · такт "+(choice.anchor+1),()=>replace(choose(choice,undefined,aim)));
      }
      action(block,"Выбрать другую фразу",()=>app.open("bridge"));
    }
    const fresh=baseline(learner(),minutes());
    const step=nextLesson(learner())||8;
    const ex=courseExercise(fresh,step);
    action(block,"Курс · "+ex.title,()=>replace({...fresh,...(active&&!active.closed?{id:active.id,started:active.started,elapsed:active.elapsed,steps:active.steps}:{}),
      block:"course",index:step,mode:ex.mode,hand:ex.side,lead:ex.mode==="practice",last:Math.floor(ex.notes.at(-1).startBeat/4)}));
    if(active)action(block,"Начать заново",()=>replace(startAgain(active,minutes())));
    action(block,"Выбрать пьесу",()=>app.open("bridge"));
    action(block,"Оставить как есть",()=>app.open("home"));
  }
  function render(parent) {
    const panel=node("section",parent,"","dayRoute");
    const area=node("div",panel,"","dayTask");
    const status=node("small",panel,"","diaryStatus");
    let review=null,skipReview=false,loading=true;
    const refreshReview=state=>{review=state;draw();};
    let touched=false,player=null,others=[],ordinary=false;
    function actions(row){
      const durations=node("div",area,"","timeOptions");
      durations.setAttribute("role","group");durations.setAttribute("aria-label","Длительность занятия");
      for(const n of [5,10,20])action(durations,n+" мин",()=>{
        resize(n);draw();area.querySelector(".timeOptions [aria-pressed=true]")?.focus({preventScroll:true});
      }).setAttribute("aria-pressed",String(n===row.minutes));
    }
    function draw() {
      player?.stop();
      area.replaceChildren();
      if(loading){node("small",area,"Открываем занятие…").setAttribute("role","status");return;}
      const last=draft();
      const {task,why,prepared}=recommendation();
      const active=task.id===last?.id && !last?.closed;
      if(!ordinary&&!skipReview&&!active&&!prepared&&!last?.route?.promise&&review&&
        showReview(area,app,review,task,others,actions,()=>{skipReview=true;draw();},refreshReview))return;
      if(!ordinary&&!active&&!prepared&&!last?.route?.promise&&doc.song&&studioStart(area,app,task.minutes,others)){
        actions(task);
        const opts=node("div",area,"","dayActions");
        action(opts,"Заменить шаг",()=>{ordinary=true;draw();});
        action(opts,"Выбрать пьесу",()=>app.open("shelf"));
        return;
      }
      const same=matches(task);
      const pick=same?fit(doc,prepareSlot(app,task)):task;
      const row=pick??task;
      const title=row.block==="course"?null:same?doc.song.title:findExample(row.example)?.title??slotTitle(app,row);
      if(last?.closed && dayKey(new Date(last.changed))===today())node("p",area,summary(last),"daySummary");
      node("small",area,caption(row),"academyKicker");
      node("strong",area,[title,hands[row.hand],rangeName(row.first,row.last),pace(row)].filter(Boolean).join(" · "));
      node("p",area,!same && prepared?why+" Проверим доступность пьесы при старте.":!same?"Откройте сохранённую версию или продолжите на исходном устройстве. Если вы изменили ноты, начните с текущей версии.":
        !pick?"Полная фраза не помещается в оставшееся время. Завершите занятие или измените длительность.":
        (row.deferred?"На контроль не хватит времени. Повторите один такт без зачёта.":why)+" По нотам "+clock(duration(doc,row))+
        (row.lead?" с отсчётом":"")+(row.mode==="wait"?" · в своём темпе":""));
      const name=active||app.clock.active()?"Продолжить · осталось "+clock(remaining(row)):last?.route?.promise?"Продолжить · "+rangeName(row.first,row.last):"Начать "+row.minutes+" минут";
      const go=action(area,prepared?"Начать очередь · "+row.minutes+" мин":same?pick?name:"Закончить и перенести":row.project?"Открыть сохранённую версию":row.example?"Открыть встроенный пример":row.route?.ref && row.route?.ref!==eventId(doc.documentId)?"Найти на устройстве":"Открыть мои пьесы",()=>{
        if(!same && !row.project && !row.example && (!row.route?.ref || row.route.ref===eventId(doc.documentId)))return app.open("shelf");
        if(prepared)return activateQueue(task);
        if(!pick)return closeDay({...row,deferred:true});
        return resume(row);
      },"primaryButton dayStart");
      go.disabled=busy;
      actions(row);
      if(!active&&!prepared&&row.block!=="course"&&row.mode!=="wait"&&duration(doc,row)*2<=remaining(row))
        node("small",area,"С повтором · "+clock(duration(doc,row)*2),"repeatTime");
      const controls=node("div",area,"","dayActions");
      if(same && pick && !prepared)tempoControls(controls,app,row,resume);
      if(same && row.block!=="course")offerRecall(app,controls,row);
      if(!same && row.route?.line?.length)node("small",area,"Без сети можно поставить первой доступную пьесу. Место в очереди сохранится.");
      if(alternatives().length) {
        node("strong",area,"Есть другое продолжение. Выберите занятие.");
        action(area,"Оставить · "+choiceLabel(app,row),()=>replace(routeFor(row,{intent:"select"})));
        for(const item of alternatives()) {
          const other={...item.cursor,route:item.route};
          action(area,"Вернуться · "+choiceLabel(app,other)+" · "+clock(other.elapsed),()=>{
            const selected=other.id===last.id?{...other,changed:last.changed,elapsed:Math.max(last.elapsed,other.elapsed)}:other;
            replace(routeFor(selected,{intent:"select"}));
          });
        }
      }
      if(prepared)action(controls,"Изменить очередь",()=>app.open("repertoire"));
      else queueControls(controls,app,row,replace);
      const prior=row.route?.previous;
      if(same && prior && !row.route?.back && prior.last<row.first && !row.deferred)
        action(controls,"Сначала повторить "+(prior.first+1)+"–"+(prior.last+1),()=>warmup(row,prior));
      if(row.route?.back && !row.deferred && !paced(row)) {
        const back=row.route.back;
        action(controls,"Вернуться · "+(back.block==="course"?caption(back):rangeName(back.first,back.last)),()=>{
          const restored={...back,id:row.id,started:row.started,changed:row.changed,closed:false,steps:row.steps,elapsed:row.elapsed,minutes:row.minutes};
          replace(routeFor(restored,{intent:"replace",ref:row.route.backRef??row.route.ref}));
        });
      }
      if(same && ["phrase","ear","review"].includes(row.block)) {
        const {start,end}=bounds(doc,row);
        player=preview(app,controls,"Послушать фразу",()=>({notes:doc.onsetsIn(start,end,row.hand),first:start,last:end,tempo:row.tempo}));
      }
      if(same && !["week","course","recital"].includes(row.block) && row.route?.cause!=="done") {
        const full=routeFor({...row,block:"recital",mode:"practice",first:0,last:doc.barCount()-1,lead:true,hand:"both",
          tempo:row.target,week:null,deferred:false},{join:false,previous:null,back:null,failures:0,intent:"replace"});
        const time=duration(doc,full);
        if(time<=remaining(full) && (!full.route.until || time<=full.route.until-full.elapsed))
          action(controls,"Проверить целиком · "+clock(time)+" с отсчётом",()=>prepared?activateQueue(full):resume(full));
        else {
          node("small",area,"Для контроля целиком нужно "+clock(time)+" с отсчётом.");
          const longer=durations.find(n=>n>row.minutes && n*60>=row.elapsed+time);
          if(longer)action(controls,"Продлить до "+longer+" мин и сыграть целиком",()=>{
            const extended=routeFor({...full,minutes:longer},full.route.until?{until:row.elapsed+time}:{});
            return prepared?activateQueue(extended):resume(extended);
          });
        }
      }
      if(!same && doc.arrangement && !doc.song?.exerciseKind)action(controls,"Работать с текущей версией",()=>app.open("bridge"));
      const lengths=node("div",area,"","labButtons dayLengths");
      lengths.hidden=true;
      const shorter=action(controls,"Сегодня меньше времени",()=>{lengths.hidden=!lengths.hidden;shorter.setAttribute("aria-expanded",String(!lengths.hidden));});
      for(const n of durations)action(lengths,n+" мин",()=>{resize(n);draw();}).setAttribute("aria-pressed",String(n===row.minutes));
      action(controls,"Заменить",()=>app.open("change"));
      action(controls,"Свободная игра",()=>{clear();app.prepare();});
      if(active)action(controls,"Завершить",()=>closeDay(task));
    }
    const checkProgramme=()=>void loadReview(area,value=>{if(!touched)refreshReview(value);},()=>{if(loading){loading=false;draw();}});
    checkProgramme();
    window.addEventListener("online",checkProgramme);
    app.disposeWithPanel(()=>window.removeEventListener("online",checkProgramme));
    if(doc.song)otherReviews(app,area,list=>{
      if(!touched&&JSON.stringify(others)!==JSON.stringify(list)){others=list;draw();}
    });
    let snapshot="";
    area.addEventListener("click",()=>{touched=true;},{capture:true});
    watchDiary(app,()=>{
      status.textContent=diaryStatus();
      const key=JSON.stringify([draft(),learner(),alternatives()]);
      if(snapshot!==key && !touched){snapshot=key;draw();}
    });
    app.disposeWithPanel(()=>player?.stop());
    app.disposeWithPanel(watchQueue(()=>{if(!touched && area.isConnected)draw();}));
    void syncQueue();
    void syncDiary();
    return ()=>{if(!touched && area.isConnected)draw();};
  }
  return {render,change,attachBridge,minutes,resize,start,startLine,pending,quickStart,choose,replace,record,score,pause,outcome,clear,
    finishClock(){const row=draft();if(!row||row.closed||row.id!==app.clock.active()?.cursor)return false;closeDay(row);return true;},
    retryReason:result=>recap?.result===result?recap.reason:"",
    grade:()=>valid() && !live.bridge?{goalTempo:live.row.target,
      ...(live.row.block==="control"?{dailyControl:true}:paced(live.row)?{paced:true}:{})}:{},
    hide(){box.hidden=true;}};
}
