import {scope} from "./import-cache.js";
import {followScore,groupsFor} from "./follower.js";
import {otherHand,noteSeconds} from "./duet-score.js";
import {node,action} from "./elements.js";
import {pitchName} from "../piano-utils.js";

const generation=-820;
export function rehearsal(parent,app,options){
  const {audio,doc}=app;
  let pulse=0,current=null,alarm=0,delay=0,serial=0;
  const area=node("section",parent,"","rehearsal");
  const trigger=action(area,"Репетировать со мной",launch);
  node("small",area,"Дуэт следует за вашими нотами. Подключите MIDI или нажимайте клавиши ниже. Репетиция с помощью · без зачёта.");
  const recent=node("details",area);
  const key=()=>"piano:rehearsal:20:"+scope()+":"+doc.documentId;
  const history=()=>{try{const data=JSON.parse(localStorage.getItem(key()));return Array.isArray(data)?data.slice(-12):[];}catch{return [];}};
  function display(){
    const rows=history();recent.hidden=!rows.length;recent.replaceChildren();
    node("summary",recent,"История репетиций · на устройстве");
    for(const r of rows.reverse())if(r)node("small",recent,new Date(r.at).toLocaleString("ru-RU")+" · с помощью · "+
      (r.done?"до конца":"до такта "+r.bar)+" · без зачёта");
  }
  function log(run){
    const count=run?.tracker.position();
    if(!count||run.logged||key()!==run.key)return;
    run.logged=true;
    const row={at:Date.now(),done:!!run.done,bar:1+doc.barIndexAtBeat(run.groups[count-1].beat)};
    try{localStorage.setItem(key(),JSON.stringify([...history(),row].slice(-12)));display();}catch{}
  }
  display();
  const frame=node("div",area,"","followPanel");
  const message=node("strong",frame);message.setAttribute("role","status");
  const detail=node("small",frame);
  const keys=node("div",frame,"","followKeys");
  const pick=node("div",frame,"","pianoButtons");
  const commands=node("div",frame,"","pianoButtons");
  function label(i){
    const bar=doc.barIndexAtBeat(current.groups[i].beat);
    const tags=doc.provenance?.piano17?.tags;
    const name=Array.isArray(tags)&&tags.find(t=>t?.first<=bar&&bar<=t.last)?.title;
    return "Такт "+(bar+1)+(name?" · "+name:"");
  }
  const hush=()=>{
    clearTimeout(alarm);clearTimeout(delay);
    if(audio.context)audio.releaseVoices({generation});
    clearTimeout(pulse);app.clock.stop("duet");
  };
  function stop(){
    serial++;if(current){log(current);hush();}
    if(current&&app.midiProbe===attack){app.midiProbe=null;app.midiRelease=null;}
    current=null;frame.hidden=true;trigger.hidden=false;
  }
  function hint(i){
    keys.replaceChildren();pick.replaceChildren();
    if(!current.groups[i])return;
    const notes=current.groups[i].keys;
    message.textContent=label(i)+" · "+notes.map(pitchName).join(" + ");
    for(const pitch of notes)action(keys,pitchName(pitch),()=>attack(pitch,80));
  }
  function cue(i){
    hush();current.tracker.select(i);hint(i);
    detail.textContent="Сыграйте отмеченный аккорд, чтобы продолжить.";
  }
  function attack(pitch,velocity){
    const run=current;
    if(!run||document.hidden||run.done)return;
    const {groups,tracker,partner,time,end}=run;
    const now=audio.context.currentTime;
    const step=tracker.attack([pitch],now);
    audio.playNote(pitch,.24,velocity||75);
    if(!step)return;
    if(step.choices){
      hush();keys.replaceChildren();pick.replaceChildren();
      message.textContent="Уточните место в пьесе";
      detail.textContent="Выберите вступление. Сопровождение ждёт.";
      for(const i of step.choices)action(pick,label(i)+" · "+groups[i].keys.map(pitchName).join("+")+" №"+(i+1),()=>cue(i));
      return;
    }
    clearTimeout(alarm);clearTimeout(delay);
    const {index,factor}=step;
    const a=groups[index].at,b=groups[index+1]?.at??time(end);
    const future=partner.filter(n=>time(n.startBeat)>=a-.035&&time(n.startBeat)<b-.035);
    const volume=options().volume;
    clearTimeout(pulse);
    app.clock.start("duet",false);
    // Count the played group, not the time spent waiting at the next cue.
    pulse=window.setTimeout(()=>app.clock.stop("duet"),Math.max(60,(b-a)/factor*1000));
    let at=0;
    function schedule(){
      if(!current||current!==run)return;
      const elapsed=audio.context.currentTime-now;
      while(at<future.length){
        const n=future[at],offset=Math.max(0,(time(n.startBeat)-a)/factor);
        if(offset>elapsed+.09){delay=window.setTimeout(schedule,24);return;}
        if(volume&&offset>elapsed-.12)audio.scheduleNoteAt(n.pitch,{
          startTime:Math.max(now+offset,audio.context.currentTime+.005),
          durationSec:noteSeconds(n,doc,end,factor),velocity:Math.max(1,Math.round(n.velocity*volume/100)),generation});
        at++;
      }
    }
    schedule();
    detail.textContent="Сопровождение · "+Math.round(factor*100)+" % · с помощью";
    if(step.done){
      run.done=true;log(run);keys.replaceChildren();message.textContent="Репетиция завершена · без зачёта";
    }else hint(index+1);
    alarm=window.setTimeout(()=>{
      hush();
      if(!run.done)detail.textContent="Жду вашу партию · начните с указанной ноты";
    },Math.max(300,(b-a)/factor*1000+600));
  }
  async function launch(){
    stop();
    const {score,hand,speed,preview}=options();
    if(!score?.playable)return;
    preview.stop();
    const token=serial;
    try{await audio.resume();}catch{app.notify("Проверьте доступ к звуку.");return;}
    if(serial!==token||!area.isConnected)return;
    const time=b=>doc.timeMap.beatToSeconds(b);
    const groups=groupsFor(score[hand],time);
    current={key:key(),score,groups,tracker:followScore(groups,speed),time,end:score.end,partner:score[otherHand(hand)]};
    trigger.hidden=true;frame.hidden=false;
    app.midiProbe=attack;app.midiRelease=current.tracker.release;cue(0);message.tabIndex=-1;message.focus();
  }
  action(commands,"Послушать начало",()=>{
    const run=current;
    const i=Math.min(run.tracker.position(),run.groups.length-1);
    if(!run.done)for(const k of run.groups[i].keys)audio.playNote(k,.45,76);
  });
  action(commands,"С начала",launch);
  action(commands,"Без сопровождения",()=>{
    const {score,speed,solo}=options();stop();solo(score,Math.round(speed*100));
  });
  action(commands,"Закрыть репетицию",()=>{stop();trigger.focus();});
  const hidden=()=>{if(document.hidden)stop();};
  document.addEventListener("visibilitychange",hidden);
  window.addEventListener("piano:port-lost",stop);
  app.disposeWithPanel(()=>{stop();document.removeEventListener("visibilitychange",hidden);
    window.removeEventListener("piano:port-lost",stop);});
  stop();
  return {stop,enable:value=>{trigger.disabled=!value;}};
}
