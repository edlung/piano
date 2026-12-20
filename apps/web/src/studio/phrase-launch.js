import {action,node,rangeName} from "./elements.js";
import {levels} from "./piano-score.js";
import {names} from "./astra-controls.js";
import {recommend} from "./recommend.js";
import {colors} from "./arranger-style.js";

export function phraseLaunch(parent,app,session,scores,listen,read,start,settings,change){
  const section=node("div",parent,"","firstPhrase");
  const line=node("div",section,"","editionLine");
  const kind=node("strong",line),version=node("span",line);
  const details=node("div",section,"","editionDetails");
  section.append(listen.strip);
  const buttons=node("div",section,"","startPhrase");
  const hear=action(buttons,"Послушать",()=>{
    const {first,last}=session;
    listen.phrase(hear,read().notes,first,last,session.config.tempo/100);
  });
  hear.setAttribute("aria-pressed","false");
  const launch=action(buttons,"Сыграть фразу",()=>start(false),"primaryButton");
  const route=action(section,"Урок по фразе",()=>start(true),"lessonStart");
  const reason=node("small",section);
  const row=node("div",section,"","pianoButtons");
  const alternative=action(row,"Сравнить",()=>{
    const {first,last}=session;
    listen.phrase(alternative,scores[alternative.dataset.mode].notes,first,last,session.config.tempo/100);
  });
  alternative.setAttribute("aria-pressed","false");
  const use=action(row,"Выбрать",()=>{session.mode=suggestion.mode;session.manual=false;change();});
  action(row,"Сравнить и настроить",()=>{
    settings.scrollIntoView({block:"start"});
    settings.focus({preventScroll:true});
  });
  const signal=node("small",section,"","phraseStatus");signal.setAttribute("role","status");
  let suggestion,stamp="";
  function update(v,locked,course){
    const {first,last,mode,level,span,config}=session;
    const tag=[first,last,span].join("/");
    if(stamp!==tag){suggestion=recommend(scores,first,last,span);stamp=tag;}
    kind.textContent=rangeName(first,last);
    version.textContent=names[mode];
    const custom=config.styles.findLast(x=>x.first<=first&&x.last>=first);
    details.textContent=levels[level]+" · "+config.tempo+" %"+(custom||config.style!=="source"?" · "+colors[custom?.style??config.style]:"");
    reason.textContent=(mode===suggestion.mode?"":"Рекомендуем «"+names[suggestion.mode]+"». ")+suggestion.why;
    const other=mode!==suggestion.mode?suggestion.mode:mode!=="local"?"local":scores.hybrid?"hybrid":"studio";
    alternative.hidden=!suggestion.uncertain||!scores[other];
    alternative.dataset.mode=other;
    alternative.textContent="Послушать · "+names[other];
    use.hidden=mode===suggestion.mode;
    use.textContent="Выбрать «"+names[suggestion.mode]+"»";
    const bars=scores[mode].bars;
    const available=v.notes.some(n=>n.startBeat>=bars[first].a&&n.startBeat<bars[last].b);
    launch.disabled=route.disabled=hear.disabled=locked||!available;
    route.textContent=course?.done?"Повторить урок":course?"Продолжить урок · "+course.label:"Урок по фразе";
    signal.textContent=locked?"Завершите правку перед началом.":!available?"Здесь пауза. Выберите другие такты.":"";
    signal.hidden=!signal.textContent;
  }
  return {section,update,error:text=>{signal.hidden=false;signal.textContent=text;}};
}
