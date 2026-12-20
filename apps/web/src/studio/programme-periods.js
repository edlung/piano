import {compact,expand,enrich} from "./flow-summary.js";
import {action,node} from "./elements.js";
import {pieceKey,reference,historyOf,stepsOf,submission} from "./programme-events.js";
import {reviewQueue} from "./concert-review.js";
import {followUp} from "./recital-week.js";

import {mergeFragments,readFragments} from "./fragment-events.js";
import {orderedQueue} from "./programme-sync.js";
import {fileLimit,segment,assemble,capacity} from "./history-volume.js";
import {diskText} from "./device.js";
const format="piano-history-25";
const id=value=>typeof value==="string"&&/^(?:[a-f0-9-]{36}|legacy-[a-f0-9]{16})$/.test(value);
const count=n=>Number.isInteger(n)&&n>=0&&n<=1000000;
function requireValue(value){if(!value)throw Error("Проверьте формат истории и редакции пьес.");}
function fields(row,keys){
  requireValue(row&&typeof row==="object"&&!Array.isArray(row));
  return Object.fromEntries(keys.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
}
function summary(row){
  const ref=fields(row.ref,["docId","edition","title","tempo","reading","remote"]);
  const issues=(row.issues??[]).map(i=>fields(i,["bar","kind","hand","mandatory","note"]));
  const {status,hits,expected,extras,accuracy,rhythm}=row;
  const flow=compact(row.flow);
  return {status,hits,expected,extras,accuracy,rhythm,ref,issues,...(flow?{flow:expand(flow)}:{})};
}
export function packHistory(state){
  const history=state.history.filter(h=>h.id&&h.rows.every(r=>r.ref)).map(h=>({
    id:h.id,at:h.at,rows:h.rows.map(summary)}));
  const keys=new Set(history.map(h=>h.id));
  const data=segment({format,history,fragments:state.fragments??[],steps:(state.steps??[]).filter(s=>keys.has(s.id))});
  const bookings=Object.fromEntries(Object.entries(state.bookings??{}).filter(([k])=>keys.has(k.split("/")[0])));
  if(Object.keys(bookings).length||history.some(h=>h.rows.some(r=>r.flow))||
    state.fragments?.some(e=>e.kind==="review"||e.kind.startsWith("flow")&&e.kind!=="flow")){
    data.base=data.format;data.format="piano-history-27";data.bookings=bookings;
  }
  unpackHistory(data,state);
  return data;
}

export function unpackHistory(input,state){
  const extended=input?.format==="piano-history-27";
  if(extended)requireValue([format,"piano-history-26"].includes(input.base)&&input.bookings&&typeof input.bookings==="object"&&!Array.isArray(input.bookings));
  const file=assemble(extended?{...input,format:input.base}:input);
  requireValue([format,"piano-history-24"].includes(file?.format)&&Array.isArray(file.history)&&Array.isArray(file.steps));
  const known=new Set([...state.line,...(state.frozen??[])].map(p=>pieceKey(reference(p))));
  for(const h of state.history)for(const r of h.rows)if(r.ref)known.add(pieceKey(r.ref));
  for(const e of state.fragments??[])known.add(pieceKey(e.ref));
  const missing=new Set();
  const check=ref=>{if(!known.has(pieceKey(ref)))missing.add(pieceKey(ref));};
  for(const h of file.history)for(const row of h.rows)check(row.ref);
  for(const e of file.fragments??[])check(e.ref);
  if(missing.size)throw Error("Отсутствуют редакции · "+missing.size+". Сначала откройте соответствующие пьесы.");
  const history=file.history.map(h=>{
    requireValue(id(h.id)&&Number.isSafeInteger(h.at)&&h.at>0&&Array.isArray(h.rows)&&h.rows.length>0&&h.rows.length<=3);
    const rows=h.rows.map(row=>{
      const r=summary(row);
      if(row.flow)requireValue(!!r.flow);
      requireValue(known.has(pieceKey(r.ref))&&typeof r.ref.title==="string"&&r.ref.title.length<=512&&
        (!r.ref.remote||typeof r.ref.remote==="string"&&/^[a-f0-9]{32}$/.test(r.ref.remote)));
      requireValue(["full","wrong","silent","partial","stopped"].includes(r.status)&&count(r.hits)&&count(r.extras)&&
        count(r.expected)&&r.expected>=r.hits&&r.expected>0&&[r.accuracy,r.rhythm].every(n=>n===null||count(n)&&n<=100));
      requireValue(r.status!=="silent"||!r.hits&&!r.extras);
      requireValue(r.status!=="full"||r.hits*5>=r.expected*4&&r.accuracy!=null);
      requireValue(r.issues.length<=4096&&r.issues.every(i=>count(i.bar)&&(i.note==null||count(i.note))&&
        ["miss","late","early","extra"].includes(i.kind)&&["both","left","right"].includes(i.hand)&&typeof i.mandatory==="boolean"));
      return {...r,title:r.ref.title,complete:r.status==="full"};
    });
    return {id:h.id,at:h.at,rows};
  });
  const runs=new Map(history.map(h=>[h.id,h]));
  requireValue(runs.size===history.length);
  const day=d=>typeof d==="string"&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d));
  const steps=file.steps.map(e=>{
    const step=fields(e,["attempt","at","day","id","slot","bar","result","proof"]);
    const row=runs.get(e.id)?.rows[e.slot];
    requireValue(id(e.attempt)&&count(e.slot)&&row&&count(e.bar)&&day(e.day)&&Number.isSafeInteger(e.at)&&e.at>0&&
      ["win","fail","hint","defer","pace"].includes(e.result));
    if(e.proof){
      const p=fields(e.proof,["parent","phase","first","last","hand","reading","tempo","target","assisted","due","hold"]);
      requireValue(["short1","short2","context","practice","recall"].includes(p.phase)&&
        (p.parent===null||id(p.parent)&&p.parent!==e.attempt)&&count(p.first)&&count(p.last)&&p.first<=e.bar&&p.last>=e.bar&&
        ["left","right","both"].includes(p.hand)&&p.target===row.ref.tempo&&count(p.tempo)&&p.tempo>=40&&p.tempo<=120&&
        typeof p.assisted==="boolean"&&typeof p.reading==="boolean"&&(p.hold===undefined||typeof p.hold==="boolean")&&
        (p.due==null||day(p.due)));
      step.proof=p;
    }
    return step;
  });
  const attempts=new Set(steps.map(s=>s.attempt));
  requireValue(attempts.size===steps.length&&steps.every(s=>!s.proof?.parent||attempts.has(s.proof.parent)));
  const fragments=readFragments(file.fragments,known);
  orderedQueue(steps,e=>e.attempt,e=>e.proof?.parent?[e.proof.parent]:[]);
  orderedQueue(fragments,e=>e.uid,e=>e.parents);
  const bookings={};
  for(const [key,value] of Object.entries(extended?input.bookings:{})){
    const [run,slot,bar]=key.split("/");
    requireValue(key===run+"/"+Number(slot)+"/"+Number(bar)&&day(value)&&
      new Date(String(value)).toISOString().slice(0,10)===value&&runs.get(run)?.rows[Number(slot)]?.issues.some(i=>i.bar===Number(bar)));
    bookings[key]=value;
  }
  requireValue(Object.keys(bookings).length<=512);
  return {history:enrich(history,fragments),steps,fragments,bookings};
}
export function periodPlan(state,day=undefined){
  const list=state.catalogue??[],item=list.find(i=>i.id===state.programId);
  const period=item?.period??{runs:0,steps:0,count:0};
  const history=item?.history.slice(period.runs)??[];
  const steps=item?.steps.slice(period.steps)??[];
  const protect=new Set(reviewQueue(state,Infinity,day).map(t=>t.run.id));
  for(const t of followUp(state).results)if(t.waiting)protect.add(t.id.split("/")[0]);
  for(const k of Object.keys(state.bookings??{}))protect.add(k.split("/")[0]);
  const eligible=history.filter(h=>!protect.has(h.id)).sort((a,b)=>a.at-b.at);
  // The server preserves pending chains with the run even if all active
  // rows are in use. Only offer closing a confirmed, explicitly selected period.
  const batch=eligible.length?eligible:history;
  const runs=batch.slice(0,Math.ceil(history.length/2)).map(h=>h.id);
  const pending=state.linked?submission(state,item):null;
  const synced=new Set(item?.fragments?.map(e=>e.uid));
  const pendingParts=(state.fragments??[]).filter(e=>!synced.has(e.uid));
  const count=pendingParts.length+(pending?.history.length??0)+(pending?.steps.length??0);
  const capacity=item?.capacity??0;
  return {runs,history:history.length,steps:steps.length,period,count,capacity,programmes:list.length,
    pressure:history.length>=1800||steps.length>=7300||capacity>=3.5*1024*1024};
}

