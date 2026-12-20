import {jobAuthHeaders} from "../audio-import.js";
import {node,action} from "./elements.js";
import {phrasePlayer} from "./phrase-audio.js";
import {sourceFile} from "./source.js";

export function comparison(box,app,score,info,getNotes){
  const map=score.map;
  const src=sourceFile(app.doc.song);
  const start=src?.start??0;
  const max=map.beatToSeconds(app.doc.endBeat()||score.bars.at(-1).b);
  const player=phrasePlayer(app);
  const strip=node("div",box,"","pianoStrip");
  const canvas=/** @type {HTMLCanvasElement} */(node("canvas",strip));
  canvas.width=1140;canvas.height=124;canvas.setAttribute("aria-hidden","true");
  function paint(notes){
    const ctx=canvas.getContext("2d");
    ctx.clearRect(0,0,1140,124);
    const x=beat=>1140*map.beatToSeconds(beat)/max;
    for(const bar of score.bars){
      ctx.fillStyle=bar.review?"#e5bd7438":"#ffffff12";ctx.fillRect(x(bar.a),0,1.5,124);
    }
    for(const n of notes){
      ctx.fillStyle=n.generated?"#f6bc72":n.hand==="right"?"#c7a6ff":"#6bdcc9";
      const y=Math.max(6,Math.min(112,62-(n.pitch-60)*1.75));
      ctx.fillRect(x(n.startBeat),y,Math.max(3,x(n.startBeat+n.durationBeats)-x(n.startBeat)-1),6);
    }
  }
  const bar=/** @type {HTMLInputElement} */(node("input",strip,"","listenBar"));
  bar.type="range";bar.step=".01";bar.min="0";bar.max=String(max);
  bar.setAttribute("aria-label","Общая позиция прослушивания");
  const time=node("small",box);
  const clock=seconds=>Math.floor(seconds/60)+":"+String(Math.floor(seconds%60)).padStart(2,"0");
  function position(t) {
    bar.value=String(t);
    strip.style.setProperty("--at",Math.min(100,100*t/max)+"%");
    time.textContent=clock(t)+" / "+clock(max)+" · Такт "+(1+app.doc.barIndexAtBeat(map.secondsToBeat(t)));
  }
  const group=node("div",box,"","pianoButtons");
  const label=node("label",box,"","applyAgain");
  const loop=/** @type {HTMLInputElement} */(node("input",label));
  loop.type="checkbox";node("span",label,"Повторять фразу по кругу");
  const cursor=node("span",box,"","pianoCursor");
  const original=new Audio();
  original.onplaying=()=>app.clock?.start("listen");
  original.onpause=()=>app.clock?.stop("listen");
  let url="",request=0,pending,stopAt=max,loopStart=0;
  function stop() {
    request++;
    pending?.abort();
    original.pause();stopAt=max;loopStart=0;
    player.stop();
    originalButton.setAttribute("aria-pressed","false");
    sourceControl.setAttribute("aria-pressed","false");
  }
  const originalButton=action(group,"Оригинал",()=>sourceExcerpt(originalButton,bar.valueAsNumber,max));
  let sourceControl=originalButton;
  let repeatAudio=false;
  async function sourceExcerpt(button,from,until,short=false){
    const playing=!original.paused&&button===sourceControl;
    sourceControl.setAttribute("aria-pressed","false");
    sourceControl=button;
    stop();
    if(playing)return;
    const id=request;
    try{
      if(!url) {
        let blob=src?.file;
        if(!blob) {
          pending=new AbortController();
          const response=await fetch("/api/files/"+encodeURIComponent(info.job)+"/preview.wav",
            {cache:"no-store",headers:jobAuthHeaders(info.job,info.capability),signal:pending.signal});
          if(!response.ok)throw Error();
          blob=await response.blob();
        }
        if(id!==request)return;
        url=URL.createObjectURL(blob);
        original.src=url;
      }
      stopAt=until;loopStart=from;repeatAudio=short;
      original.currentTime=start+from;
      await original.play();
      if(id===request)button.setAttribute("aria-pressed","true");
    }catch{if(id===request)app.notify("Исходник недоступен. Откройте аудиофайл для сравнения.");}
  }
  originalButton.disabled=!src?.file&&!info?.job;
  originalButton.setAttribute("aria-pressed","false");
  function restartSource(){
    if(repeatAudio&&loop.checked&&stopAt-loopStart>.04&&original.duration>start+loopStart+.04){
      original.currentTime=start+loopStart;
      void original.play().catch(stop);
    }else{const restart=loopStart;stop();position(restart);}
  }
  original.ontimeupdate=()=>{
    if(original.paused)return;
    const t=original.currentTime-start;
    if(t>=stopAt||src?.end!=null&&original.currentTime>=src.end)restartSource();
    else position(Math.max(0,t));
  };
  original.onended=restartSource;
  function excerpt(button,notes,from,until,speed=1,short=false){
    const playing=button.getAttribute("aria-pressed")==="true";
    stop();
    if(playing)return;
    position(from);
    const music=[];
    for(const n of notes){
      const t=Math.min(until,map.beatToSeconds(n.startBeat+n.durationBeats));
      const time=Math.max(from,map.beatToSeconds(n.startBeat));
      if(time<t)music.push({pitch:n.pitch,velocity:n.velocity,time,length:t-time});
    }
    const play=()=>player.play({music,start:from,duration:until-from},"music",button,cursor,speed,position,()=>{
      if(short&&loop.checked&&until-from>.04&&!document.hidden)void play();
      else if(short)position(from);
    });
    void play();
  }
  for(const [index,label] of ["Распознано","Для пианино"].entries()){
    const button=action(group,label,()=>{
      excerpt(button,index?getNotes():score.notes,bar.valueAsNumber>=max-.1?0:bar.valueAsNumber,max);
    });
    button.setAttribute("aria-pressed","false");
  }
  bar.oninput=()=>{stop();position(bar.valueAsNumber);};
  const hidden=()=>{if(document.hidden)stop();};
  document.addEventListener("visibilitychange",hidden);
  app.disposeWithPanel(()=>{
    stop();document.removeEventListener("visibilitychange",hidden);
    original.onended=original.ontimeupdate=null;
    original.removeAttribute("src");original.load();
    if(url)URL.revokeObjectURL(url);
  });
  position(0);
  const phrase=(button,notes,first,last,speed=1)=>excerpt(button,notes,
    map.beatToSeconds(score.bars[first].a),map.beatToSeconds(score.bars[last].b),speed,true);
  const source=(button,first,last)=>sourceExcerpt(button,map.beatToSeconds(score.bars[first].a),map.beatToSeconds(score.bars[last].b),true);
  return {stop,paint,phrase,source,hasSource:!originalButton.disabled,position:()=>bar.valueAsNumber,strip,time,seek:beat=>{stop();position(map.beatToSeconds(beat));}};
}
