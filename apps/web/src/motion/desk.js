import {dress} from "./catalog.js";
import {readableTitle} from "../ux-format.js";
import {loadHistory,dayKey} from "../practice-history.js";
import {overview,eventsFor,unionEvents} from "../studio/journal.js";
import {diaryEvents,diaryZone,onDiaryChange} from "../studio/diary.js";
import {scope} from "../studio/import-cache.js";
import {node,action} from "../studio/elements.js";
import {workbench} from "./workbench.js";
import {icon} from "./icons.js";

const byId=id=>document.getElementById(id);
const duration=s=>s<60?Math.floor(s)+" с":Math.floor(s/60)+" мин";
const percent=n=>n==null?"—":Math.round(n)+" %";

export function activityWeek(rows,now=new Date(),zone=null) {
  const fmt=zone?new Intl.DateTimeFormat("sv-SE",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}):null;
  const today=fmt?new Date(fmt.format(now)+"T12:00:00"):now;
  const days=Array.from({length:7},(_,i)=>{
    const d=new Date(today.getFullYear(),today.getMonth(),today.getDate()-6+i,12);
    return {key:dayKey(d),d,seconds:0,count:0,hits:0,samples:0};
  });
  const lookup=new Map(days.map(d=>[d.key,d]));
  for(const r of rows) {
    const at=new Date(r.at);
    if(!Number.isFinite(+at) || at>now) continue;
    const day=lookup.get(fmt?fmt.format(at):dayKey(at));
    if(!day)continue;
    day.count++;
    if(Number.isFinite(r.seconds)&&r.seconds>=0)day.seconds+=r.seconds;
    const accuracy=Number(r.accuracy);
    if(!r.partial && r.accuracy!=null && Number.isFinite(accuracy) && accuracy>=0 && accuracy<=100) {
      day.samples++;day.hits+=accuracy;
    }
  }
  const total=field=>days.reduce((sum,d)=>sum+d[field],0);
  return {days,seconds:total("seconds"),count:total("count"),
    accuracy:total("samples")?total("hits")/total("samples"):null};
}

function progress(host,app) {
  const week=node("section",host,"","onlyMotion activityWeek");
  host.prepend(week);
  const header=node("div",week,"","weekHeading");
  node("h2",header,"За 7 дней");
  action(header,"За месяц",()=>app.studio.open("month"));
  const scores=node("div",week,"","weekTotals");
  const values=["Время игры","Попытки","Точность"].map(label=>{
    const item=node("div",scores);
    node("span",item,label);
    return node("strong",item);
  });
  const graph=node("div",week,"","activityBars");
  graph.setAttribute("role","group");
  graph.setAttribute("aria-label","Время игры за семь дней");
  const caption=node("p",week,"","activityDay");
  caption.setAttribute("aria-live","polite");
  const source=node("small",week);
  let active="",snapshot="";
  return ()=>{
    if(host.hidden || app.elements.shell.classList.contains("sidebarCollapsed") || !app.prefs.enabled)return;
    let history;
    try {history=loadHistory(localStorage);} catch {history=[];}
    const local=scope()==="local";
    const zone=local?null:diaryZone();
    source.textContent=(local?"На этом устройстве":"Дневник аккаунта"+(zone?" · "+zone:""))+" · точность по завершённым проходам";
    if(!local)history=unionEvents([eventsFor(history),diaryEvents(),...overview().map(i=>i.journal?.events)])
      .map(([,at,seconds,done,accuracy])=>({at,seconds,partial:!done,accuracy}));
    const stats=activityWeek(history,new Date(),zone);
    const key=JSON.stringify(stats.days);
    if(key===snapshot)return;
    snapshot=key;
    values[0].textContent=duration(stats.seconds);
    values[1].textContent=String(stats.count);
    values[2].textContent=percent(stats.accuracy);
    const peak=Math.max(1,...stats.days.map(d=>d.seconds));
    const focus=graph.contains(document.activeElement);
    graph.replaceChildren();
    const choose=d=>{
      active=d.key;
      for(const btn of graph.children)btn.setAttribute("aria-pressed",String(btn.getAttribute("data-key")===d.key));
      caption.textContent=!stats.count?"Сыграйте фрагмент, чтобы увидеть первый результат.":
        d.d.toLocaleDateString("ru-RU",{day:"numeric",month:"long"})+" · "+(d.count?
          duration(d.seconds)+" · Попытки "+d.count+(d.samples?" · "+percent(d.hits/d.samples):""):"Без занятий");
    };
    for(const d of stats.days) {
      const b=action(graph,"",()=>choose(d));
      b.dataset.key=d.key;
      b.setAttribute("aria-label",d.d.toLocaleDateString("ru-RU",{day:"numeric",month:"long"})+" · "+duration(d.seconds));
      const rail=node("i",b);
      const fill=node("i",rail,"",d.count?"hasPlay":"");
      fill.style.height=(d.count?Math.max(9,d.seconds*100/peak):6)+"%";
      node("span",b,d.d.toLocaleDateString("ru-RU",{weekday:"short"}));
      if(focus && active===d.key)b.focus({preventScroll:true});
    }
    choose(stats.days.find(d=>d.key===active)??stats.days.at(-1));
  };
}

