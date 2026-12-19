import {getToken} from "../auth-client.js";
import {node,action} from "./elements.js";
import {describePhrase,tasks} from "./phrase-plan.js";
import {renderPlan,template} from "./phrase-edit.js";

export function phraseBox(box,app,read,preview,message,reset){
  const section=/** @type {HTMLDetailsElement} */(node("details",box,"","phraseStudio"));
  box.insertBefore(section,message);
  node("summary",section,"Редактор Astra · изменить рисунок фразы");
  const about=node("small",section,"Выберите выше 1–8 тактов и руку. Мелодия останется на своих клавишах.");
  const field=node("label",section,"Как изменить фразу");
  const kind=/** @type {HTMLSelectElement} */(node("select",field));
  for(const [key,label] of Object.entries(tasks))kind.add(new Option(label,key));
  const source=node("small",section);
  source.setAttribute("role","status");
  const label=node("label",section,"","phrasePermission");
  const consent=/** @type {HTMLInputElement} */(node("input",label));
  consent.type="checkbox";
  node("span",label,"Разрешаю передать в OpenAI ноты и гармонию выбранных тактов · до $0,50 за одну правку.");
  label.hidden=true;
  const button=action(section,"Предпросмотр",run);
  const local=action(section,"Сделать локально · $0",()=>run(true));
  let ticket=0,controller,canSend=false,examples=[],loading=false;
  const id=app.doc.song.analysis?.astra?.demo?app.doc.song.title:"";
  const song=({"Летний поезд":"pop","Старая пристань":"swing","Письма с моря":"waltz"})[id];
  const headers=()=>getToken()?{Authorization:"Bearer "+getToken()}:{};
  function current(){
    const {score,version,selection}=read();
    const phrase=describePhrase(score,version,selection,kind.value);
    const recorded=examples.find(e=>JSON.stringify(e.phrase)===JSON.stringify(phrase));
    return {score,version,selection,phrase,recorded};
  }
  function refresh(){
    if(!section.open)return;
    let data;
    try{data=current();}catch(err){source.textContent=err.message;}
    const offline=!!data?.recorded;
    const online=canSend&&!offline;
    label.hidden=!online;
    button.disabled=!data||initializing||loading||(online&&!consent.checked);
    local.hidden=!online;
    button.textContent=loading?"Готовим…":offline?"Показать правку Astra · $0":online?"Запросить у Astra":"Показать локальную правку · $0";
    if(data&&!loading)source.textContent=offline?"Готовый ответ Astra для этой фразы. Нового запроса не будет.":
      online?"Текст, звук и название останутся на устройстве.":
      "Сейчас доступна локальная правка. Примеры Astra есть в первых четырёх тактах учебных пьес.";
  }
  function clear(){
    ticket++;controller?.abort();controller=null;consent.checked=false;loading=false;local.disabled=false;refresh();
  }
  let loaded=false,initializing=false;
  section.ontoggle=async()=>{
    if(!section.open){clear();return;}
    if(loaded||initializing){refresh();return;}
    initializing=true;
    loading=true;refresh();
    try{
      if(song){
        const r=await fetch("/api/astra-studio/examples/"+song+"/edits.json");
        if(r.ok)examples=await r.json();
        about.textContent="Готовые ответы Astra · версия Astra Studio, две руки, размах 9, такты 1–4, левая рука. Для других фраз выберите 1–8 тактов.";
      }
      if(getToken()){
        const r=await fetch("/api/astra-studio/availability",{headers:headers(),cache:"no-store"});
        canSend=r.ok&&(await r.json()).available===true;
      }
      loaded=true;
    }catch{canSend=false;}
    finally{initializing=false;loading=false;refresh();}
  };
  async function run(forceLocal=false){
    if(initializing||loading)return;
    let data;
    try{data=current();}catch(err){message.textContent=err.message;return;}
    const {version,score,selection,recorded,phrase}=data;
    const online=canSend&&!recorded&&!forceLocal;
    if(online&&(!consent.checked||!getToken()))return;
    reset();
    const t=++ticket;
    controller=new AbortController();
    loading=true;refresh();local.disabled=true;
    try{
      let plan=recorded?.plan;
      let origin=recorded?"Готовый ответ Astra":"Локальная правка";
      if(online){
        const r=await fetch("/api/astra-studio/edit",{method:"POST",signal:controller.signal,
          headers:{...headers(),"Content-Type":"application/json","X-Piano-Astra":"selected-notes-v1"},
          body:JSON.stringify({operation:crypto.randomUUID(),phrase})});
        const reply=await r.json();
        if(!r.ok)throw Error(typeof reply.detail==="string"?reply.detail:"Не удалось получить правку.");
        plan=reply.plan;
        if(!Array.isArray(plan))throw Error("Astra не вернула правку.");
        origin="Astra · расчёт до $"+(Math.ceil(reply.costMicro/10000)/100).toFixed(2).replace(".",",");
      }
      if(t!==ticket||!box.isConnected||read().version!==version)return;
      preview(renderPlan(score,version,selection,phrase,plan??template(phrase)),selection,origin);
    }catch(err){if(t===ticket)message.textContent=err.message+" Исходная партия сохранена.";}
    finally{if(t===ticket){loading=false;local.disabled=false;consent.checked=false;refresh();}}
  }
  consent.onchange=refresh;
  kind.onchange=()=>{reset();refresh();};
  app.disposeWithPanel(clear);
  function choose(text){
    const choice=/концерт/i.test(text)?"concert":/синкоп/i.test(text)?"pulse":
      /арпед|аккомп|сопровожд/i.test(text)?"flow":/припев/i.test(text)&&/проще|упрост/i.test(text)?"simple":"";
    if(!choice)return false;
    section.open=true;kind.value=choice;refresh();kind.focus();
    message.textContent="Проверьте выбранные такты и задачу. Для прослушивания нажмите кнопку в редакторе Astra.";
    return true;
  }
  return {clear,refresh,choose};
}
