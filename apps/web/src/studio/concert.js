import {table} from "./storage.js";
import {scope} from "./import-cache.js";
import {loadProject} from "../project-store.js";
import {projectDocument,replay} from "./edition-merge.js";
import {variantId,setBook,saveBook} from "./piano-book.js";
import {node,action} from "./elements.js";
import {perform,stageScore} from "./stage-play.js";
import {layoutFor} from "./lesson-path.js";
import {durationText,left} from "./practice-clock.js";
import {programmeLibrary,blank,switchTo} from "./programme-library.js";
import {completionTime,historyOf,stepsOf,reference,pieceKey,size,order} from "./programme-events.js";
import {phrasePlayer} from "./phrase-audio.js";
import {followUp} from "./recital-week.js";
import {reviewQueue,report} from "./concert-review.js";
import {keyboardChoice,playable} from "./stage-keys.js";
import {helpTargets,withHints} from "./concert-help.js";
import {describeMap,mapOption,pinMap,updatePiece} from "./concert-map.js";
import {mergeFragments,makeEvent,forItem} from "./fragment-events.js";
import {legacyProgress,barClip,sections} from "./keyboard-route.js";
import {keyboardJourney} from "./fragment-trainer.js";
import {pins} from "./offline.js";

import {playedSince,withSeams} from "./fragment-week.js";
const local=table("concert-21");
const total=line=>Math.ceil(line.reduce((s,row)=>s+row.score.seconds+2.4,0));
const label=row=>row.title+" · "+row.score.tempo+" % · "+(row.score.reading?"с нотами":"наизусть");
const identity=line=>JSON.stringify(line.map(reference));

export function freezePiece(doc,book,id,tempo,reading,remote,useMap=true){
  const plan=book?.practice20;
  let notes=doc.allNotes(),edition=layoutFor(doc).score;
  if(plan?.goal?.chosen){
    const variant=variantId(book,doc.song.analysis?.astra);
    const saved=book.variants?.find(v=>v.id===variant);
    if(!saved||!plan.edition||book.source!==edition)throw Error("Сохраните текущую редакцию в «Моей пьесе».");
    notes=replay(doc,book,saved).notes;
    tempo=book.config.tempo;reading=plan.goal.reading;edition=plan.edition;
  }
  const score=stageScore(doc,notes,tempo,reading,plan?.goal?.chosen?plan.goal.entries:[]);
  edition=pinMap(score,edition,book,doc.barCount(),useMap);
  return {title:doc.song.title,docId:id,remote:remote||null,edition,score};
}
function valid(line){
  return Array.isArray(line)&&line.length>0&&line.length<=3&&line.every(t=>t?.docId&&t.edition&&
    t.score?.notes?.length&&t.score.seconds>0&&t.score.tempo>=40&&t.score.tempo<=120);
}
function syncDetails(app,refs,history,state){
  const book=app.doc.provenance?.piano17;
  if(!book||!app.library.linked())return false;
  const program={refs,history,steps:state.steps,programId:state.programId,name:state.name,at:Date.now()};
  setBook(app.doc,{...book,practice20:{...book.practice20,program}});
  return saveBook(app);
}
async function recover(app,ref,owner,available){
  const current=app.doc.documentId===ref.docId;
  const pinned=available.find(r=>r.owner===owner&&r.project?.documentId===ref.docId)?.project;
  const source=current?null:pinned??(ref.remote&&navigator.onLine?await loadProject(ref.remote):null);
  if(owner!==scope()||!current&&(!source||source.documentId!==ref.docId))throw Error("Пьеса недоступна · "+ref.title);
  const doc=current?app.doc:projectDocument(source);
  const book=(current?doc:source).provenance?.piano17;
  const row=freezePiece(doc,book,ref.docId,ref.tempo,ref.reading,ref.remote,ref.edition);
  if(pieceKey(reference(row))!==pieceKey(ref))throw Error("Редакция изменилась · "+ref.title+". Выберите её заново.");
  return row;
}

