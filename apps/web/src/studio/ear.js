import {node,action} from "./elements.js";
import {scope} from "./import-cache.js";
import {phrasePlayer} from "./phrase-audio.js";

const labels={note:"Ноты",interval:"Интервалы",chord:"Аккорды",melody:"Мелодия",rhythm:"Ритм"};
const solfege=["До","До♯","Ре","Ре♯","Ми","Фа","Фа♯","Соль","Соль♯","Ля","Ля♯","Си"];
const distances={1:"Малая секунда",2:"Большая секунда",3:"Малая терция",4:"Большая терция",
  5:"Кварта",6:"Тритон",7:"Квинта",8:"Малая секста",9:"Большая секста",12:"Октава"};
const triads=[["Мажор",[0,4,7]],["Минор",[0,3,7]],["Уменьшённое",[0,3,6]],["Увеличенное",[0,4,8]]];
const directions={
  note:"Послушайте ноту и выберите её название. Можно сыграть на MIDI в любой октаве.",
  interval:"Послушайте две ноты подряд и определите расстояние между ними.",
  chord:"Определите созвучие на слух. Все звуки прозвучат вместе.",
  melody:"Повторите последовательность кнопками или на MIDI. Октава не учитывается.",
  rhythm:"После прослушивания отстучите услышанный ритм. Первое касание задаёт начало.",
};
export function earProblem(kind,level,random=Math.random) {
  const pick=list=>list[Math.floor(random()*list.length)];
  const tones=[[0,4,7],[0,2,4,5,7,9,11],solfege.map((_,i)=>i)][level-1];
  const root=level===1?60:60+pick([0,2,5,7]);
  let tonesToPlay=[],choices=[],answer=[],times=[];
  if(kind==="chord") {
    const options=triads.slice(0,level+1);
    const [name,notes]=pick(options);
    tonesToPlay=notes.map(key=>key+root);times=notes.map(()=>0);
    choices=options.map(o=>o[0]);answer=[name];
  } else if(kind==="interval") {
    const intervals=[[4,7,12],[2,3,4,5,7,12],[1,2,3,4,5,6,7,8,9,12]][level-1];
    const distance=pick(intervals);
    tonesToPlay=[root,root+distance];answer=[distances[distance]];
    choices=intervals.map(d=>distances[d]);
  } else if(kind==="rhythm") {
    times=[0];
    const values=level===1?[.4,.8]:level===2?[.32,.64,.96]:[.26,.39,.52,.78];
    for(let i=0;i<level+2;i++) times.push(times.at(-1)+pick(values));
    tonesToPlay=times.map(()=>67);
  } else {
    tonesToPlay=Array.from({length:kind==="melody"?2+level:1},()=>60+pick(tones));
    choices=tones.map(v=>solfege[v]);
    answer=tonesToPlay.map(v=>solfege[v%12]);
  }
  const events=tonesToPlay.map((pitch,i)=>({pitch,time:times[i]??i*.54,length:kind==="rhythm"?.1:kind==="chord"?1.25:.42,velocity:82}));
  return {kind,choices,answer,events};
}

export function checkRhythm(events,taps) {
  if(events.length!==taps.length || taps.length<2) return {pass:false,ms:null};
  const deviations=events.slice(1).map((n,i)=>Math.abs((taps[i+1]-taps[i])-(n.time-events[i].time)));
  const ms=Math.round(1000*deviations.reduce((sum,x)=>sum+x,0)/deviations.length);
  return {pass:ms<=115 && deviations.every(d=>d<=.2),ms};
}

export function updateEar(prior,ok) {
  const streak=ok?Math.max(0,prior.streak)+1:Math.min(0,prior.streak)-1;
  const change=streak>=3?1:streak<=-2?-1:0;
  return {level:Math.min(3,Math.max(1,prior.level+change)),streak:change?0:streak,
    correct:prior.correct+Number(ok),total:prior.total+1};
}

function stats(key) {
  try {
    const data=JSON.parse(localStorage.getItem(key));
    if(data && [data.level,data.streak,data.correct,data.total].every(Number.isSafeInteger) &&
      data.level>=1 && data.level<=3 && data.correct>=0 && data.correct<=data.total) return data;
  } catch { /* Private browsing. */ }
  return {level:1,streak:0,correct:0,total:0};
}

