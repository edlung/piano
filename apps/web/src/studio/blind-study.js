import {action,node,rangeName} from "./elements.js";
import {scope} from "./import-cache.js";
import {sectionStamp} from "./section-route.js";
import {astraWork} from "./astra-score.js";

export function comparisonSource(score,level,span){
  const work=astraWork(score,level,span);
  while(!work.advance()){}
  return work.result().notes;
}

export function listeningStudy(section,session,scores,meta,reset,read){
  const select=(name,list)=>{
    const label=node("label",section,name);
    const field=/** @type {HTMLSelectElement} */(node("select",label));
    list.forEach(item=>field.add(new Option(item)));
    return field;
  };
  const enabled=!!scores.studio;
  const mode=select("Что сравнить",["Рисунки баса","Локально и сохранённая Astra Studio"]);
  mode.parentElement.hidden=!enabled;
  const options=["Выберите после прослушивания","A","B","Одинаково","Не могу оценить"];
  const melody=select("Точнее мелодия",options),comfort=select("Удобнее сопровождение",options);
  const poll=[melody,comfort];
  const owner=scope(),key="piano:blind:19:"+owner;
  const cloud=()=>enabled&&mode.selectedIndex===1;
  const visible=()=>poll.forEach(p=>{p.parentElement.hidden=!cloud();});
  visible();
  const tools=node("div",section,"","pianoButtons");
  const note=node("small",section);note.setAttribute("role","status");
  const price=node("small",section);
  price.hidden=!enabled;
  const map=scores.local.map;
  const minutes=map.beatToSeconds(scores.local.bars.at(-1).b)/60;
  price.textContent=meta?.costMicro>0&&minutes>0?"Исходная обработка · до $"+(meta.costMicro/1e6/minutes).toFixed(3)+" за минуту по длине партитуры.":
    "Сохранённый пример · повторное прослушивание $0. Нет данных о цене исходного запроса.";
  const history=node("div",section,"","voteHistory");
  history.setAttribute("aria-label","История сравнений на устройстве");
  const error=node("small",section);
  let active=null,review=null,archive=[],volatile=false;
  function rows(){
    if(volatile)return archive;
    try{
      const data=JSON.parse(localStorage.getItem(key)??"[]");
      if(Array.isArray(data))return data.filter(x=>x?.id&&Array.isArray(x.votes)).slice(0,48);
    }catch{}
    return archive;
  }
  function paint(){
    history.replaceChildren();
    if(owner!==scope())return;
    for(const row of rows().filter(x=>x.source===session.source).slice(0,6)){
      const label=rangeName(row.first,row.last)+" · v"+row.revision+" · "+row.tempo+" %";
      const vote=row.votes.map(i=>options[i]??"—").join(" / ");
      const timing=row.elapsed==null?"":" · "+row.elapsed+" с";
      node("small",history,label+" · мелодия / удобство · "+vote+" · правок принято "+row.count+
        " · отменено "+row.undone+timing+(row.price==null?"":" · до $"+row.price+" за мин"));
    }
  }
  function save(row){
    if(!row||owner!==scope())return;
    archive=[{...row},...rows().filter(x=>x.id!==row.id)].slice(0,48);
    try{localStorage.setItem(key,JSON.stringify(archive));}
    catch{volatile=true;error.textContent="Место на устройстве закончилось. Результат останется в этой вкладке.";}
    paint();
  }
  function sync(){
    visible();
    const {v,score}=read();
    if(!v)return;
    const {source,mode:variant,first,last,config,level,span}=session;
    const stamp=sectionStamp(v.notes,score.bars,score.map,first,last,true);
    const id=JSON.stringify([source,variant,first,last,config.tempo,level,span,v.revision,cloud(),stamp]);
    if(active?.id===id)return;
    active=rows().find(x=>x.id===id)??{id,source,first,last,revision:v.revision,tempo:config.tempo,
      price:meta?.costMicro>0&&minutes>0?(meta.costMicro/1e6/minutes).toFixed(3):null,
      reversed:Math.random()<.5,votes:[0,0],count:0,undone:0};
    poll.forEach((p,i)=>{p.selectedIndex=active.votes[i];p.disabled=!!active.revealed;});
    paint();
  }
  mode.onchange=()=>{reset();sync();};
  for(const p of poll)p.onchange=()=>{
    if(!active||active.revealed)return;
    active.votes=poll.map(x=>x.selectedIndex);
    save(active);
  };
  function reveal(){
    if(!cloud())return true;
    if(!active||active.votes.includes(0)){
      note.textContent="Сначала оцените мелодию и сопровождение.";return false;
    }
    active.revealed=true;
    poll.forEach(p=>{p.disabled=true;});save(active);
    return true;
  }
  const measure=action(tools,"Засечь время правки",()=>{
    if(review){
      const elapsed=Math.round((performance.now()-review.start)/1000);
      review.row.elapsed=elapsed;save(review.row);
      note.textContent=rangeName(review.row.first,review.row.last)+" · "+elapsed+" с · правок принято "+review.row.count+
        " · отменено "+review.row.undone+".";
      measure.textContent="Засечь время правки";review=null;return;
    }
    if(!active)return;
    review={row:active,start:performance.now()};
    measure.textContent="Завершить замер";
    note.textContent="Откройте «Правка», затем завершите замер здесь.";
  });
  let edited=null;
  function track(selection,revert){
    const row=review?.row??(revert?edited:active);
    if(!row||selection.first>row.last||selection.last<row.first)return;
    if(revert)row.undone++;
    else{row.count++;edited=row;}
    if(review||row.votes.some(Boolean))save(row);
  }
  return {cloud,visible:sync,reveal,reversed:()=>active?.reversed,
    accepted:s=>track(s,false),undone:s=>track(s,true)};

}
