import {action,node} from "./elements.js";
import {scope} from "./import-cache.js";
import {setBook} from "./piano-book.js";

// Explicit copies contain MIDI events and alignment, never device or account IDs.
const number=(v,hi=14400,lo=0)=>Number.isFinite(v)&&v>=lo&&v<=hi;
const ints=(n,hi)=>number(n,hi)&&Number.isInteger(n);
const list=v=>Array.isArray(v)&&v.length<=4096&&v.every(Array.isArray);
export function pack(row){
  const ids=new Map(row.reference.map((r,i)=>[r.id,i]));
  return {id:row.sharedId??row.id,at:row.at,tempo:row.tempo,hand:row.hand,goal:row.goal,
    notes:row.notes.map(n=>[n.pitch,n.velocity,n.time,n.length,n.bar,ids.get(n.expectedId)??null,n.delta??null]),
    ref:row.reference.map(n=>[n.pitch,n.velocity,n.time,n.length,n.bar,n.beat,n.hand]),
    pedal:(row.pedal??[]).map(n=>[n.beat,n.value])};
}
export function unpack(copy){
  if(!copy||typeof copy.id!=="string"||!(/^[a-zA-Z0-9-]{1,80}$/).test(copy.id)||
    !number(copy.at,9e15)||!number(copy.tempo,400,1)||!["left","right","both"].includes(copy.hand)||
    (copy.goal!=null&&(typeof copy.goal!=="string"||copy.goal.length>4096))||
    ![copy.ref,copy.notes,copy.pedal].every(list)||!copy.ref.length||!copy.notes.length)return null;
  const valid=([pitch,velocity,time,length,bar])=>ints(pitch,127)&&number(velocity,127)&&
    number(time,14400,-60)&&number(length,600,.001)&&ints(bar,100000);
  if(!copy.notes.every(n=>valid(n)&&(n[5]===null||ints(n[5],copy.ref.length-1))&&
        (n[6]===null||number(n[6],14400,-14400)))||
    !copy.ref.every(n=>valid(n)&&number(n[5],100000)&&["left","right"].includes(n[6]))||
    !copy.pedal.every(([b,v])=>number(b,28800)&&ints(v,127)))return null;
  return {mode:"practice",sharedId:copy.id,hand:copy.hand,at:copy.at,tempo:copy.tempo,goal:copy.goal,
    notes:copy.notes.map(([pitch,velocity,time,length,bar,id,delta])=>({pitch,velocity,time,length,bar,expectedId:id??undefined,delta})),
    reference:copy.ref.map(([pitch,velocity,time,length,bar,beat,hand],id)=>({pitch,velocity,time,length,bar,id,beat,hand})),
    pedal:copy.pedal.map(([beat,value])=>({beat,value}))};
}

export function transfer(app,saved,rows,parent){
  const {doc,library,notify}=app;
  const owner=scope(),project=doc.documentId;
  const active=()=>owner===scope()&&project===doc.documentId&&library.linked()&&!library.linked().conflict;
  const book=()=>doc.provenance?.piano17;
  const shared=()=>Array.isArray(book()?.practice20?.shared)?book().practice20.shared:[];
  if(!active()||!book()){
    node("small",parent,"Чтобы перенести выбранный дубль, сохраните версию для пианино в библиотеке.");
    return ()=>{};
  }
  const label=node("small",parent);label.setAttribute("role","status");
  app.disposeWithPanel(library.watch(text=>{label.textContent="Копии в библиотеке · "+shared().length+" из 4 · "+text;}));
  function update(change){
    if(!active()||!book())return notify("Откройте нужный проект заново.");
    const b=book(),copies=change(shared());
    if(copies.length>4||JSON.stringify(copies).length>180000)return notify("Недостаточно места для копии. Скачайте MIDI или уберите один из дублей из библиотеки.");
    setBook(doc,{...b,practice20:{...b.practice20,shared:copies}});
    app.drafts.started();
    const save=app.drafts.snapshot();
    if(!save){
      setBook(doc,b);notify("Не хватает места. Дубль на устройстве сохранён, доступен экспорт MIDI.");return;
    }
    void Promise.resolve(save).then(ok=>{
      if(!ok&&active())notify("Для локальной копии не хватает места. Скачайте MIDI и проверьте синхронизацию.");
    });
    void library.schedule();app.open("takes");
  }
  for(const x of shared().slice(0,4)){
    const row=unpack(x);
    if(!row)continue;
    const line=node("div",parent,"","labButtons");
    const has=rows.some(r=>r.document===project&&(r.sharedId??r.id)===x.id);
    node("small",line,new Date(x.at).toLocaleString("ru-RU")+" · "+x.tempo+" %"+(has?" · есть на устройстве":""));
    if(!has)action(line,"Сохранить дубль на устройстве",async()=>{
      if(!active())return;
      try{
        await saved.put({...row,id:crypto.randomUUID(),owner,document:project,title:doc.song.title,revision:doc.revision,pin:true});
        if(active())app.open("takes");
      }catch{notify("Не хватает места для дубля. Копия осталась в библиотеке.");}
    });
    action(line,"Убрать копию из библиотеки",()=>{
      if(confirm("Убрать из библиотеки? Копии на устройствах сохранятся."))update(list=>list.filter(a=>a.id!==x.id));
    });
  }
  return (controls,row)=>{
    if(row.document!==project||row.partial||shared().some(x=>x.id===(row.sharedId??row.id)))return;
    action(controls,"Передать дубль в библиотеку",()=>{
      const copy=pack(row);
      if(!unpack(copy))return notify("Этот дубль можно перенести через экспорт MIDI.");
      update(list=>[...list.filter(x=>x.id!==copy.id),copy]);
    });
  };
}
