import {saveBook,setBook} from "./piano-book.js";
import {scope} from "./import-cache.js";
import {civilDay} from "./review-calendar.js";
import {diaryZone} from "./diary.js";
import {node,action} from "./elements.js";

const name=()=> "piano:active:2:"+scope();
const stamp=()=>civilDay(new Date(),diaryZone());
const valid=x=>x&&typeof x.id==="string"&&Number.isFinite(x.at)&&[5,10,15,20,30,45,60].includes(x.minutes)&&Array.isArray(x.spans);
export function mergeClock(a,b){
  if(!valid(a))return valid(b)?b:null;
  if(!valid(b))return a;
  if(a.id!==b.id)return a.at>b.at||a.at===b.at&&a.id>b.id?a:b;
  const spans=new Map();
  for(const part of [...a.spans,...b.spans]){
    if(!part?.id||!Number.isFinite(part.from)||!Number.isFinite(part.to)||part.to<part.from)continue;
    if(!spans.has(part.id)||spans.get(part.id).to<part.to)spans.set(part.id,part);
  }
  return {...(a.at>b.at||a.at===b.at&&a.minutes>b.minutes?a:b),closed:!!(a.closed||b.closed),
    spans:[...spans.values()].sort((x,y)=>x.from-y.from||x.id.localeCompare(y.id))};
}
// Count overlapping sessions once, even after concurrent delivery or a retry.
export function spent(clock){
  let end=0,ms=0;
  for(const part of clock?.spans??[]){
    if(!Number.isFinite(part?.from)||!Number.isFinite(part.to))continue;
    ms+=Math.max(0,part.to-Math.max(end,part.from));
    end=Math.max(end,part.to);
  }
  return Math.round(ms/1000);
}
export const left=x=>Math.max(0,x.minutes*60-spent(x));
export const durationText=s=>Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
export function practiceClock(app){
  const {doc}=app;
  let live=null,local=null;
  function options(){
    try{
      const prefs=JSON.parse(localStorage.getItem(name()+":prefs")??"{}");
      return {count:prefs.count!==false,listen:prefs.listen!==false};
    }catch{return {count:true,listen:true};}
  }
  function preferences(parent,clock){
    const opts=node("details",parent,"","concertGoal lessonTimerPrefs");
    node("summary",opts,"Что входит в занятие");
    const prefs=options();
    for(const [id,label] of [["count","Учитывать отсчёт"],["listen","Учитывать прослушивание"]]){
      const field=node("label",opts);
      const input=/** @type {HTMLInputElement} */(node("input",field));
      input.type="checkbox";input.checked=clock?.[id]??prefs[id];
      node("span",field,label);
      input.onchange=()=>{
        const current=active();
        try{localStorage.setItem(name()+":prefs",JSON.stringify({...options(),[id]:input.checked}));}
        catch{app.notify("Настройки таймера не сохранились на устройстве.");}
        if(current)write({...current,at:Date.now(),[id]:input.checked});
      };
    }
    node("small",opts,"Игра учитывается всегда. Во время паузы и в фоновой вкладке время не идёт.");
  }
  function read(){
    let stored;
    try{stored=JSON.parse(localStorage.getItem(name())??"null");}catch{}
    const clock=mergeClock(mergeClock(stored,local?.owner===scope()?local.clock:null),doc.provenance?.piano17?.practice20?.clock);
    return clock&&(clock.day===stamp()||!clock.closed&&Math.abs(Date.now()-clock.at)<4*3600000)?clock:null;
  }
  function write(clock,save=true){
    local={clock,owner:scope()};
    try{localStorage.setItem(name(),JSON.stringify(clock));}catch{}
    const b=doc.provenance?.piano17;
    if(!b)return;
    setBook(doc,{...b,practice20:{...b.practice20,clock}});
    if(save&&!saveBook(app))app.notify("Не удалось сохранить время в проекте. Проверьте место на устройстве.");
  }
  const active=()=>{const x=read();return x&&!x.closed?x:null;};
  function begin(minutes){
    const clock=active()??{...options(),day:stamp(),id:crypto.randomUUID(),spans:[]};
    write({...clock,minutes,at:Date.now()});
  }
  // A session started in the regular curriculum may arrive via the diary
  // before the project. Seed only time absent from the project clock.
  function attach(row){
    const prior=active();
    const x=prior&&(!prior.cursor||prior.cursor===row.id)?prior:{
      ...options(),day:stamp(),id:row.id,at:Date.now(),minutes:row.minutes,spans:[]};
    const missing=Math.max(0,row.elapsed-spent(x))*1000;
    const first=x.spans[0]?.from??Date.now();
    const spans=missing?[{id:"diary-"+row.id+"-"+row.elapsed,from:first-missing,to:first,source:"play"},...x.spans]:x.spans;
    write({...x,cursor:row.id,minutes:row.minutes,at:Date.now(),spans},false);
  }
  function sync(row){
    const x=active();
    if(!x||x.cursor&&x.cursor!==row.id||row.closed||row.route?.intent==="restart")return row;
    return {...row,elapsed:Math.max(row.elapsed,spent(x))};
  }
  function start(source="play",counting=app.state.countingIn){
    if(live?.source===source)return;
    if(live)stop(live.source);
    const clock=active();
    if(!clock||document.hidden||source==="play"&&counting&&clock.count===false||
      clock.listen===false&&(source==="listen"||source==="play"&&app.elements.modeSelect.value==="demo"))return;
    const prev=clock.spans.at(-1)?.to??0;
    live={clock:clock.id,owner:scope(),id:crypto.randomUUID(),start:performance.now(),doc:doc.documentId,
      from:Math.max(prev,Date.now()),source};
  }
  function stop(source="play"){
    if(!live||live.source!==source)return;
    const part=live;live=null;
    const x=active();
    if(!x||x.id!==part.clock||part.owner!==scope()||part.doc!==doc.documentId)return;
    const to=part.from+Math.round(performance.now()-part.start);
    write(mergeClock(x,{...x,at:Date.now(),spans:[{id:part.id,from:part.from,to,source}]}));
  }
  function end(){
    if(live)stop(live.source);
    const clock=active();
    if(clock)write({...clock,closed:true,at:Date.now()});
  }
  function finish(){
    if(active()?.cursor&&app.day?.finishClock())return;
    end();
    app.open("home");
  }
  function controls(parent){
    const clock=read();
    preferences(parent,active());
    if(!clock||clock.cursor&&clock.closed)return;
    const line=node("section",parent,"","lessonBalance");
    const n=clock.spans.filter(s=>s.source==="play"||s.source==="duet"||s.source==="concert").length;
    node("strong",line,(clock.closed?"Занятие завершено":"Осталось "+durationText(left(clock)))+
      " · в работе "+durationText(spent(clock)));
    const last=doc.provenance?.piano17?.practice20?.results?.at(-1);
    node("small",line,(last?.day===stamp()?last.reason+" ":"")+
      (clock.closed?"Подходов к игре · "+n+". Продолжение в «Моём дне».":"Меню и паузы не входят."));
    if(!clock.closed){
      const choices=node("div",line,"","pianoButtons");
      action(choices,"Завершить сейчас",finish);
      action(choices,"Продолжить позже",()=>app.close());
      const more=(clock.cursor?[10,20,30]:[10,20,30,45,60]).find(i=>i>clock.minutes);
      if(more)action(choices,"Продлить до "+more+" мин",()=>{if(clock.cursor)app.day.resize(more);else begin(more);app.open("home");});
    }
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){stop();stop("listen");}
    else if(app.state.playing)start();
  });
  window.addEventListener("pagehide",()=>{stop();stop("listen");});
  return {read,active,begin,attach,sync,end,start,stop,finish,controls,resize(value){if(active())begin(value);}};
}
