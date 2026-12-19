import {watchQueue} from "../studio/queue-draft.js";
import {learner,nextLesson} from "../studio/learner.js";
import {sessionCursor,onDiaryChange} from "../studio/diary.js";
import {courseExercise} from "../studio/course.js";
import {action,node,rangeName} from "../studio/elements.js";
import {expiredOwner} from "../auth-client.js";
import {icon} from "./icons.js";
import {recentId} from "../recent-store.js";

const demoId=recentId("example","clair");

// Keep the transport dedicated to the open score. A separate, dismissible
// control opens the saved block, including a library piece from another device.
export function lessonEntry(app) {
  const {state,doc,elements:el,studio}=app;
  const banner=node("section",el.rollArea,"","lessonEntry");
  banner.setAttribute("aria-label","Занятие на сегодня");
  banner.hidden=true;
  let dismissed=null, busy=false, lastKey="", saved, profile;
  const primary=action(banner,"",async()=>{
    if(busy)return;
    busy=true;primary.disabled=true;
    try {await studio.day.quickStart();}
    finally {busy=false;primary.disabled=false;sync();}
  },"lessonLaunch");
  primary.id="lessonLaunch";
  const glyph=node("span",primary,"","entryGlyph");
  glyph.innerHTML=icon("learn");
  glyph.setAttribute("aria-hidden","true");
  const text=node("span",primary);
  const label=node("strong",text);
  const detail=node("small",text);
  const file=action(banner,"Открыть свою пьесу",()=>el.file.click(),"entryFile");
  const dismiss=action(banner,"×",()=>{
    dismissed=lastKey;banner.hidden=true;
    document.getElementById("play").focus({preventScroll:true});
  },"entryDismiss");
  dismiss.setAttribute("aria-label","Скрыть предложение до следующего входа");
  const login=action(el.rollArea,"Войти снова · изменения на устройстве",()=>studio.open("shelf"),"entryLogin");
  login.hidden=true;

  function sync() {
    const idle=!!(app.prefs.enabled && doc.song && !state.playing && !state.paused && el.resultCard.hidden);
    login.hidden=!idle || !expiredOwner();
    const active=saved && !saved.closed;
    // Loading a user's file should never cover its notes with a course prompt.
    // Listening registers the built-in preview in Recents. It is still the
    // landing page on the next visit, unless the learner edited its notes.
    const preview=doc.song?.title==="Clair de Lune" && !document.body.classList.contains("hasEdits") &&
      (!state.currentRecentId || state.currentRecentId===initialDemo);
    const restored=active && saved.id===initialSession && state.currentRecentId===initialPiece;
    const ready=preview || !!doc.song?.exerciseKind || restored || (active && saved.block!=="course" && !document.body.classList.contains("hasEdits"));
    banner.hidden=!idle || !ready || !login.hidden || dismissed===lastKey ||
      (!active && (!preview || !nextLesson(profile))) || !el.waitPrompt.hidden;
    if(banner.hidden)return;
    const step=active?(saved.block==="course"?saved.index:0):nextLesson(profile);
    const first=!active && step===1;
    const title=step?courseExercise(active?saved:profile,step).title:rangeName(saved.first,saved.last);
    label.textContent=first?"Сыграть первую ноту":active && saved.block==="phrase" && !saved.steps && !saved.elapsed?
      "Разобрать · "+title:"Продолжить · "+title;
    detail.textContent=first?"Курс с нуля · "+profile.minutes+" мин":step?
      "Курс · шаг "+step+" из 8":(saved.mode==="wait"?"Разбор ":"Темп ")+saved.tempo+" % · цель "+saved.target+" % · "+(saved.hand==="left"?"Левая":saved.hand==="right"?"Правая":"Обе руки");
    file.hidden=!first;
  }
  const initialSession=sessionCursor()?.id;
  const initialPiece=app.drafts.last();
  const initialDemo=app.drafts.scopedId(demoId);
  function refresh() {
    saved=studio.day.pending();
    profile=learner();
    lastKey=saved?[saved.route?.ref,saved.score,saved.block,saved.first,saved.steps].join("/"):profile.style;
    sync();
  }
  onDiaryChange(refresh);
  watchQueue(refresh);
  window.addEventListener("pageshow",refresh);
  window.addEventListener("storage",ev=>{
    if(ev.key?.startsWith("piano-trainer:learner:") || ev.key?.startsWith("piano_auth_"))refresh();
  });
  refresh();
  return {sync,refresh};
}