export function concertPanel(parent,app,open=false){
  const owner=scope(),id="concert:"+owner;
  const section=node("details",parent,"","concert21");
  const toggle=node("summary",section,"Генеральная репетиция");
  toggle.onclick=e=>{if(section.classList.contains("onStage"))e.preventDefault();};
  const body=node("div",section,"","concertBody");
  const message=node("small",section);message.setAttribute("role","status");
  const active=()=>section.isConnected&&owner===scope();
  const samples=new Map();
  const intent=app.repairIntent?.owner===owner?app.repairIntent:null;
  app.repairIntent=null;
  let previousItem=null;
  /** @type {any} */
  let routeOpen=intent?.fragment?{id:intent.fragment,fromDay:true,launch:true,full:!!intent.full,exercise:intent.exercise,range:intent.range,tempo:intent.tempo}:null;
  let state,writing=false,lastStatus="",request=intent?.code??null,autoplay=!!intent;
  app.disposeWithPanel(()=>samples.clear());
  const listen=phrasePlayer(app);
  async function prepare(refs){
    const available=await pins.list();
    const list=[];
    for(const ref of refs){
      const cached=[...(state.line??[]),...(state.frozen??[])].find(p=>pieceKey(reference(p))===pieceKey(ref));
      list.push(cached??await recover(app,ref,owner,available));
    }
    if(!valid(list)||owner!==scope())throw Error("Проверьте сохранённые партии.");
    return list;
  }
  const library=programmeLibrary(app,()=>active()&&!section.classList.contains("onStage"),()=>state,store,prepare,message);
  const ports=()=>{if(active()&&state&&section.open&&!section.classList.contains("onStage"))draw();};
  window.addEventListener("piano:ports",ports);
  app.disposeWithPanel(()=>window.removeEventListener("piano:ports",ports));
  if(app.library.linked())app.disposeWithPanel(app.library.watch(text=>{lastStatus=text;}));
  const error=e=>{if(active())message.textContent=e.message||"Проверьте свободное место на устройстве.";};
  async function store(next,callback=null,change=true){
    if(owner!==scope()||writing){if(active())app.notify("Сохранение ещё не завершено. Повторите действие.");return false;}
    if(change&&next.linked&&!next.run)next={...next,dirty:true};
    if(next.programId===state?.programId){
      const keep=new Set(next.history.flatMap(h=>h.rows.map(r=>pieceKey(r.ref))));
      const saved=new Map();
      for(const p of [...(state.frozen??[]),...state.line]){
        const key=pieceKey(reference(p));
        if(keep.has(key)&&!next.line.some(row=>pieceKey(reference(row))===key))saved.set(key,p);
      }
      next={...next,frozen:[...saved.values()]};
    }
    writing=true;
    try{
      await local.change(id,current=>{
        if(owner!==scope())return;
        if(current?.programId===next.programId){
          const history=historyOf(next.history,current.history),steps=stepsOf(next.steps,current.steps);
          const concurrent=history.length>next.history.length||steps.length>(next.steps?.length??0);
          next={...next,history,steps,fragments:mergeFragments(current.fragments,next.fragments),dirty:next.dirty||concurrent&&current.dirty};
        }
        return {...next,id};
      },true);
      const prior=state;
      state=await local.get(id);
      if(!active())return;
      // A server acknowledgement must not interrupt a hint, restart the
      // countdown or close a comparison that is already playing.
      const quietAck=!change&&prior?.dirty&&!state.dirty&&!state.conflict&&
        prior.programId===state.programId&&prior.history.length===state.history.length&&
        prior.steps?.length===state.steps?.length&&(prior.fragments?.length??0)===(state.fragments?.length??0)&&
        body.querySelector(".reviewNeedsHelp,.keyboardJourney[open]");
      if(callback)callback();
      else if(quietAck){
        const title=body.querySelector(".programList>summary");
        if(title)title.textContent=state.name+" · в библиотеке";
        body.querySelector(".pendingProgramme")?.remove();
        for(const label of body.querySelectorAll(".fragmentSync"))label.textContent=fragmentTools.hint();
        message.textContent="";
      }else if(!section.classList.contains("onStage"))draw();
      return true;
    }catch{
      error(Error("Не удалось сохранить программу. Освободите место и повторите."));
      if(active()){
        body.querySelector(".retryConcert")?.remove();
        action(body,"Повторить сохранение",()=>store(next,callback,change),"retryConcert").focus();
      }
    }
    finally{writing=false;if(active()&&state?.dirty&&!state.run&&change)void library.sync();}
  }
  function home(){
    const old=state.others?.find(p=>p.programId===intent?.previous);
    if(old)void store(switchTo(state,old),()=>app.open("home"),false);
    else app.open("home");
  }
  const fragmentTools={practice,whole,home,listen,barClip,get:()=>state,
    hint:()=>!state.linked?"На этом устройстве. Для переноса сохраните программу в библиотеке.":
      state.dirty?"На устройстве · ожидает отправки":"Позиция и итоги в профиле. Дубли только на устройстве.",
    checks:()=>followUp(state),
    checked:(item,at)=>playedSince(state,item,at),
    write:async event=>{
      if(!active())return false;
      const ok=await store({...state,fragments:mergeFragments(state.fragments,[event])},()=>{
        if(state.dirty){
          const title=body.querySelector(".programList>summary");
          if(title)title.textContent=state.name+" · ожидает отправки";
        }
      });
      return !!ok;
    },
    restore:feedback=>{
      if(!active())return;
      routeOpen={...feedback,fromDay:!!intent};draw();
      // A callback arriving while the stage is playing cannot update the
      // sheet. Resume the pending outbox even when the take was stopped.
      if(state.dirty)void library.sync();
    },
    protect:(item,first,last,start)=>{
      const options=reviewQueue(state,Infinity);
      const pending=helpTargets(state,options,reviewQueue,followUp(state),Infinity)(reference(item),first,last);
      if(!pending.length){start();return;}
      void store(withHints(state,pending),start);
    }
  };
  function draw(){
    if(!active())return;
    listen.stop();
    const {line,history,run}=state;
    body.replaceChildren();message.textContent="";
    const appReady=navigator.serviceWorker?.controller;
    if(run&&valid(line)){
      node("strong",body,"В программе · "+(run.index+1)+" из "+line.length);
      node("p",body,label(line[run.index]));
      if(run.interrupted)node("small",body,"Прервано · "+run.interrupted+" · завершено "+run.rows.length);
      const next=line[run.index];
      keyboardChoice(body,next.score,app,keys=>setKeys(run.index,keys),separate);
      action(body,"Продолжить прогон",()=>start(run),"primaryButton").disabled=!playable(next.score,app);
      action(body,"Завершить программу",()=>finish(run.rows));
      return;
    }
    library.render(body);
    node("small",body,"До трёх пьес. Оценки появятся в конце. Для сравнения нажатия хранятся в памяти до закрытия окна. Сохраняется только итог.");
    if(line.length){
      for(const [i,item] of line.entries()){
        const slot=node("div",body,"","concertItem");
        node("strong",slot,(i+1)+". "+label(item));
        node("small",slot,"Готово · "+Math.ceil(size(item)/1024)+" КиБ");
        const undo=previousItem?.programId===state.programId&&previousItem.current===pieceKey(reference(item))?()=>{
          const restored=previousItem.piece;
          previousItem=null;
          void store({...state,line:line.map((v,j)=>j===i?restored:v)});
        }:null;
        describeMap(slot,item,undo);
        keyboardChoice(slot,item.score,app,keys=>setKeys(i,keys),separate);
        keyboardJourney(slot,item,app,fragmentTools,routeOpen);
        const buttons=node("div",slot,"","pianoButtons");
        if(i)action(buttons,"Выше",()=>{
          const arr=line.slice();arr.splice(i-1,0,...arr.splice(i,1));void store({...state,line:arr});
        }).setAttribute("aria-label","Выше · "+item.title);
        action(buttons,"Убрать",()=>store({...state,line:line.filter((_,k)=>k!==i)})).setAttribute("aria-label","Убрать · "+item.title);
      }
      const ready=valid(line);
      if(!ready)node("p",body,"Обновите отсутствующие партии перед запуском.");
      node("small",body,(ready?"Партии сохранены · "+durationText(total(line)):"Проверьте ноты")+
        " · "+Math.ceil(size(line)/1024)+" КиБ · "+(appReady?"на этом устройстве":"запуск без сети пока не подтверждён"));
      const clock=app.clock.active();
      const budget=clock?left(clock):(app.day.minutes()||10)*60;
      const longer=total(line)>budget;
      if(longer)node("small",body,"Нужно больше времени, чем осталось в занятии. Можно начать отдельный прогон.");
      const launch=action(body,longer?"Сыграть вне занятия":"Начать прогон",async()=>{
        if(!active())return;
        launch.disabled=true;
        try{
          const saved=await local.get(id);
          if(!valid(saved?.line)||identity(line)!==identity(saved.line))throw Error("Состав изменён. Откройте программу заново.");
          if(!line.every(p=>playable(p.score,app)))throw Error("Проверьте доступные клавиши.");
          samples.clear();
          const run={id:crypto.randomUUID(),index:0,rows:[],separate:longer};
          await store({...state,run},()=>start(run));
        }catch(e){error(e);}finally{launch.disabled=false;}
      },"primaryButton");
      launch.disabled=!ready||!line.every(p=>playable(p.score,app));
    }
    const book=app.doc.provenance?.piano17,plan=book?.practice20;
    const hasGoal=plan?.goal?.chosen;
    if(app.doc.song&&app.doc.arrangement){
      const opts=node("div",body,"","concertItem");
      node("strong",opts,app.doc.song.title);
      const tempo=/** @type {HTMLInputElement} */(node("input",node("label",opts,"Темп прогона, %")));
      tempo.type="number";tempo.min="40";tempo.max="120";tempo.value=String(hasGoal?book.config.tempo:app.state.tempoPercent);
      const reading=/** @type {HTMLInputElement} */(node("input",node("label",opts,"С нотами")));
      reading.type="checkbox";reading.checked=hasGoal?plan.goal.reading:true;
      tempo.disabled=reading.disabled=!!hasGoal;
      const pos=line.findIndex(t=>t.docId===app.doc.documentId);
      const freeze=useMap=>freezePiece(app.doc,book,app.doc.documentId,tempo.valueAsNumber,reading.checked,app.library.linked()?.id,useMap);
      const map=mapOption(opts,app.doc,book,line[pos],freeze);
      const add=action(opts,pos<0?"Добавить текущую пьесу в программу":"Обновить партию для прогона",()=>{
        if(!tempo.reportValidity()||!tempo.value)return;
        try{
          const item=freeze(!!map?.checked);
          if(pos>=0)previousItem={programId:state.programId,current:pieceKey(reference(item)),piece:line[pos]};
          void store(updatePiece(state,pos,item));
        }catch(e){error(e);}
      });
      add.disabled=line.length>=3&&pos<0;
    }
    if(book&&app.library.linked()&&line.length){
      const save=action(body,"Сохранить порядок с пьесой",async()=>{
        if(!active())return;
        if(await syncDetails(app,line.map(reference),history,state))message.textContent="Порядок и итоги переданы в очередь. Нажатия остаются здесь.";
        else error(Error("Проверьте сохранение пьесы."));
      });
      save.disabled=line.some(t=>!t.remote);
      if(save.disabled)node("small",body,"Для переноса сохраните все пьесы в библиотеке и обновите партии.");
    }
    const saved=plan?.program;
    if(Array.isArray(saved?.refs)&&saved.refs.length&&saved.refs.length<=3&&saved.refs.every(t=>t?.docId&&t?.edition)){
      node("small",body,"С пьесой · "+saved.refs.map(t=>t.title).join(" → "));
      for(const ref of saved.refs){
        const same=line.some(t=>t.docId===ref.docId&&t.edition===ref.edition&&t.score.tempo===ref.tempo&&t.score.reading===ref.reading);
        node("small",body,ref.title+" · "+(same?"готово на устройстве":"нужно подготовить"));
      }
      async function use(refs){
        message.textContent="Проверка редакций…";
        try{
          const list=await prepare(refs);
          if(!active())return;
          const same=!state.linked||order(line.map(reference))===order(refs);
          if(!same)throw Error("Откройте новую программу, чтобы сохранить местный порядок.");
          await store({...state,line:list,history:historyOf(state.history,saved.history),steps:stepsOf(state.steps,saved.steps)});
        }catch(e){error(e);}
      }
      action(body,"Подготовить сохранённую программу",()=>use(saved.refs));
      if(saved.other)action(body,"Другой порядок · "+saved.other.map(r=>r.title).join(" → "),()=>use(saved.other));
    }
    if(state.dirty)node("small",body,"Ожидает синхронизации · итоги сохранены на устройстве","pendingProgramme");
    if(lastStatus)node("small",body,lastStatus);
    action(body,"Проверить звук и MIDI",()=>app.open("device"));
    const direct=autoplay&&intent?.programId===state.programId&&intent.owner===owner;
    autoplay=false;
    report(body,state,app,{listen,practice,back,left,changed,samples,direct,whole,returnToDay:!!intent,
      wholeIntent:direct&&intent?.whole,
      home,
      recover:(item,bar,hand,backBar)=>{routeOpen={id:pieceKey(reference(item)),bar,hand,backBar,launch:true};draw();},
      schedule:(item,date)=>{
        const rows=forItem(state.fragments,item);
        const part=sections(item.score)[0];
        if(part){
          const event=makeEvent(item,rows,part,"book",0,item.score.tempo,false,date);
          return store({...state,fragments:mergeFragments(state.fragments,[event])});
        }
      },
      book:(id,date)=>store({...state,bookings:{...state.bookings,[id]:date}},()=>back(request)),
      protect:(pending,done)=>store(withHints(state,pending),()=>done(state.steps)),
      save:(steps,code,after=null)=>{
      return store({...state,steps},after?()=>{
        if(state.linked){
          const title=body.querySelector(".programList>summary");
          if(title)title.textContent=state.name+" · ожидает отправки";
          message.textContent="Ожидает синхронизации";
        }
        after();
      }:()=>back(code));
    }},request);
  }
  function whole(piece,taskId){
    if(!active()||state.run||!playable(piece.score,app)||writing)return;
    const begin=()=>{
      const runId=crypto.randomUUID();
      request=taskId;
      listen.stop();body.replaceChildren();section.classList.add("onStage");
      const budget=app.clock.active()?left(app.clock.active()):(app.day.minutes()||10)*60;
      perform(body,app,piece.score,piece.title+" · полное исполнение",result=>{
        section.classList.remove("onStage");
        if(!active())return;
        if(result.status==="stopped"){back(taskId);return;}
        const row={...result,title:piece.title,ref:reference(piece)};
        const run={id:runId,at:completionTime(state),line:identity([piece]),rows:[row]};
        const bookings={...state.bookings};
        if(result.status==="full")delete bookings[taskId];
        void store({...state,bookings,fragments:withSeams(state,run),history:historyOf([run],state.history)},()=>back(taskId));
      },piece.score.seconds+2.4<=budget,take=>samples.set(runId+"/0",take));
    };
    if(!changed(piece)){begin();return;}
    const pane=body.querySelector(taskId==="parts"?".sectionRoute":".wholeWeek");
    if(!pane||pane.querySelector(".reviewEdition"))return;
    const choice=node("div",pane,"","pianoButtons reviewEdition");
    node("small",choice,"Редакция изменилась. Для сравнения нужна сохранённая партия.");
    action(choice,"Сыграть закреплённую редакцию",begin).focus();
    action(choice,"Остаться в итогах",()=>back(taskId));
  }
  function setKeys(i,keys){
    void store({...state,line:state.line.map((p,k)=>k===i?{...p,score:{...p.score,keys}}:p)},null,false);
  }
  function changed(piece){
    if(state.line.some(p=>p.docId===piece.docId&&p.edition!==piece.edition))return true;
    if(app.doc.documentId!==piece.docId)return false;
    try{
      const current=freezePiece(app.doc,app.doc.provenance?.piano17,piece.docId,piece.score.tempo,piece.score.reading,piece.remote,piece.edition);
      return pieceKey(reference(current))!==pieceKey(reference(piece));
    }catch{return true;}
  }
  function back(code=null){
    if(!active())return;
    request=code;routeOpen=null;draw();
    const target=/** @type {HTMLElement} */(body.querySelector(".concertReport"));
    target?.focus({preventScroll:true});
    (target?.querySelector(".repairChoice")??target)?.scrollIntoView({block:"center"});
  }
  function separate(score){
    practice(score,"Разбор фрагмента · без оценки",()=>draw());
  }
  function practice(score,title,finish,capture=null){
    if(!active())return;
    listen.stop();body.replaceChildren();section.classList.add("onStage");
    perform(body,app,score,title,result=>{
      section.classList.remove("onStage");
      if(active())finish(result);
    },true,capture);
  }
  function finish(rows){
    if(owner!==scope())return;
    const run={id:state.run?.id??crypto.randomUUID(),line:identity(state.line),at:completionTime(state),rows};
    const history=rows.length?historyOf([run],state.history):state.history;
    void store({...state,run:null,history,fragments:withSeams(state,run)},()=>back());
  }
  function start(run){
    if(!active())return;
    const item=state.line[run.index];
    if(!playable(item.score,app)){draw();return;}
    listen.stop();
    body.replaceChildren();
    section.classList.add("onStage");
    const heading=document.getElementById("studioTitle");
    heading.textContent=item.title;
    perform(body,app,item.score,(run.index+1)+" / "+state.line.length+" · "+item.title,result=>{
      section.classList.remove("onStage");
      if(owner!==scope())return;
      if(active())heading.textContent="Генеральная репетиция";
      if(result.status==="stopped"&&result.stopReason!=="Остановлено"){
        void store({...state,run:{...run,interrupted:result.stopReason}},null,false);
        return;
      }
      const rows=[...run.rows,{title:item.title,ref:reference(item),...result}];
      const index=run.index+1;
      if(index>=state.line.length){finish(rows);return;}
      void store({...state,run:{...run,rows,index,interrupted:null}});
    },!run.separate,take=>samples.set(run.id+"/"+run.index,take));
  }
  async function load(){
    try{
      const saved=await local.get(id);
      state=await legacyProgress({...blank(),...saved},owner);
      if(!active())return;
      if(autoplay&&intent&&!state.run&&intent.programId!==state.programId){
        const program=state.others?.find(p=>p.programId===intent.programId&&!p.conflict);
        if(program)state={...switchTo(state,program),id};
      }
      draw();void library.sync(true);
    }catch{error(Error("Для программы требуется доступ к локальной памяти браузера."));}
  }
  section.ontoggle=()=>{if(section.open&&!section.classList.contains("onStage"))void load();};
  if(open){section.open=true;requestAnimationFrame(()=>section.scrollIntoView({block:"start"}));}
}
