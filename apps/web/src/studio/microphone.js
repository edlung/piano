// Local monophonic pitch tracking. Work on a downsampled buffer to keep
// autocorrelation below the rendering budget on mobile browsers.
export function detectPitch(data,rate) {
  let energy=0;
  for(const x of data) energy+=x*x;
  if(energy/data.length<.000045) return null;
  const hi=Math.min(Math.ceil(rate/49)+1,Math.floor(data.length/2)-1);
  const scores=new Float32Array(hi+1);
  let best=0;
  const low=Math.max(2,Math.floor(rate/1450));
  for(let lag=low-1;lag<=hi;lag++){
    let s=0,t=0;
    for(let i=0;i<data.length-hi;i++){
      const a=data[i],b=data[i+lag];
      s+=2*a*b; t+=a*a+b*b;
    }
    scores[lag]=s/Math.max(t,1e-10);
    if(lag>low && scores[lag-1]>=.84 && scores[lag-1]>scores[lag] && scores[lag-1]>scores[lag-2]){
      best=lag-1;
      break;
    }
  }
  if(!best) return null;
  const l=scores[best-1],r=scores[best+1],m=scores[best];
  const period=best+(l-r)/(2*(l-2*m+r));
  const pitch=Math.round(69+12*Math.log2(rate/period/440));
  return pitch>=31 && pitch<=88 ? pitch : null;
}

export function microphone(app,onNote,onRelease) {
  let context,stream,timer,held=null,version=0;
  function release() {
    if (held!=null) onRelease(held);
    held=null;
  }
  function stop() {
    version++;
    clearInterval(timer);
    stream?.getTracks().forEach(t=>t.stop());
    stream=null;
    context?.close().catch(()=>{});
    context=null;
    release();
    document.body.classList.remove("listening");
  }
  async function start() {
    stop();
    const token=version;
    try{
      if(!navigator.mediaDevices?.getUserMedia) throw Error();
      context=new AudioContext();
      await context.resume();
      if(token!==version) return;
      const input=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,autoGainControl:false,noiseSuppression:false}});
      if(token!==version) {input.getTracks().forEach(t=>t.stop());return;}
      stream=input;
      for(const t of stream.getTracks()) t.onended=()=>{if(version===token)stop();};
      const analyser=context.createAnalyser();
      analyser.fftSize=4096;
      context.createMediaStreamSource(input).connect(analyser);
      const samples=new Float32Array(analyser.fftSize);
      const factor=Math.max(1,Math.floor(context.sampleRate/11025));
      const frame=new Float32Array(Math.floor(samples.length/factor));
      let last=null,hits=0;
      timer=window.setInterval(()=>{
        if(token!==version) return;
        analyser.getFloatTimeDomainData(samples);
        for(let i=0;i<frame.length;i++){
          let sum=0;
          for(let j=0;j<factor;j++) sum+=samples[i*factor+j];
          frame[i]=sum/factor;
        }
        const p=detectPitch(frame,context.sampleRate/factor);
        hits=p===last?hits+1:1;
        last=p;
        if(hits<2 || held===p) return;
        release();
        if(p!==null && !document.querySelector("dialog[open]")) {
          held=p; onNote(p);
        }
      },35);
      document.body.classList.add("listening");
      app.notify("Микрофон включён. Играйте по одной ноте.");
    } catch {
      if(token===version) {stop();app.notify("Микрофон недоступен. Проверьте разрешение браузера.",{type:"error"});}
    }
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden) stop();});
  window.addEventListener("pagehide",stop);
  return {start,stop,active:()=>!!stream};
}
