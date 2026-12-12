import {action,hands,node} from "./elements.js";
import {initialBars} from "./duet-score.js";
import {stages,cueGroups,cueShown} from "./recall-cues.js";
import {layoutFor} from "./lesson-path.js";

function field(parent,title,value,max) {
  const label=node("label",parent,title);
  const el=/** @type {HTMLInputElement} */(node("input",label));
  el.type="number";el.min="1";el.max=String(max);el.value=String(value);
  return el;
}
function option(parent,name,value) {
  const label=node("label",parent);
  const el=/** @type {HTMLInputElement} */(node("input",label));
  el.type="checkbox";el.checked=value;
  node("span",label,name);
  return el;
}
export function renderMemory(panel,app,choice,begin) {
  const {doc,elements,state}=app;
  const head=node("div",panel,"","studioLine");
  node("h3",head,"Наизусть");
  if(!doc.arrangement || !layoutFor(doc).playable.length) {
    node("p",panel,"Откройте пьесу с нотами.");return;
  }
  action(head,"Карта освоения",()=>app.open("mastery"));
  node("p",panel,"Для перехода сыграйте от 85 % нот в выбранном темпе без дополнительной помощи. Допускается одна лишняя нота на каждые десять.");
  const bars=choice??initialBars(doc,app.selectedChunk(),app.currentBeat());
  let hand=choice?.hand??elements.handModeSelect.value;
  let stage=choice?.stage??1;
  const row=node("div",panel,"","recallHands");
  const sides=Object.keys(hands).map(side=>{
    const button=action(row,hands[side],()=>{hand=side;refresh();});
    return {button,side};
  });
  const range=node("div",panel,"","duetRange recallRange");
  const first=field(range,"С такта",bars.first+1,doc.barCount());
  const last=field(range,"По такт",bars.last+1,doc.barCount());
  const tempo=field(range,"Темп, %",choice?.tempo??state.tempoPercent,120);
  tempo.min="40";tempo.step="5";
  first.oninput=last.oninput=tempo.oninput=refresh;
  const steps=node("div",panel,"","recallSteps");
  const labels=["Вся партия на экране","Остаётся каждое второе созвучие","Только первые ноты такта","Ритм и клавиши без подсветки"];
  const buttons=stages.map((title,i)=>{
    const button=action(steps,"",()=>{stage=i+1;refresh();});
    node("b",button,String(i+1));node("strong",button,title);node("small",button,labels[i]);
    const strip=node("span",button,"","cuePreview");
    strip.setAttribute("aria-hidden","true");
    return {button,strip};
  });
  const feedback=node("p",panel);
  feedback.setAttribute("role","status");
  const settings=node("div",panel,"","recallSettings");
  const lead=option(settings,"Такт отсчёта",choice?.leadIn??true);
  const automatic=option(settings,"Подсказка после двух ошибок",choice?.autoHelp??true);
  const foot=node("div",panel,"","duetStart");
  const amount=node("small",foot);
  const start=action(foot,"Начать",()=>begin({stage,hand,first:first.valueAsNumber-1,last:last.valueAsNumber-1,
    tempo:tempo.valueAsNumber,leadIn:lead.checked,autoHelp:automatic.checked}),"primaryButton");
  let cached="",groups=[];
  function refresh() {
    const a=first.valueAsNumber-1,b=last.valueAsNumber-1;
    const ok=[first,last,tempo].every(input=>input.value && input.validity.valid) && a<=b;
    for(const {button,side} of sides) button.setAttribute("aria-pressed",String(hand===side));
    const key=[a,b,hand,ok].join("/");
    if(key!==cached) {
      cached=key;
      const notes=ok?doc.onsetsIn(doc.beatAtBarIndex(a),Math.min(doc.endBeat(),doc.beatAtBarIndex(b+1)),hand):[];
      groups=cueGroups(notes,t=>doc.barIndexAtBeat(t)).groups;
      for(const [i,{strip}] of buttons.entries()) {
        strip.replaceChildren();
        for(const g of groups.slice(0,14)) node("i",strip,"",cueShown(g,i+1)?"on":"");
      }
    }
    for(const [i,{button}] of buttons.entries()) button.setAttribute("aria-pressed",String(stage===i+1));
    start.disabled=!groups.length;
    start.textContent="Начать · "+stage+"/4";
    automatic.disabled=stage===1;
    feedback.textContent=!ok?"Проверьте такты и темп от 40 до 120 % с шагом 5 %.":!groups.length?
      "В этом фрагменте нет нот выбранной партии. Выберите другую руку или такты.":
      stage===4?"Сыграйте самостоятельно. С подсказкой проход останется тренировочным.":"В каждом аккорде все ноты появляются вместе.";
    feedback.className=start.disabled?"notice":"";
    amount.textContent=groups.length?"Подсказки · "+groups.filter(g=>cueShown(g,stage)).length+" из "+groups.length:"";
  }
  refresh();
}
