import {table} from "./storage.js";
import {scope} from "./import-cache.js";
import {loadProject} from "../project-store.js";
import {projectDocument,replay} from "./edition-merge.js";
import {variantId,setBook,saveBook} from "./piano-book.js";
import {node,action} from "./elements.js";
import {perform,stageScore} from "./stage-play.js";
import {layoutFor} from "./lesson-path.js";
import {durationText,left} from "./practice-clock.js";
import {pins} from "./offline.js";

const local=table("concert-21");
const size=obj=>new Blob([JSON.stringify(obj)]).size;
const total=line=>Math.ceil(line.reduce((s,row)=>s+row.score.seconds+2.4,0));
const label=row=>row.title+" · "+row.score.tempo+" % · "+(row.score.reading?"с нотами":"наизусть");
const reference=({title,remote,docId,edition,score})=>({title,remote,docId,edition,
  tempo:score.tempo,reading:score.reading});
const identity=line=>JSON.stringify(line.map(reference));

export function freezePiece(doc,book,id,tempo,reading,remote){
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
  return {title:doc.song.title,docId:id,remote:remote||null,edition,score};
}
function valid(line){
  return Array.isArray(line)&&line.length>0&&line.length<=3&&line.every(t=>t?.docId&&t.edition&&
    t.score?.notes?.length&&t.score.seconds>0&&t.score.tempo>=40&&t.score.tempo<=120);
}
function report(panel,history){
  if(!history?.length)return;
  const [now,prior]=history;
  const block=node("section",panel,"","concertReport");
  node("strong",block,"Итоги программы");
  for(const [i,row] of now.rows.entries()){
    const before=prior?.line===now.line?prior.rows[i]:null;
    const diff=before?.complete&&row.complete?row.accuracy-before.accuracy:null;
    node("small",block,(i+1)+". "+row.title+" · "+(row.complete?
      row.hits+"/"+row.expected+" · точность "+row.accuracy+" %"+(row.rhythm==null?"":" · ритм "+row.rhythm+" %")+
      (diff==null?"":" · "+(diff>0?"+":"")+diff+" п. п. к прошлому прогону"):
      "Прервано · без оценки"));
  }
  const main=now.rows.find(r=>r.complete&&r.bar!=null)??now.rows.find(r=>r.complete&&r.reason!=="Уверенный проход");
  if(main)node("p",block,"Вернуться к фрагменту · "+main.title+(main.bar!=null?" · такт "+(main.bar+1):"")+" · "+main.reason);
}
function syncDetails(app,refs,history){
  const book=app.doc.provenance?.piano17;
  if(!book||!app.library.linked())return false;
  const program={refs,history,at:Date.now()};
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
  const row=freezePiece(doc,book,ref.docId,ref.tempo,ref.reading,ref.remote);
  if(row.edition!==ref.edition)throw Error("Редакция изменилась · "+ref.title+". Выберите её заново.");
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
  let state,writing=false,lastStatus="";
  if(app.library.linked())app.disposeWithPanel(app.library.watch(text=>{lastStatus=text;}));
  const error=e=>{if(active())message.textContent=e.message||"Проверьте свободное место на устройстве.";};
  async function store(next,callback=null){
    if(!active()||writing)return;
    writing=true;
    try{
      await local.put({...next,id});
      state=await local.get(id);
      if(!active())return;
      if(callback)callback();else draw();
    }catch{error(Error("Не удалось сохранить программу. Освободите место и повторите."));}
    finally{writing=false;}
  }
  function draw(){
    if(!active())return;
    const {line,history,run}=state;
    body.replaceChildren();message.textContent="";
    const appReady=navigator.serviceWorker?.controller;
    if(run&&valid(line)){
      node("strong",body,"В программе · "+(run.index+1)+" из "+line.length);
      node("p",body,label(line[run.index]));
      action(body,"Продолжить прогон",()=>start(run),"primaryButton");
      action(body,"Завершить программу",()=>finish(run.rows));
      return;
    }
    node("small",body,"До трёх пьес. Оценки появятся в конце. Записывается только итог, без звука и нажатий.");
    if(line.length){
      for(const [i,item] of line.entries()){
        const slot=node("div",body,"","concertItem");
        node("strong",slot,(i+1)+". "+label(item));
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
          const run={index:0,rows:[],separate:longer};
          await store({...state,run},()=>start(run));
        }catch(e){error(e);}finally{launch.disabled=false;}
      },"primaryButton");
      launch.disabled=!ready;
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
      const add=action(opts,pos<0?"Добавить текущую пьесу в программу":"Обновить партию для прогона",()=>{
        if(!tempo.reportValidity()||!tempo.value)return;
        try{
          const item=freezePiece(app.doc,book,app.doc.documentId,tempo.valueAsNumber,reading.checked,app.library.linked()?.id);
          const list=line.slice();list[pos<0?line.length:pos]=item;
          void store({...state,line:list});
        }catch(e){error(e);}
      });
      add.disabled=line.length>=3&&pos<0;
    }
    if(book&&app.library.linked()&&line.length){
      const save=action(body,"Сохранить порядок с пьесой",async()=>{
        if(!active())return;
        if(await syncDetails(app,line.map(reference),history))message.textContent="Порядок и итоги переданы в очередь. Нажатия остаются здесь.";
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
      action(body,"Подготовить сохранённую программу",async()=>{
        message.textContent="Проверка редакций…";
        try{
          const available=await pins.list();
          const list=[];
          for(const ref of saved.refs)list.push(await recover(app,ref,owner,available));
          if(!active())return;
          if(valid(list))await store({...state,line:list,history:saved.history??[]});
        }catch(e){error(e);}
      });
    }
    if(lastStatus)node("small",body,lastStatus);
    action(body,"Проверить звук и MIDI",()=>app.open("device"));
    report(body,history);
  }
  function finish(rows){
    if(!active())return;
    const history=rows.length?[{line:identity(state.line),at:Date.now(),rows},...state.history].slice(0,6):state.history;
    void store({...state,run:null,history},()=>{draw();body.querySelector(".concertReport")?.scrollIntoView({block:"center"});});
  }
  function start(run){
    if(!active())return;
    const item=state.line[run.index];
    body.replaceChildren();
    section.classList.add("onStage");
    const heading=document.getElementById("studioTitle");
    heading.textContent=item.title;
    perform(body,app,item.score,(run.index+1)+" / "+state.line.length+" · "+item.title,result=>{
      section.classList.remove("onStage");
      if(!active())return;
      heading.textContent="Генеральная репетиция";
      const rows=[...run.rows,{title:item.title,...result}];
      const index=run.index+1;
      if(index>=state.line.length){finish(rows);return;}
      void store({...state,run:{...run,rows,index}});
    },!run.separate);
  }
  async function load(){
    try{
      state=await local.get(id)??{line:[],history:[]};
      draw();
    }catch{error(Error("Для программы требуется доступ к локальной памяти браузера."));}
  }
  section.ontoggle=()=>{if(section.open&&!section.classList.contains("onStage"))void load();};
  if(open){section.open=true;requestAnimationFrame(()=>section.scrollIntoView({block:"start"}));}
}
