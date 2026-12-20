import {clientVersion} from "./version.js";
import {action,node} from "./elements.js";
import {scope} from "./import-cache.js";
import {learner,nextLesson,levels,styles,goals,durations,pieces,updateLearner,syncLearner} from "./learner.js";
import {icon} from "../motion/icons.js";

export function renderHub(panel,app,refreshDay=()=>{}) {
  const owner=scope();
  const block=node("section",panel,"","studioBlock learnerHub");
  function draw() {
    const p=learner(),next=nextLesson(p);
    block.replaceChildren();
    const lead=action(block,"",()=>app.open("course"),"courseEntry");
    node("small",lead,"Курс   ·   "+styles[p.style]+"   ·   "+(next?"Шаг "+next+" из 8":"Пройден"),"academyKicker");
    node("strong",lead,next===1?"Сыграйте первую ноту":"«"+pieces[p.style]+"»");
    node("span",lead,"›").setAttribute("aria-hidden","true");
    const list=node("nav",block,"","hubLinks");
    list.setAttribute("aria-label","Настройки и результаты");
    for(const [page,label,symbol] of [["profile","Профиль","hand"],["month","За месяц","chart"],["device","Устройство","settings"]]) {
      const b=action(list,"",()=>app.open(page));b.dataset.hub=page;
      node("i",b).innerHTML=icon(symbol);
      node("span",b,label);
    }
    if(p.changed) {
      const advice={piece:["К курсу","course"],time:["К метроному","device"],ear:["Тренировать слух","ear"]}[p.goal];
      const row=node("div",block,"","studioLine");
      node("small",row,goals[p.goal]+" · "+p.minutes+" мин в день");
      action(row,advice[0],()=>app.open(advice[1]));
    }
  }
  draw();
  if(owner!=="local") {
    const previous=JSON.stringify(learner());
    void syncLearner().then(ok=>{
      if(ok && block.isConnected && scope()===owner && previous!==JSON.stringify(learner())) {draw();refreshDay();}
    });
  }
}

export function renderProfile(panel,app) {
  const who=scope();
  let p=learner(),edited=false;
  const head=node("section",panel,"","studioBlock academyLead");
  node("small",head,"Piano Trainer "+clientVersion,"academyKicker");
  node("h3",head,"Мой профиль");
  const hint=node("p",head);
  const form=node("section",panel,"","studioBlock profileForm");
  const status=node("small",panel);
  status.setAttribute("role","status");
  const controls=[];
  function display() {
    hint.textContent="Ваша пьеса — «"+pieces[p.style]+"». "+({new:"Начнём с 55",return:"Начнём с 70",regular:"Начнём с 85"})[p.level]+
      " ударов в минуту. "+({time:"Включите метроном для работы над ритмом.",piece:"Пройдите восемь шагов от первой ноты до игры двумя руками.",ear:"Перед игрой попробуйте распознать интервал на слух."})[p.goal];
    for(const {b,key,value} of controls) b.setAttribute("aria-pressed",String(p[key]===value));
  }
  for(const [key,title,options] of /** @type {[string,string,object][]} */([
    ["level","Опыт",levels],["style","Музыка",styles],["goal","Цель",goals],
    ["minutes","Минут в день",Object.fromEntries(durations.map(m=>[m,String(m)]))],
  ])) {
    const group=node("div",form,"","learnerOptions");
    group.setAttribute("role","group");group.setAttribute("aria-label",title);
    node("strong",group,title);
    const list=node("div",group);
    for(const [id,label] of Object.entries(options)) {
      const value=key==="minutes"?Number(id):id;
      const b=action(list,label,()=>{edited=true;p[key]=value;display();});
      controls.push({b,key,value});
    }
  }
  const row=node("div",form,"","labButtons");
  action(row,"Сохранить профиль",()=>{
    if(scope()!==who) return app.open("home");
    const ok=updateLearner({...p,changed:Math.max(Date.now(),learner().changed+1)});
    app.open("home");
    app.notify(ok?"Профиль сохранён на устройстве.":"Профиль доступен в этой вкладке.");
  },"primaryButton");
  action(row,"Отмена",()=>app.open("home"));
  display();
  if(who==="local") status.textContent="Профиль и шаги курса сохраняются здесь. Войдите в свою учётную запись для занятий на разных устройствах.";
  else {
    status.textContent="Проверяем данные на Mac mini…";
    void syncLearner().then(ok=>{
      if(!status.isConnected || scope()!==who) return;
      if(ok && !edited) {p=learner();display();}
      status.textContent=ok?"Профиль и пройденные шаги доступны на ваших устройствах.":"Пока на этом устройстве. Повторим синхронизацию при открытии «Моего дня».";
    });
  }
}