export function periodPanel(fold,state,store,close,active){
  const box=node("details",fold,"","periodBox");
  const plan=periodPlan(state);
  node("summary",box,"История и периоды"+(plan.pressure?" · мало места":""));
  const info=node("small",box);
  info.setAttribute("role","status");
  if(state.linked){
    node("small",box,"Прогоны · "+plan.history+" из 2048 · шаги "+plan.steps+" из 8192");
    node("small",box,"Каталог · "+plan.programmes+" из 100 программ · "+(plan.capacity/1048576).toFixed(2)+" из 4 МиБ");
    node("small",box,"Прогонов в архиве · "+plan.period.runs+" · периодов "+plan.period.count+". Ожидают отправки · "+plan.count);
    const ask=action(box,"Завершить период",()=>{
      ask.hidden=true;
      const check=node("div",box);
      node("small",check,"В архив перейдут ранние подтверждённые прогоны · "+plan.runs.length+
        ". Все итоги останутся в истории. Активные задания сохранятся.");
      const change={programme:state.programId,token:crypto.randomUUID(),revision:state.revision,runs:plan.runs};
      const confirm=action(check,"Подтвердить и начать новый период",async()=>{
        confirm.disabled=true;
        try{await close(change);}
        catch(e){info.textContent=e.status===409?"История изменилась или архив заполнен. Обновите программы.":e.message;confirm.disabled=false;}
      });
      action(check,"Отмена",()=>{check.remove();ask.hidden=false;ask.focus();});
      confirm.focus();
    });
    ask.disabled=!plan.runs.length||state.conflict;
    if(ask.disabled)node("small",box,"Сначала синхронизируйте прогоны и подтвердите порядок программы.");
  }else node("small",box,"История этой программы на устройстве.");
  action(box,"Скачать историю",()=>{
    let blob;
    try{
      blob=new Blob([JSON.stringify(packHistory(state))],{type:"application/json"});
      if(blob.size>fileLimit)throw Error("Превышен объём файла.");
    }catch{info.textContent="Не удалось проверить обратное чтение истории. Исходные данные сохранены.";return;}
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download="piano-history.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  });
  node("small",box,"Итоги, назначения, разбор ритма и фрагменты без звука и нажатий. Восстанавливаются в ту же редакцию, без замены существующих результатов.");
  const input=/** @type {HTMLInputElement} */(node("input",node("label",box,"Загрузить историю")));
  input.type="file";input.accept=".json,application/json";
  const preview=node("div",box);
  input.onchange=async()=>{
    preview.replaceChildren();
    try{
      const f=input.files?.[0];if(!f)return;
      if(f.size>fileLimit)throw Error("Файл больше 96 МиБ.");
      if(f.size>=1024*1024){
        const disk=node("small",preview,"Проверяем место на сервере…");
        try{
          const reply=await fetch("/api/ready",{cache:"no-store",signal:AbortSignal.timeout(3500)});
          disk.textContent=diskText((await reply.json()).storage);
        }catch{disk.textContent="Сервер недоступен. Восстановление будет локальным.";}
      }
      const incoming=unpackHistory(JSON.parse(await f.text()),state);
      if(!active()||input.files[0]!==f)return;
      const prior=new Map(incoming.history.map(h=>[h.id,h]));
      const history=historyOf(state.history,incoming.history).map(h=>{
        const other=prior.get(h.id);
        if(!other||other===h)return h;
        return {...h,rows:h.rows.map((r,i)=>{
          const row=other.rows[i];
          return !r.flow&&row?.flow&&pieceKey(r.ref)===pieceKey(row.ref)&&h.at===other.at?{...r,flow:row.flow}:r;
        })};
      }),steps=stepsOf(incoming.steps,state.steps);
      const fragments=mergeFragments(state.fragments,incoming.fragments);
      capacity(fragments);
      const added=history.length-state.history.length+steps.length-(state.steps?.length??0)+fragments.length-(state.fragments?.length??0);
      const duplicate=incoming.history.length+incoming.steps.length+incoming.fragments.length-added;
      const open=followUp({...state,history,steps,fragments}).results.filter(t=>t.waiting).length;
      info.textContent="Проверено · "+incoming.history.length+" прогонов. Добавится · "+(history.length-state.history.length)+
        " прогонов и "+(steps.length-(state.steps?.length??0))+" шагов. Новых отметок по частям · "+(fragments.length-(state.fragments?.length??0));
      node("small",preview,"Новых событий · "+added+" · повторных · "+duplicate+" · отсутствующих редакций · 0 · открытых проверок · "+open);
      const bookings={...incoming.bookings,...state.bookings};
      const dates=Object.entries(incoming.bookings);
      const conflicts=dates.filter(([k,v])=>state.bookings?.[k]&&state.bookings[k]!==v);
      node("small",preview,"Назначений · "+dates.length+" · разных дат · "+conflicts.length);
      for(const [key,date] of conflicts){
        const [rid,slot,bar]=key.split("/");
        const title=prior.get(rid)?.rows[Number(slot)]?.ref.title;
        const label=node("label",preview,title+" · такт "+(Number(bar)+1));
        const select=/** @type {HTMLSelectElement} */(node("select",label));
        select.add(new Option("Оставить · "+bookings[key],bookings[key]));
        select.add(new Option("Из файла · "+date,String(date)));
        select.onchange=()=>{bookings[key]=select.value;};
      }
      const confirm=action(preview,"Восстановить историю",async()=>{
        if(!active()||!box.isConnected||input.files[0]!==f)return;
        confirm.disabled=true;
        if(!await store({...state,history,steps,fragments,bookings})){
          info.textContent="Не удалось записать историю. Проверьте память устройства.";
          confirm.disabled=false;
        }
      });
    }catch(e){
      info.textContent="Восстановление недоступно. "+(/^(Отсутствуют|История упражнений|Часть истории|Файл больше)/.test(e.message)?
        e.message:"Проверьте формат и редакции пьес.");
    }
  };
}
