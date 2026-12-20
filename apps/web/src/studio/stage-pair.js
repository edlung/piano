import {action,node} from "./elements.js";
import {scope} from "./import-cache.js";
import {pieceKey} from "./programme-events.js";
import {table} from "./storage.js";

// Same IndexedDB store as normal takes, with separate keys and profiles.
// These short clips never enter the transferable list, including on rollback.
const takes=table("performances");
const seconds=n=>n.toFixed(1).replace(".",",")+" с";
export function excerpt(sample,bar){
  const range=sample.bars.find(b=>b.bar===bar);
  if(!range)return null;
  const start=Math.max(0,range.start-.45),end=Math.min(sample.duration,range.end+.25);
  const slice=notes=>notes.filter(n=>n.time+n.length>start&&n.time<end).map(n=>{
    const time=Math.max(start,n.time);
    return {time:time-start,length:Math.min(n.time+n.length,end)-time,pitch:n.pitch,velocity:n.velocity};
  });
  const audible=notes=>{
    const bars=sample.bars.filter(b=>b.start<end&&b.end>start&&notes.some(n=>
      n.time<Math.min(end,b.end)&&n.time+n.length>Math.max(start,b.start)));
    return {first:bars[0]?.bar??bar,last:bars.at(-1)?.bar??bar};
  };
  return {regions:{ref:audible(sample.ref),played:audible(sample.played)},start:0,duration:end-start,ref:slice(sample.ref),played:slice(sample.played)};
}

export function compareBars(box,row,sample,player,guard,repeat){
  if(!row.ref)return;
  const owner=scope(),key=pieceKey(row.ref);
  const id=JSON.stringify(["concert-pair",owner,key]);
  const host=node("div",box,"","clipCompare");
  const status=node("small",host);status.setAttribute("role","status");
  const panel=node("div",host);
  let saved={},selected=row.timing?.bar??row.issues?.[0]?.bar??sample?.bars[0]?.bar;
  const valid=()=>owner===scope()&&host.isConnected;
  async function load(){
    try{saved=(await takes.get(id))?.clips??{};}catch{status.textContent="Сохранение дублей недоступно.";}
    if(valid())draw();
  }
  async function save(bar,side,clip,label){
    if(!valid())return;
    player.stop();
    try{
      await takes.change(id,prior=>{
        if(!valid())throw Error("Profile changed");
        const clips={...prior?.clips};
        if(!side)delete clips[bar];
        else clips[bar]={...clips[bar],[side]:{...clip,label,at:Date.now()}};
        if(!Object.keys(clips).length)return null;
        return {id,profile:owner,clips};
      },true);
      status.textContent=side?"Фрагмент сохранён на этом устройстве.":"Сравнение удалено.";
      await load();
    }catch{status.textContent="Не удалось записать изменения. Проверьте доступ к памяти устройства.";}
  }
  function draw(){
    panel.replaceChildren();
    const bars=[...new Set([...(sample?.bars??[]).map(b=>b.bar),...Object.keys(saved).map(Number)])].sort((a,b)=>a-b);
    if(!bars.length)return;
    if(!bars.includes(selected))selected=bars[0];
    const bar=selected;
    const clip=sample&&excerpt(sample,bar),pair=saved[bar]??{};
    const select=/** @type {HTMLSelectElement} */(node("select",node("label",panel,"Сравнить такт")));
    for(const i of bars)select.add(new Option("Такт "+(i+1)+(saved[i]?" · сохранён":""),String(i)));
    select.value=String(bar);
    select.onchange=()=>{player.stop();selected=Number(select.value);draw();};
    const lanes=clip??pair.before??pair.after;
    if(!lanes)return;
    const speed=/** @type {HTMLSelectElement} */(node("select",node("label",panel,"Скорость сравнения")));
    for(const v of [100,80,60])speed.add(new Option(v+" %",String(v/100)));
    speed.onchange=()=>player.stop();
    const track=node("div",panel,"","clipTrack"),cursor=node("span",track,"","pairCursor");
    cursor.hidden=true;
    const time=node("small",panel,seconds(lanes.duration));
    const controls=node("div",panel,"","reviewTools");
    const listen=(text,source,side)=>{
      if(!source?.[side]?.length)return;
      const b=action(controls,text,()=>guard(bar,()=>{
        if(valid())void player.play(source,side,b,cursor,Number(speed.value),t=>{
          if(valid())time.textContent="Такт "+(bar+1)+" · "+seconds(t)+" / "+seconds(source.duration);
          else player.stop();
        });
      },source.regions?.[side]??source));
    };
    listen("Образец такта",lanes,"ref");
    listen("Текущий дубль",clip,"played");
    listen("До отработки",pair.before,"played");
    listen("После отработки",pair.after,"played");
    action(controls,"Стоп",()=>player.stop());
    if(repeat)action(controls,"Повторить такт "+(bar+1),()=>repeat(bar));
    if(clip?.played.length){
      const input=/** @type {HTMLInputElement} */(node("input",node("label",panel,"Подпись дубля")));
      input.maxLength=60;input.placeholder="Например, утренний прогон";
      const buttons=node("div",panel,"","reviewTools");
      for(const [side,title] of [["before","до"],["after","после"]]){
        const name=pair[side]?"Заменить":"Сохранить";
        action(buttons,name+" «"+title+"»",()=>save(bar,side,clip,input.value.trim()||row.title));
      }
      node("small",panel,"Только по вашему выбору · на этом устройстве, без отправки. "+Math.ceil(new Blob([JSON.stringify(clip)]).size/1024)+" КиБ за дубль.");
    }
    for(const [side,title] of [["before","До"],["after","После"]])if(pair[side])
      node("small",panel,title+" · "+pair[side].label+" · "+new Date(pair[side].at).toLocaleString("ru-RU"));
    if(saved[bar])action(panel,"Удалить сравнение",()=>save(bar,null,null,null));
  }
  void load();
}