function fileActions(parent) {
  for(const [id,mark,description] of [
    ["saveProjectButton","save","Ноты, изменения и прогресс"],
    ["shareCopy","share","Для передачи другому музыканту"],
    ["personalCopy","lock","Все занятия · только для вас"],
    ["loadProjectButton","folder","Восстановить из файла проекта"],
    ["openArrangement","code","Партии и аккорды из файла"],
    ["exportMidiButton","music","Для плеера или секвенсора"],
    ["exportJsonButton","code","Редактируемые партии и аккорды"],
    ["exportReportButton","chart","Результаты по фрагментам"],
  ]) {
    const b=byId(id);
    b.classList.add("fileChoice");
    const emblem=node("i",b,"","onlyMotion fileEmblem");
    emblem.innerHTML=icon(mark);
    b.prepend(emblem);
    const info=node("small",b,description,"onlyMotion");
    info.setAttribute("aria-hidden","true");
    const arrow=node("i",b,"","onlyMotion fileArrow");
    arrow.innerHTML=icon(id.startsWith("export")?"download":"chevron");
  }
  const hero=node("div",parent,"","onlyMotion scoreIdentity");
  parent.prepend(hero);
  node("span",hero);
  const text=node("div",hero);
  const name=node("strong",text);
  const details=node("small",text);
  return (app)=>{
    const {doc}=app;
    name.textContent=doc.song?.title?readableTitle(doc.song.title):"Откройте пьесу";
    dress(hero,doc.song?.title??"");
    details.textContent=doc.arrangement?"Нот в аранжировке · "+(doc.arrangement.leftHand.length+doc.arrangement.rightHand.length):"Выберите файл проекта";
  };
}

export function createDesk(app) {
  const {elements:el,doc}=app;
  const panel=byId("sidePanel"),tabs=panel.querySelector(".panelTabs");
  const top=node("header",panel,"","onlyMotion deskHeader");
  panel.prepend(top);
  const heading=node("div",top);
  const label=node("span",heading,"","deskKicker");
  const title=node("h2",heading);
  const practice=byId("panelPractice"),song=byId("panelSong"),files=byId("panelFiles");
  for(const [id,symbol,caption] of [["tabPractice","chart","Прогресс"],["tabSong","sliders","Редактор"],["tabFiles","folder","Файлы"]]) {
    const b=byId(id);
    const original=node("span",b,b.textContent,"classicTabLabel");
    const visual=node("span",b,"","onlyMotion deskTabLabel");
    visual.innerHTML=icon(symbol);
    node("span",visual,caption);
    b.replaceChildren(original,visual);
  }
  const sections=[
    ["hitCount","scoreAttempt","target"],["tutorMessage","scoreAdvice","learn"],
    ["masteredCount","scoreSections","books"],["historySummary","scoreHistory","chart"],["latencyValue","scoreInput","midi"],
    ["rightCount","scoreMetadata","piano"],["keyValue","scoreKey","music"],["reviewIntro","scoreReview","check"],
    ["editorStatus","scoreUndo","sliders"],["audioPreviewList","scoreSource","loud"],
    ["saveProjectButton","projectActions","folder"],["exportMidiButton","exportActions","download"],
  ];
  for(const [key,group,glyph] of sections) {
    const section=byId(key).closest("section");
    section.classList.add(group);
    const h=section.querySelector("h2");
    const sign=node("i",h,"","onlyMotion");
    sign.innerHTML=icon(glyph);
    h.prepend(sign);
  }
  const header=byId("editorStatus").closest("section").querySelector("h2");
  const original=header.lastChild;
  if(original.nodeType===Node.TEXT_NODE) {
    node("span",header,original.textContent,"classicTabLabel");
    original.remove();
    node("span",header,"Выделение и клавиши","onlyMotion");
  }
  const refreshWeek=progress(practice,app);
  onDiaryChange(refreshWeek);
  const syncSelection=workbench(app,song);
  const fileSummary=fileActions(files);
  const balance=node("div",byId("rightCount").closest("section"),"","onlyMotion handBalance");
  const left=node("span",balance);
  balance.setAttribute("aria-hidden","true");
  const counts=()=>{
    const l=doc.arrangement?.leftHand.length||0,r=doc.arrangement?.rightHand.length||0;
    left.style.width=(l/Math.max(1,l+r))*100+"%";
    balance.hidden=!l&&!r;
  };
  function refresh() {
    if(!app.prefs.enabled || el.shell.classList.contains("sidebarCollapsed"))return;
    const active=practice.hidden?song.hidden?"files":"editor":"progress";
    const order=["progress","editor","files"];
    const changed=panel.dataset.desk!==active;
    if(changed)panel.style.setProperty("--travel",order.indexOf(active)<order.indexOf(panel.dataset.desk)?"-9px":"9px");
    panel.dataset.desk=active;
    title.textContent={progress:"Прогресс",editor:"Редактор нот",files:"Файлы и экспорт"}[active];
    label.textContent=active==="files"||!doc.song?.title?"Студия":readableTitle(doc.song.title);
    if(changed) for(const pane of [practice,song,files])if(!pane.hidden)pane.scrollTop=0;
    if(active==="progress")refreshWeek();
    if(active==="editor"){counts();syncSelection();}
    if(active==="files")fileSummary(app);
  }
  // Keyboard activation of tabs and mouse activation must navigate identically.
  const observer=new MutationObserver(refresh);
  for(const pane of [practice,song,files])observer.observe(pane,{attributes:true,attributeFilter:["hidden"]});
  new MutationObserver(refreshWeek).observe(el.historyChart,{childList:true});
  // Classic view keeps the original tab order and hides the Motion controls.
  const dismiss=byId("motionClose");
  function layout() {
    if(app.prefs.enabled)top.append(dismiss);
    else tabs.append(dismiss);
  }
  let playing=app.state.playing;
  return {
    refresh,layout,
    transport(){
      if(playing===app.state.playing)return;
      playing=app.state.playing;
      syncSelection();
    },
    selection(){
      if(song.hidden || !app.prefs.enabled || el.shell.classList.contains("sidebarCollapsed"))return;
      syncSelection();
      counts();
    },
  };
}
