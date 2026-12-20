import {rehearsal} from "./rehearsal.js";
import { action,hands,node,rangeName } from "./elements.js";
import { duetScore,findPair,initialBars,otherHand } from "./duet-score.js";

const plural=new Intl.PluralRules("ru");
function noteCount(n) {
  const unit={one:"нота",few:"ноты",many:"нот"}[plural.select(n)]??"нот";
  return n+" "+unit;
}

function drawParts(canvas,score,doc) {
  const ctx=canvas.getContext("2d");
  const {width,height}=canvas;
  ctx.clearRect(0,0,width,height);
  if(!score) return;
  const x=beat=>width*score.fraction(beat);
  ctx.fillStyle="#ffffff16";
  ctx.fillRect(0,height/2-1,width,2);
  const stride=Math.max(1,Math.ceil((score.last-score.first+1)/16));
  for(let i=score.first+stride;i<=score.last;i+=stride) {
    ctx.fillRect(x(doc.beatAtBarIndex(i)),0,2,height);
  }
  for(const side of ["right","left"]) {
    const notes=score[side];
    const offset=side==="right"?0:height/2;
    let low=128,high=0;
    for(const n of notes){low=Math.min(low,n.pitch);high=Math.max(high,n.pitch);}
    ctx.fillStyle=side==="right"?"#c4a9ff":"#68e5ce";
    const scale=(height/2-30)/Math.max(high-low,12);
    for(const n of notes) {
      const y=offset+height/4+((high+low)/2-n.pitch)*scale;
      const start=x(n.startBeat),length=x(n.startBeat+n.durationBeats)-start;
      ctx.beginPath();
      ctx.roundRect(start,y-4,Math.max(5,length-3),8,4);
      ctx.fill();
    }
  }
}

function field(parent,label,type,min,max,step,value) {
  const group=node("label",parent);
  node("span",group,label);
  const input=/** @type {HTMLInputElement} */(node("input",group));
  input.type=type;
  input.min=String(min);input.max=String(max);input.step=String(step);
  input.value=String(value);
  input.setAttribute("aria-label",label);
  return input;
}

