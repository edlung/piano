import {practiceHint} from "./piano-practice.js";
import {expressionHint} from "./expression-view.js";
import { node,action,hands } from "./elements.js";
import { groupPerformance,hardest,timingLabel,canTrain } from "./phrase-data.js";
import { phrasePlayer,drawComparison,phraseLanes } from "./phrase-audio.js";

const padded=n=>String(n).padStart(2,"0");
const clock=t=>Math.floor(t/60)+":"+padded(Math.floor(t%60))+"."+Math.floor((t%1)*10);

function noteHint(item,mode) {
  if(!item) return "";
  const status=timingLabel(item,mode);
  if(item.kind==="miss") return "Послушайте эталон и найдите пропущенную ноту на клавиатуре.";
  if(item.kind==="extra") return "В этот момент тренажёр ожидал другую ноту или паузу.";
  if(item.kind==="early") return status+". Попробуйте дождаться доли.";
  if(item.kind==="late") return status+". Подготовьте палец до начала доли.";
  return mode==="practice"?"В пределах ритма. "+status+".":"Клавиша найдена верно. В режиме ожидания ритм не оценивается.";
}

export function renderPhrase(panel,app,row) {
  if(!row) return;
  const bars=groupPerformance(row);
  if(!bars.length) return node("p",panel,"Нет нажатий для разбора.");
  const player=phrasePlayer(app);
  const summary=node("section",panel,"","studioBlock phraseBlock");
  const head=node("div",summary,"","studioLine");
  node("h3",head,"Разбор по нотам");
  if(!row.live) action(head,"К дублям",()=>app.open("takes"),"phraseBack");
  if(row.expression) action(summary,"Выразительность MIDI",()=>app.open("expression"));
  const stats=node("div",summary,"","phraseStats");
  const counts={hit:0,early:0,late:0,miss:0,extra:0};
  for(const b of bars) for(const e of b.events) counts[e.kind]++;
  const timed=row.mode==="practice";
  const labels=timed ? {hit:"В ритме",early:"Раньше",late:"Позже",miss:"Пропуски",extra:"Лишние"} :
    {hit:"Верно",miss:"Пропуски",extra:"Лишние"};
  for(const [kind,label] of Object.entries(labels)) {
    const box=node("div",stats,"",kind);
    node("strong",box,counts[kind]);
    node("small",box,label);
  }
  const nav=node("div",summary,"","phraseNav");
  nav.hidden=bars.length===1;
  const prev=action(nav,"‹",()=>show(index-1));
  prev.setAttribute("aria-label","Предыдущий такт");
  const scale=node("div",nav,"","phraseScale");
  const next=action(nav,"›",()=>show(index+1));
  next.setAttribute("aria-label","Следующий такт");
  const barLine=node("div",summary,"","studioLine");
  const label=node("strong",barLine);
  label.setAttribute("aria-live","polite");
  const errorJump=action(barLine,"К следующей ошибке",()=>{
    for(let i=1;i<bars.length;i++) {
      const candidate=(index+i)%bars.length;
      if(bars[candidate].errors) return show(candidate);
    }
  },"phraseLink");
  const content=node("div",summary,"","phraseDetail");
  let index=hardest(bars);
  let rate=1,leadIn=true;
  function show(i) {
    index=i;
    player.stop();
    const bar=bars[i];
    prev.disabled=i===0;
    next.disabled=i===bars.length-1;
    label.textContent="Такт "+(bar.index+1)+" · "+hands[row.hand];
    errorJump.hidden=!bars.some((b,j)=>i!==j && b.errors);
    const size=window.innerWidth<360?4:window.innerWidth<630?5:9;
    const start=Math.max(0,Math.min(i-Math.floor(size/2),bars.length-size));
    scale.replaceChildren();
    for(let j=start;j<Math.min(start+size,bars.length);j++) {
      const b=bars[j];
      const btn=action(scale,b.index+1,()=>show(j),b.errors?"flawed":"clean");
      btn.setAttribute("aria-label","Такт "+(b.index+1)+", ошибок "+b.errors);
      btn.setAttribute("aria-pressed",String(j===i));
    }
    content.replaceChildren();
    const lanes=phraseLanes(bar.events);
    const figure=node("div",content,"","phraseFigure");
    const titles=node("div",figure,"","laneTitles");
    node("small",titles,"Эталон");node("small",titles,"Игра");
    const roll=node("div",figure,"","phraseRoll");
    const canvas=/** @type {HTMLCanvasElement} */ (node("canvas",roll));
    canvas.width=1030;canvas.height=224;
    canvas.setAttribute("aria-label","Эталон сверху и нажатия снизу. Подробности в списке нот.");
    const cursor=node("i",roll,"","phraseCursor");
    cursor.hidden=true;
    const controls=node("div",content,"","phraseTransport");
    for(const [side,name] of [["reference","Эталон"],["played",row.live?"Нажатия":"Мой дубль"]]) {
      const btn=action(controls,name,()=>player.play(lanes,side,btn,cursor,rate),"phrasePlay");
      btn.disabled=!lanes[side].length;
      btn.setAttribute("aria-pressed","false");
    }
    const rates=new Map();
    for(const v of [.75,.5]) {
      const speed=action(controls,String(v).replace(".",",")+"×",()=>{
        player.stop();rate=rate===v?1:v;
        for(const [value,button] of rates) button.setAttribute("aria-pressed",String(rate===value));
      });
      rates.set(v,speed);
      speed.setAttribute("aria-label","Замедлить прослушивание до "+(v*100)+" %");
      speed.setAttribute("aria-pressed",String(rate===v));
    }
    if(timed) node("small",content,"Голубой · раньше   Янтарный · позже   Мятный · в ритме   Коралловый · пропуск или лишняя нота");
    if(!timed) node("p",content,"В режиме ожидания нажатия звучат в темпе эталона. Ритм не оценивается.");
    const details=node("div",content,"","phraseFeedback");
    const detail=node("div",details);
    const title=node("strong",detail);
    const hint=node("p",detail);
    const trainable=canTrain(row,bar,app.doc);
    const goal=Math.max(40,Math.min(100,Math.round(row.tempo*.8/5)*5));
    if(trainable) {
      practiceHint(content,app,bar);
      const drill=action(details,"Повторить 3 раза",()=>app.drill.start(bar.index,row.hand,goal,leadIn),"primaryButton");
      node("span",drill,"Начать с "+goal+" %");
      const label=node("label",content,"","phraseLead");
      const check=/** @type {HTMLInputElement} */ (node("input",label));
      check.type="checkbox";check.checked=leadIn;
      check.onchange=()=>{leadIn=check.checked;};
      node("span",label,"Такт отсчёта перед каждым повтором");
    } else {
      node("small",details,"Тренировка доступна в исходной версии пьесы с нотами в этом такте.");
    }
    const heading=node("div",content,"","studioLine");
    node("strong",heading,"Ноты такта");
    let errorsOnly=bar.errors>0;
    const filter=action(heading,"Только ошибки",()=>{
      errorsOnly=!errorsOnly;
      listPage(0);
    },"phraseFilter");
    filter.hidden=!bar.errors;
    const list=node("div",content,"","phraseNotes");
    const pager=node("div",content,"","studioLine");
    const left=action(pager,"Назад",()=>listPage(offset-limit));
    const count=node("small",pager);
    const right=action(pager,"Дальше",()=>listPage(offset+limit));
    const limit=16;
    let offset=0;
    function select(item) {
      drawComparison(canvas,bar,lanes,item);
      title.textContent=app.pitchName(item.pitch)+" · "+(item.ref?hands[item.ref.hand]:"Лишнее нажатие");
      hint.textContent=noteHint(item,row.mode)+expressionHint(item);
      for(const btn of list.children) btn.setAttribute("aria-pressed",String(btn.dataset.key===String(bar.events.indexOf(item))));
    }
    function listPage(from,focus=null) {
      const entries=errorsOnly?bar.events.filter(e=>e.kind!=="hit"):bar.events;
      offset=from;
      pager.hidden=entries.length<=limit;
      count.textContent=Math.floor(from/limit)+1+" / "+Math.ceil(entries.length/limit);
      left.disabled=!from;right.disabled=from+limit>=entries.length;
      filter.setAttribute("aria-pressed",String(errorsOnly));
      list.replaceChildren();
      for(const item of entries.slice(from,from+limit)) {
        const key=action(list,"",()=>{
          player.stop();
          select(item);
          app.audio.playNote(item.pitch,.32,82);
        },"phraseEvent "+item.kind);
        key.dataset.key=String(bar.events.indexOf(item));
        node("small",key,clock(item.time));
        node("strong",key,app.pitchName(item.pitch));
        node("span",key,item.ref?.hand==="left"?"Л":item.ref?"П":"·");
        node("span",key,timingLabel(item,row.mode));
      }
      select(focus || entries[from]);
    }
    canvas.onclick=event=>{
      const box=canvas.getBoundingClientRect();
      const x=(event.clientX-box.left)/box.width, y=2*(event.clientY-box.top)/box.height;
      const which=y<1?"ref":"actual";
      let closest,dist=Infinity;
      for(const item of bar.events) {
        const n=item[which];
        if(!n) continue;
        const gap=Math.hypot((lanes.x(n)-x)*box.width,(lanes.y(n)-y%1)*box.height/2);
        if(gap<dist) {dist=gap;closest=item;}
      }
      if(!closest) return;
      errorsOnly=false;
      listPage(Math.floor(bar.events.indexOf(closest)/limit)*limit,closest);
    };
    listPage(0);
  }
  show(index);
  node("small",summary,row.expression?"Для MIDI показаны сила нажатия и измеренные удержания. Для сохранения выберите запись дубля.":row.live?"Нажатия показаны по текущей попытке. Звук восстановлен по времени нажатия. Для сохранения длительностей выберите «Записать исполнение».":"Разбор сохранённого дубля. Время указано от начала записи.");
}
