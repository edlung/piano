import {action,node,rangeName} from "./elements.js";
import {astraWork} from "./astra-score.js";

export function comparisonSource(score,level,span){
  const work=astraWork(score,level,span);
  while(!work.advance()){}
  return work.result().notes;
}

export function listeningStudy(section,session,scores,meta,reset){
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
  const visible=()=>poll.forEach(p=>{p.parentElement.hidden=mode.selectedIndex!==1;p.selectedIndex=0;});
  visible();
  mode.onchange=()=>{reset();visible();};
  const tools=node("div",section,"","pianoButtons");
  const note=node("small",section);note.setAttribute("role","status");
  const price=node("small",section);
  price.hidden=!enabled;
  const map=scores.local.map;
  const minutes=map.beatToSeconds(scores.local.bars.at(-1).b)/60;
  price.textContent=meta?.costMicro>0&&minutes>0?"Исходная обработка · до $"+(meta.costMicro/1e6/minutes).toFixed(3)+" за минуту по длине партитуры.":
    "Сохранённый пример · повторное прослушивание $0. Нет данных о цене исходного запроса.";
  let review;
  const measure=action(tools,"Засечь время правки",()=>{
    if(review){
      const elapsed=Math.round((performance.now()-review.start)/1000);
      note.textContent=review.label+" · "+elapsed+" с · правок принято "+review.count+". Замер только в этой вкладке.";
      measure.textContent="Засечь время правки";review=null;
      return;
    }
    const {first,last}=session;
    const label=rangeName(first,last);
    review={first,last,label,start:performance.now(),count:0};
    measure.textContent="Завершить замер";
    note.textContent=label+" · откройте «Правка», затем завершите замер здесь.";
  });
  return {cloud:()=>enabled&&mode.selectedIndex===1,visible,
    accepted:selection=>{
      if(review&&selection.first<=review.last&&selection.last>=review.first)review.count++;
    }};
}