export function renderDuet(panel,app,{begin,sound,level,change,config}) {
  const {doc,elements}=app;
  const head=node("div",panel,"","studioLine");
  node("h3",head,"Дуэт");
  if(!doc.arrangement || !doc.allNotes().length) {
    node("p",panel,"Откройте пьесу с партиями для левой и правой руки.");
    return;
  }
  const info=node("small",head);
  node("p",panel,"Выберите свою руку. Тренажёр сыграет другую партию. Оценка учитывает только ваши ноты.");
  if(app.tools.mic.active()) node("p",panel,"Наденьте наушники, чтобы микрофон не принял сопровождение за вашу игру.","notice");
  let hand=elements.handModeSelect.value==="left"?"left":"right";
  let score=null;
  const chunk=app.selectedChunk();
  const bars=config??initialBars(doc,chunk,app.currentBeat());
  const choices=node("div",panel,"","duetChoice");
  const parts=["left","right"].map(side=>{
    const button=action(choices,"",()=>{hand=side;refresh();});
    button.dataset.hand=side;
    button.setAttribute("aria-label","Играть "+(side==="left"?"левой":"правой")+" рукой");
    node("strong",button,hands[side]);
    const role=node("span",button);
    const count=node("small",button);
    return {side,button,role,count};
  });
  const roll=node("div",panel,"","duetRoll");
  roll.setAttribute("aria-hidden","true");
  const canvas=/** @type {HTMLCanvasElement} */(node("canvas",roll));
  canvas.width=1280;canvas.height=168;
  const cursor=node("i",roll,"","duetCursor");
  cursor.hidden=true;
  const listen=node("div",panel,"","duetListen");
  listen.setAttribute("role","group");
  listen.setAttribute("aria-label","Прослушать партии");
  const previews=["Моя партия","Вторая партия","Вместе"].map((name,i)=>{
    const button=action(listen,name,()=>{
      if(!score) return;
      const side=[hand,otherHand(hand),"both"][i];
      follow.stop();
      sound.preview({score,side,hand,speed:tempo.valueAsNumber/100,button,cursor,notify:app.notify});
    });
    button.setAttribute("aria-pressed","false");
    return button;
  });

  const range=node("div",panel,"","duetRange");
  const total=doc.barCount();
  const first=field(range,"С такта","number",1,total,1,bars.first+1);
  const last=field(range,"По такт","number",1,total,1,bars.last+1);
  first.oninput=refresh;last.oninput=refresh;
  function choose(a,b) {
    first.value=String(a+1);last.value=String(b+1);refresh();
  }
  action(range,"Вся пьеса",()=>choose(0,total-1));
  if(total>4) action(range,"4 такта",()=>{
    const a=Math.max(0,Math.min(total-4,(first.valueAsNumber||1)-1));
    choose(a,a+3);
  });
  const notice=node("div",panel,"","duetNotice");
  const reason=node("p",notice,"","notice");
  reason.setAttribute("role","status");
  let pair;
  const suggest=action(notice,"",()=>choose(pair.first,pair.last));
  const sliders=node("div",panel,"","duetSliders");
  const tempo=field(sliders,"Темп дуэта","range",40,120,5,app.state.tempoPercent);
  const mix=field(sliders,"Громкость сопровождения","range",0,100,5,level);
  function showLevel(input) {
    const value=node("strong",input.parentElement);
    return ()=>{
      value.textContent=input.value+" %";
      input.setAttribute("aria-valuetext",value.textContent);
    };
  }
  const showTempo=showLevel(tempo),showVolume=showLevel(mix);
  const silent=node("p",panel,"Вторая партия выключена. Чтобы её услышать, прибавьте громкость сопровождения.","notice");
  function volume() {
    showVolume();
    silent.hidden=mix.valueAsNumber>0;
    previews[1].disabled=!score?.[otherHand(hand)].length || !mix.valueAsNumber;
  }
  mix.oninput=()=>{change(mix.valueAsNumber);volume();};
  tempo.oninput=()=>{follow.stop();sound.stop();timing();};
  function timing() {
    showTempo();
    info.textContent=score?rangeName(score.first,score.last)+" · "+Math.ceil(score.duration*100/tempo.valueAsNumber)+" с":"";
  }
  const adaptive=node("label",panel,"","smartDuet");
  const smart=/** @type {HTMLInputElement} */(node("input",adaptive));
  smart.type="checkbox";smart.checked=config?.smart??false;
  smart.setAttribute("aria-label","Умный дуэт");
  const caption=node("span",adaptive);
  node("strong",caption,"Умный дуэт");
  node("small",caption,"Звук стихает. От 85 % — смена руки, затем обе вместе. При ошибках вернёмся к трудной партии.");
  const bottom=node("div",panel,"","duetStart");
  const label=node("label",bottom);
  const lead=/** @type {HTMLInputElement} */(node("input",label));
  lead.type="checkbox";lead.checked=config?.leadIn??true;
  node("span",label,"Такт отсчёта");
  const start=action(bottom,"Начать дуэт",()=>{
    if(score?.playable) begin({first:score.first,last:score.last,hand,tempo:tempo.valueAsNumber,leadIn:lead.checked,smart:smart.checked});
  },"primaryButton");
  const follow=rehearsal(panel,app,()=>({score,hand,speed:tempo.valueAsNumber/100,volume:mix.valueAsNumber,preview:sound,
    solo:(part,speed)=>begin({first:part.first,last:part.last,hand:"both",tempo:speed,leadIn:lead.checked})}));
  function refresh() {
    follow.stop();sound.stop();
    score=duetScore(doc,first.valueAsNumber-1,last.valueAsNumber-1);
    for(const {side,button,role,count} of parts) {
      button.setAttribute("aria-pressed",String(hand===side));
      role.textContent=hand===side?"Вы":"Тренажёр";
      count.textContent=score?noteCount(score[side].length):"—";
    }
    drawParts(canvas,score,doc);
    timing();
    previews[0].disabled=!score?.[hand].length;
    volume();
    previews[2].disabled=start.disabled=!score?.playable;
    follow.enable(!!score?.playable);
    notice.hidden=!!score?.playable;
    if(!notice.hidden) {
      reason.textContent=!score?"Укажите такты от 1 до "+total+" по порядку.":
        !(score.left.length || score.right.length)?"В этом фрагменте нет нот.":
        "В этом фрагменте нет нот для "+(score.left.length?"правой":"левой")+" руки.";
      pair=score && findPair(doc,score.first);
      suggest.hidden=!pair;
      if(pair) suggest.textContent=rangeName(pair.first,pair.last)+" · Обе партии";
      else if(score) reason.textContent+=" Для дуэта нужна пьеса с двумя партиями.";
    }
  }
  function hidden() {if(document.hidden) sound.stop();}
  document.addEventListener("visibilitychange",hidden);
  app.disposeWithPanel(()=>{sound.stop();document.removeEventListener("visibilitychange",hidden);});
  refresh();
}