export function renderEar(panel,app) {
  const player=phrasePlayer(app);
  const profile=scope();
  const header=node("section",panel,"","studioBlock");
  node("h3",header,"Музыкальный слух");
  const types=node("div",header,"","labButtons");
  const card=node("section",panel,"","studioBlock academyLead earCard");
  const statsCache=new Map();
  let receive=null;
  const stop=()=>{player.stop();receive=null;};
  app.disposeWithPanel(()=>{stop();app.earInput=null;});
  app.earInput=pitch=>{if(profile===scope() && panel.isConnected) receive?.(pitch);};
  function draw(kind) {
    stop();
    const key="piano:ear:1:"+JSON.stringify([profile,kind]);
    const prior=statsCache.get(key)??stats(key);
    const task=earProblem(kind,prior.level);
    for(const b of types.children) b.setAttribute("aria-pressed",String(b.textContent===labels[kind]));
    card.replaceChildren();
    const info=node("strong",card,"","academyKicker");
    const count=d=>info.textContent="Уровень "+d.level+" из 3 · Верно "+d.correct+" из "+d.total;
    count(prior);
    node("p",card,directions[kind]);
    const play=action(card,"Послушать",()=>{
      if(play.getAttribute("aria-pressed")==="true") {player.stop();if(!finished) reset();return;}
      if(!finished) reset();
      const end=task.events.at(-1);
      player.play({start:0,reference:task.events,duration:end.time+end.length},"reference",play,cursor,1);
      listening=true;
      inputs.hidden=finished;
      if(!finished) prompt.textContent="Повторите после звучания";
    },"primaryButton clipPreview");
    play.setAttribute("aria-pressed","false");
    const cursor=node("i",play,"","clipCursor");cursor.hidden=true;
    const prompt=node("div",card,"","earPrompt");prompt.setAttribute("role","status");
    const inputs=node("div",card,"","labButtons");
    inputs.hidden=true;
    const next=action(card,"Следующее задание",()=>{draw(kind);card.querySelector("button")?.focus();});
    next.hidden=true;
    const taps=[],played=[];
    let listening=false,finished=false;
    function reset() {
      taps.length=played.length=0;
      prompt.textContent=kind==="rhythm"?"Нажатий 0 из "+task.events.length:"Ваш ответ";
    }
    function submit(ok,detail) {
      if(finished || profile!==scope()) return;
      stop();finished=true;
      const result=updateEar(prior,ok);
      statsCache.set(key,result);count(result);
      let warning="";
      try {localStorage.setItem(key,JSON.stringify(result));} catch {warning=" Статистика доступна до закрытия окна.";}
      inputs.hidden=true;next.hidden=false;
      const change=result.level>prior.level?" Следующий уровень.":result.level<prior.level?" Упростим следующее задание.":"";
      prompt.textContent=(ok?"Верно. ":"Попробуйте ещё. ")+detail+change+warning;
      prompt.classList.add(ok?"auditGain":"auditWorse");next.focus({preventScroll:true});
    }
    function answer(text) {
      if(!listening || finished) return;
      player.stop();
      if(kind==="rhythm") {
        taps.push(performance.now()/1000);
        app.audio.playNote(67,.08,84);
        prompt.textContent="Нажатий "+taps.length+" из "+task.events.length;
        if(taps.length===task.events.length) {
          const result=checkRhythm(task.events,taps);
          submit(result.pass,"Среднее отклонение интервалов · "+result.ms+" мс.");
        }
      } else {
        played.push(text);prompt.textContent=played.join(" · ");
        if(kind==="melody" || kind==="note") app.audio.playNote(60+solfege.indexOf(text),.21,76);
        if(played.length===task.answer.length) {
          const ok=played.every((v,i)=>v===task.answer[i]);
          submit(ok,(ok?"":"Ваш ответ — "+played.join(" · ")+". ")+"Звучало — "+task.answer.join(" · ")+".");
        }
      }
    }
    if(kind==="rhythm") action(inputs,"Отстучать ритм",()=>answer(null),"tapBeat");
    else for(const text of task.choices) action(inputs,text,()=>answer(text));
    if(kind==="melody" || kind==="rhythm") action(inputs,"Начать ответ заново",reset);
    receive=pitch=>{
      if(!listening || finished || play.getAttribute("aria-pressed")==="true") return;
      if(kind==="rhythm") answer(null);
      else if(kind==="note" || kind==="melody") answer(solfege[pitch%12]);
    };
    node("small",card,"Три верных ответа подряд повышают уровень, две ошибки снижают. Результаты хранятся в этом браузере отдельно для каждого профиля и упражнения.");
  }
  for(const [key,label] of Object.entries(labels)) action(types,label,()=>draw(key));
  draw("note");
}
