import { node,action } from "./elements.js";

/** Quieter than this the needle rests: every room hums a little. */
const HUSH=.004;
/** A piano this far off (in cents) is worth a word. */
const OFF_PITCH=8;

/** Where on the scale a loudness lies: −48 dB is the left end, 0 dB the right. */
export const loudness=level=>level>HUSH?Math.min(1,1+Math.log10(level)/2.4):0;

/** An ordinary piano, listened to through the microphone (player/listening.js). */
export function acousticPiano(app) {
  const {listening}=app;

  function render(panel) {
    const block=node("section",panel,"","studioBlock acousticPiano");
    node("h3",block,"Обычное пианино");
    node("p",block,"Приложение слушает инструмент через микрофон: отдельные ноты, аккорды и обе руки. Звук разбирается на этом устройстве, не записывается и никуда не отправляется.");
    const trouble=node("p",block,"","notice");
    trouble.setAttribute("role","alert");
    trouble.hidden=true;
    const toggle=action(block,"",async()=>{
      if(listening.on) {listening.stop();show();return;}
      // The browser may be asking for permission meanwhile.
      toggle.disabled=true;
      const reason=await listening.start();
      toggle.disabled=false;
      trouble.textContent=reason??"";
      trouble.hidden=!reason;
      show();
    });
    const check=node("div",block,"","earCheck");
    const heard=node("p",check,"","earHeard");
    heard.setAttribute("role","status");
    const meter=node("div",check,"","earLevel");
    meter.setAttribute("aria-hidden","true");
    const needle=node("i",meter);
    const tip=node("small",check);
    const row=node("div",check,"","labButtons");
    const play=(name,mode,style)=>{
      const button=action(row,name,()=>{app.prepare();app.setPracticeMode(mode);app.startPlayback();},style);
      button.disabled=!app.doc.song;
    };
    play("Играть с оценкой","practice","primaryButton");
    play("Разобрать по шагам","wait","");
    let level=0;
    function show() {
      toggle.textContent=listening.on?"Отключить микрофон":"Включить микрофон";
      toggle.className=listening.on?"":"primaryButton";
      check.hidden=!listening.on;
      heard.textContent="Сыграйте любую ноту";
      tip.textContent="Положите телефон или ноутбук на пианино или рядом с ним.";
      level=0;needle.style.scale="0 1";
    }
    show();
    app.disposeWithPanel(listening.watch(sound=>{
      if(sound.level!==undefined) {
        level=Math.max(loudness(sound.level),level*.9);
        needle.style.scale=level.toFixed(3)+" 1";
      }
      if(typeof sound.pitch!=="number") return;
      heard.textContent="Слышу: "+app.pitchName(sound.pitch);
      const cents=Math.round(listening.tuningCents);
      if(Math.abs(cents)>=OFF_PITCH)
        tip.textContent="Пианино настроено чуть "+(cents<0?"ниже":"выше")+" обычного. Приложение это учитывает.";
    }));
  }
  return {render,stop:listening.stop,active:()=>listening.on};
}
