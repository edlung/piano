import {action,node} from "./elements.js";

export const names={local:"Локально",vision:"Astra Vision",studio:"Astra Studio",hybrid:"Гибрид"};
const style={pulse:"Синкопы",sparse:"Редкий бас",flow:"Арпеджио"};

export function astraControls(head,meta,scores,session,change,seek){
  if(!meta)return ()=>{};
  const box=node("section",head,"","astraResults");
  const tabs=node("div",box,"","astraTabs");
  tabs.setAttribute("role","group");
  tabs.setAttribute("aria-label","Версия аранжировки");
  const buttons=Object.keys(scores).map(mode=>{
    const button=action(tabs,names[mode],()=>{
      session.manual=true;
      if(session.mode===mode)return;
      session.mode=mode;
      refresh();
      change();
    });
    return {button,mode};
  });
  const detail=node("small",box);
  detail.setAttribute("aria-live","polite");
  const info=[];
  if(meta.demo)info.push("Пример · без списаний");
  else if(meta.costMicro)info.push("Расчёт до $"+(Math.ceil(meta.costMicro/10000)/100).toFixed(2).replace(".",","));
  if(meta.reason)info.push(({offline:"Нет доступа к Astra",budget:"Достигнут лимит",
    interrupted:"Обработка прервана"})[meta.reason]??"Astra временно недоступна");
  if(!scores.vision)info.push("Сохранено локальное распознавание");
  else{
    if(meta.localWindows?.length)info.push("Локально распознано фрагментов "+meta.localWindows.length+" из "+meta.windows);
    if(meta.gaps?.length)info.push("Локальное сопровождение в "+meta.gaps.length+" из "+meta.windows+" фрагментов");
    if(meta.removed)info.push("Повторы на стыках убраны · "+meta.removed);
  }
  if(info.length)node("small",box,info.join(" · "));
  if(scores.hybrid?.review.length){
    const gaps=scores.hybrid.review;
    node("small",box,"В "+gaps.length+" из "+meta.windows+
      " фрагментов Vision не выделила мелодию, а Mac mini нашёл верхний голос. Проверьте эти места на слух.");
    let index=0;
    const label=()=>{const seconds=Math.floor(gaps[index][0]/1000);
      return "Проверить с "+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0")+" · "+(index+1)+" из "+gaps.length;
    };
    const jump=action(box,label(),()=>{
      seek(gaps[index]);
      index=(index+1)%gaps.length;
      jump.textContent=label();
    });
  }
  function refresh(localLeft=false){
    for(const {mode,button} of buttons)button.setAttribute("aria-pressed",String(mode===session.mode));
    detail.textContent=session.mode==="local"?"Распознавание и сопровождение на Mac mini.":
      session.mode==="vision"?"Ноты с графиков Astra. Сопровождение на Mac mini.":
      localLeft?"Партия Astra не подошла для выбранного размаха. Включено локальное сопровождение.":
      session.mode==="hybrid"?"Сверено по высоте · "+scores.hybrid.matched+". Уточнено начал нот · "+scores.hybrid.moved+". "+
        (scores.hybrid.filled?"В отмеченных местах добавлено нот верхнего голоса · "+scores.hybrid.filled+". ":"")+
        (scores.studio?"Сопровождение от Astra.":"Сопровождение на Mac mini."):
      (style[meta.style]||"Две руки")+" · мелодия из Vision, левая рука от Astra. Проверено по размаху и темпу.";
  }
  refresh();
  return refresh;
}
