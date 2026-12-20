// Preview belongs to its own audio generation. The practice transport stays
// paused while the student compares either row at the same playback speed.
const generation=-742;
const colour={miss:"#ff958c",extra:"#ff958c",hit:"#68e5ce",early:"#86caff",late:"#ffce85"};

export function phraseLanes(events) {
  const reference=[],played=[];
  let first=Infinity,last=0,low=108,high=21;
  for(const e of events) {
    if(e.ref) reference.push(e.ref);
    if(e.actual) played.push(e.actual);
    for(const n of [e.ref,e.actual]) if(n) {
      first=Math.min(first,n.time);
      last=Math.max(last,n.time+n.length);
      low=Math.min(low,n.pitch);
      high=Math.max(high,n.pitch);
    }
  }
  played.sort((a,b)=>a.time-b.time);
  reference.sort((a,b)=>a.time-b.time);
  const start=Math.max(0,first-.12);
  const duration=Math.max(.5,last-start+.1);
  const x=n=>(n.time-start)/duration;
  const y=n=>.5+((high+low)*.5-n.pitch)/Math.max(10,high-low)*.74;
  return {reference,played,start,duration,x,y};
}

export function drawComparison(canvas,bar,lanes,selected) {
  const c=canvas.getContext("2d");
  const w=canvas.width, h=canvas.height/2;
  c.clearRect(0,0,w,2*h);
  for(let i=1;i<8;i++) {
    c.fillStyle=i%2?"#ffffff09":"#ffffff16";
    c.fillRect(i*w/8,0,1,2*h);
  }
  for(const item of bar.events) {
    const {ref,actual,kind}=item;
    if(ref && actual) {
      c.beginPath();
      c.moveTo(lanes.x(ref)*w,lanes.y(ref)*h);
      c.lineTo(lanes.x(actual)*w,(lanes.y(actual)+1)*h);
      c.strokeStyle=selected===item?"#ece9ff9c":"#ffffff1a";c.lineWidth=2;c.stroke();
    }
    for(const [which,n] of [ref,actual].entries()) {
      if(!n) continue;
      const left=lanes.x(n)*w, top=(lanes.y(n)+which)*h;
      const span=Math.min(w-left,Math.max(9,n.length/lanes.duration*w));
      const ink=which===1 || kind==="miss"?colour[kind]:"#c4a9ff";
      c.fillStyle=ink;
      const height=n.midi ? 6+8*n.velocity/127 : 10;
      c.beginPath();c.roundRect(left,top-height/2,span,height,4);
      if(kind==="miss") {
        c.strokeStyle=ink;c.lineWidth=2;c.stroke();
      } else c.fill();
      if(selected===item) {
        c.strokeStyle="#fff";c.lineWidth=2;
        c.beginPath();c.roundRect(left-3,top-9,span+6,18,6);c.stroke();
      }
    }
  }
}

export function phrasePlayer(app) {
  const {audio}=app;
  let request=0,timer=0,frame=0,cleanup;
  function stop() {
    request++;
    clearInterval(timer);cancelAnimationFrame(frame);
    if(cleanup) {
      app.clock?.stop("listen");
      audio.releaseVoices({generation});
      cleanup();cleanup=null;
    }
  }
  async function play(lanes,side,button,cursor,speed,position=null,finished=null) {
    const repeat=button.getAttribute("aria-pressed")==="true";
    stop();
    if(repeat) return;
    const token=request;
    try {
      await audio.resume();
      if(token!==request) return;
      const context=audio.context;
      app.clock?.start("listen");
      const start=context.currentTime+.05;
      const events=lanes[side];
      let i=0;
      cleanup=()=>{
        button.setAttribute("aria-pressed","false");
        cursor.hidden=true;
      };
      button.setAttribute("aria-pressed","true");
      cursor.hidden=false;
      const tick=()=>{
        if(token!==request) return;
        const now=context.currentTime;
        while(i<events.length) {
          const n=events[i];
          const startTime=start+(n.time-lanes.start)/speed;
          if(startTime>now+.22) break;
          i++;
          if(startTime<now-.12) continue;
          audio.scheduleNoteAt(n.pitch,{startTime,durationSec:n.length/speed,velocity:n.velocity,generation});
        }
        if(now>start+lanes.duration/speed){stop();finished?.();}
      };
      const animate=()=>{
        if(token!==request) return;
        const ratio=Math.max(0,Math.min(1,(context.currentTime-start)*speed/lanes.duration));
        cursor.style.left=100*ratio+"%";
        position?.(lanes.start+ratio*lanes.duration);
        frame=requestAnimationFrame(animate);
      };
      tick();animate();
      timer=window.setInterval(tick,50);
    } catch {
      if(token===request) {stop();app.notify("Нажмите кнопку ещё раз, чтобы включить звук.");}
    }
  }
  const hidden=()=>{if(document.hidden)stop();};
  document.addEventListener("visibilitychange",hidden);
  app.disposeWithPanel(()=>{stop();document.removeEventListener("visibilitychange",hidden);});
  return {play,stop};
}
