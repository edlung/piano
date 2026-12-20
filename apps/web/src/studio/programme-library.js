import {periodPanel} from "./programme-periods.js";
import {exchange} from "./programme-sync.js";
import {authFetchJson,isAuthenticated} from "../auth-client.js";
import {node,action} from "./elements.js";
import {order,reference,size,combine,pieceKey} from "./programme-events.js";

export function blank(){
  return {programId:crypto.randomUUID(),name:"Моя программа",line:[],history:[],steps:[],revision:0};
}
function archive(state){
  const {others,catalogue,run,...rest}=state;
  return rest;
}
export function switchTo(state,next){
  const others=(state.others??[]).filter(p=>p.programId!==next.programId);
  if(state.programId!==next.programId&&(state.line.length||state.history.length))others.push(archive(state));
  return {...next,others:others.filter(p=>p.programId!==next.programId),catalogue:state.catalogue,run:null};
}
const arrow=refs=>refs.map(p=>p.title+" · "+p.tempo+" %").join(" → ");
export function programmeLibrary(app,active,get,store,recover,message){
  let busy=false,queued=false;
  const canSend=()=>isAuthenticated()&&navigator.onLine&&active();
  const tell=text=>{if(active())message.textContent=text;};
  async function sync(read=false){
    if(!canSend()||!get()||get().run)return;
    if(busy){queued=true;return;}
    const start=get();
    const pending=[start,...(start.others??[])].find(p=>p.dirty&&!p.conflict&&p.line.length&&p.line.every(r=>r.remote));
    if(!read&&!pending)return;
    busy=true;
    try{
      const {items,conflict}=await exchange(authFetchJson,start,pending,canSend);
      if(!active())return;
      if(start!==get()){queued=true;return;}
      const update=p=>{
        const server=items.find(x=>x.id===p.programId);
        if(!server||!p.linked||p.dirty&&pending!==p)return p;
        const merged=combine(p,server);
        const same=order(server.refs)===order(p.line.map(reference))&&p.name===server.name;
        const clash=pending===p?conflict:!same;
        return {...merged,revision:server.revision,conflict:clash,dirty:clash&&p.dirty,
          synced:clash?p.synced:Date.now()};
      };
      const next={...update(start),others:(start.others??[]).map(update),catalogue:items};
      const changed=JSON.stringify(start.catalogue??[])!==JSON.stringify(items);
      if(pending||changed||start.conflict!==next.conflict){
        await store(next,null,false);
        if(conflict)tell("Порядок различается. Выберите нужный вариант.");
        if(pending&&!conflict&&get()!==start&&[next,...next.others].some(p=>p.dirty&&!p.conflict))queued=true;
      }
    }catch(e){tell(e.status===409?"Лимит библиотеки. Откройте «История и периоды». Итоги остались здесь.":
      e.status===422?"Проверьте объём очереди и версию сервера. Итоги остались на устройстве.":
      "Связь с библиотекой недоступна. Работа на устройстве сохранена.");}
    finally{
      busy=false;
      if(queued){queued=false;void sync(true);}
    }
  }
  async function closePeriod(change){
    if(!canSend()||busy)throw Error("Дождитесь соединения и окончания обмена.");
    const start=get();
    busy=true;
    try{
      const {items}=await exchange(authFetchJson,start,null,canSend,change);
      if(!active()||get()!==start){queued=true;return;}
      const item=items.find(i=>i.id===start.programId);
      if(!item)throw Error("Обновите каталог.");
      const next={...combine(start,item),backlog:null,catalogue:items,bookings:start.bookings};
      if(!await store(next,null,false))throw Error("Не удалось обновить локальную историю. Повторите обмен.");
      queued=!!next.dirty;
      tell("Период завершён. Все результаты доступны в истории.");
    }finally{busy=false;if(queued){queued=false;void sync(true);}}
  }
  const online=()=>void sync(true);
  window.addEventListener("online",online);
  app.disposeWithPanel(()=>window.removeEventListener("online",online));
  function render(parent){
    const state=get(),{name,line,others=[],catalogue=[]}=state;
    const fold=node("details",parent,"","programList");
    node("summary",fold,name+" · "+(state.conflict?"выберите порядок":state.dirty?"ожидает отправки":
      state.linked?"в библиотеке":"на устройстве"));
    if(state.conflict||Object.keys(state.dateChoices??{}).length)fold.open=true;
    for(const [key,date] of Object.entries(state.dateChoices??{})){
      const [id,slot,bar]=key.split("/");
      const title=state.history.find(h=>h.id===id)?.rows[Number(slot)]?.ref.title;
      const group=node("div",fold,"","programTools");
      node("small",group,(title??"Пьеса")+" · такт "+(Number(bar)+1)+". Устройства выбрали разные даты.");
      const decide=value=>{
        const dateChoices={...state.dateChoices},bookings={...state.bookings};
        delete dateChoices[key];
        if(value)bookings[key]=value;else delete bookings[key];
        void store({...state,bookings,dateChoices});
      };
      action(group,"На устройстве · "+(date??"отменить"),()=>decide(date));
      action(group,"В библиотеке · "+(state.bookings?.[key]??"отменить"),()=>decide(state.bookings?.[key]));
    }
    const tools=node("div",fold,"","programTools");
    periodPanel(fold,state,store,closePeriod,active);
    const input=/** @type {HTMLInputElement} */(node("input",tools));
    input.value=name;input.maxLength=80;input.setAttribute("aria-label","Название программы");
    const title=()=>input.value.trim()||name;
    action(tools,"Сохранить название",()=>store({...state,name:title()}));
    action(tools,"Новая программа",()=>store(switchTo(state,blank()),null,false));
    if(state.synced)node("small",fold,"Синхронизация · "+new Date(state.synced).toLocaleString("ru-RU"));
    if(isAuthenticated()){
      if(line.length){
        const push=action(fold,"Сохранить программу в библиотеке",()=>store({...state,name:title(),linked:true,dirty:true}));
        push.disabled=!!state.conflict||line.some(p=>!p.remote);
        node("small",fold,push.disabled&&!state.conflict?"Сохраните каждую пьесу в библиотеке и обновите партии.":
          "Передадим ссылки, порядок и итоги. Звук и нажатия останутся здесь.");
      }
      action(fold,"Обновить программы",online);
    }
    for(const p of others){
      action(fold,p.name+" · "+arrow(p.line.map(reference))+(p.dirty?" · ожидает отправки":""),
        ()=>store(switchTo(state,p),null,false));
    }
    for(const p of catalogue){
      const current=p.id===state.programId;
      if(current&&!state.conflict||others.some(o=>o.programId===p.id))continue;
      const card=node("div",fold,"","programList");
      if(current){
        node("strong",card,"На устройстве · "+arrow(line.map(reference)));
        action(card,"Оставить местный порядок",()=>store({...state,conflict:false,revision:p.revision,dirty:true}));
      }
      node("strong",card,"В библиотеке · "+p.name+" · "+arrow(p.refs));
      for(const ref of p.refs){
        const ready=line.find(r=>pieceKey(reference(r))===pieceKey(ref));
        node("small",card,ref.title+" · "+(ready?"готово · "+Math.ceil(size(ready)/1024)+" КиБ":"нужно подготовить"));
      }
      const button=action(card,(current?"Выбрать порядок из библиотеки":"Подготовить программу")+" · "+p.name,async()=>{
        button.disabled=true;
        try{
          const list=await recover(p.refs);
          if(get()!==state||!active())return;
          const merged=combine(current?state:blank(),p);
          await store(switchTo(state,{...merged,name:p.name,programId:p.id,line:list,revision:p.revision,
            linked:true,dirty:current&&state.dirty,conflict:false,synced:Date.now()}),null,false);
        }catch(e){tell(e.message);}finally{button.disabled=false;}
      });
    }
  }
  return {render,sync};
}
