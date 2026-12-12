import { createTransport } from "../transport.js";
import { noteSeconds,clampVolume } from "./duet-score.js";

// The preview owns a separate clock. During practice only the application's
// main transport schedules the partner. Its messages never enter note input.
const PREVIEW=-744;
const PARTNER=-743;

export function duetSound(audio,doc) {
  let bus=null,volume=60,muted=false;
  let serial=0,interval=0,frame=0,cleanup=null;
  const gain=()=>muted?0:volume/100;
  function mix(level,mute=false) {
    volume=clampVolume(level);muted=mute;
    if(bus && bus.context===audio.context) {
      bus.gain.setTargetAtTime(gain(),audio.context.currentTime,.012);
    }
  }
  function destination() {
    if(!bus || bus.context!==audio.context) {
      bus=audio.context.createGain();
      bus.gain.value=gain();
      bus.connect(audio.output());
    }
    return bus;
  }
  function schedule(events,hand,speed,end,preview=false) {
    if(!audio.context || !(speed>0)) return;
    for(const {note,time} of events) {
      const partner=note.hand!==hand;
      if(!preview && (!partner || hand==="both")) continue;
      if(note.startBeat>=end) continue;
      audio.scheduleNoteAt(note.pitch,{
        startTime:time,velocity:note.velocity,
        durationSec:noteSeconds(note,doc,end,speed),
        generation:preview?PREVIEW:PARTNER,
        destination:partner?destination():null,
      });
    }
  }
  function release() {audio.releaseVoices({generation:PARTNER});}
  function stop() {
    serial++;
    clearInterval(interval);cancelAnimationFrame(frame);
    if(cleanup) {
      audio.releaseVoices({generation:PREVIEW});
      cleanup();cleanup=null;
    }
  }
  async function preview({score,side,hand,speed,button,cursor,notify}) {
    const same=button.getAttribute("aria-pressed")==="true";
    stop();
    if(same) return;
    const token=serial;
    try {
      await audio.resume();
      if(token!==serial) return;
      const clock=audio.context;
      const transport=createTransport({timeMap:doc.timeMap,tempoScale:speed});
      transport.setNotes(side==="both"?[...score.left,...score.right]:score[side]);
      transport.start({beat:score.start,now:clock.currentTime+.045});
      button.setAttribute("aria-pressed","true");
      cursor.hidden=false;
      cleanup=()=>{button.setAttribute("aria-pressed","false");cursor.hidden=true;};
      function tick() {
        if(token!==serial) return;
        const now=clock.currentTime;
        const result=transport.tick(now,{maxBeat:score.end});
        if(result.autoPaused || transport.currentBeat(now)>=score.end) return stop();
        schedule(result.events,hand,speed,score.end,true);
      }
      function draw(){
        if(token!==serial) return;
        cursor.style.left=100*score.fraction(transport.currentBeat(clock.currentTime))+"%";
        frame=requestAnimationFrame(draw);
      }
      interval=window.setInterval(tick,25);
      tick();draw();
    } catch {
      if(token===serial) {stop();notify("Не удалось включить звук. Повторите прослушивание.");}
    }
  }
  return {mix,preview,stop,schedule,release};
}
