// All playback is local. A generation number prevents a stale asynchronous
// decode from restarting an earlier track after a seek, pause or switch.
const $ = id => document.getElementById(id);
const data = JSON.parse($("store").textContent);
const stamp = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const cached = new Map();
const parts = [true, true];
let ctx, bus, voices=[], generation = 0, active = false, started, frame;
let notes = [], position = 0, duration = 1, original = false, piece, edition, listening;
const canvas = $("roll").querySelector("canvas");
const marker = $("roll").querySelector(".playhead");

function paint() {
  const {width:w, height:h} = canvas.getBoundingClientRect();
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const g = canvas.getContext("2d");
  g.scale(ratio, ratio);
  const high = Math.max(85, ...notes.map(n => n[0])) + 3;
  const low = Math.min(35, ...notes.map(n => n[0])) - 3;
  const cell = h / (high - low);
  for (let n=low; n<high; n++) {
    if ([1,3,6,8,10].includes(n % 12)) {
      g.fillStyle="#141c2a";
      g.fillRect(0,h-(n-low+1)*cell,w,cell);
    }
    if (n%12 === 0) {
      g.fillStyle = "#40536770";
      g.fillRect(0,h-(n-low)*cell,w,1);
    }
  }
  for(let b=0;b<=piece.chords.length;b++) {
    const t = 0.2 + b * piece.meter * 60 / piece.bpm;
    g.fillStyle = "#4e637e83";
    g.fillRect(w*t/duration,0,1,h);
  }
  for(const [p,t,d,hand] of notes) {
    g.globalAlpha = original ? .52 : (parts[hand] || listening ? 1 : .15);
    g.fillStyle = hand ? "#b9afff" : "#6adcc1";
    g.fillRect(w*t/(duration*1000),h-(p-low+1)*cell,Math.max(1.5,w*d/(duration*1000)-1),Math.max(2,cell-.25));
  }
}

function progress() {
  if(!piece) return;
  $("elapsed").textContent = stamp(position);
  $("scrub").value = String(position);
  marker.style.left = (position/duration*100).toFixed(3)+"%";
  const bar = Math.floor((position-.2) * piece.bpm / (60*piece.meter));
  if(!listening) [...$("chords").children].forEach((el,i)=>el.classList.toggle("here",i===bar));
}
function pause() {
  generation++;
  cancelAnimationFrame(frame);
  if(bus) {
    position = Math.min(duration, Math.max(0,ctx.currentTime-started));
    for(const source of voices) {
      try { source.stop(); } catch { /* Already ended. */ }
      source.disconnect();
    }
    voices=[];
    bus.disconnect();
    bus = null;
  }
  active = false;
  $("play").textContent = "▶ Слушать";
  progress();
}
function tick() {
  position = Math.max(0,ctx.currentTime-started);
  if(position>=duration) { pause(); return; }
  if(!reduced.matches || Math.abs(Number($("scrub").value)-position)>.2) progress();
  frame = requestAnimationFrame(tick);
}

function loadBuffer(key) {
  if(!cached.has(key)) {
    const raw = key.startsWith("mix") ? data.originals[Number(key.slice(3))] : data.bank[key];
    const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
    cached.set(key,ctx.decodeAudioData(bytes.buffer).catch(e=>{cached.delete(key);throw e;}));
  }
  return cached.get(key);
}
function planPlayback() {
  if(original) return [{key:"mix"+piece.i, start:0, span:duration, rate:1, volume:.64}];
  return notes.filter(([,,,hand])=>listening || parts[hand]).map(([p,t,d,,v])=>{
    const key = Math.min(90,Math.max(33,3*Math.round(p/3)));
    return {key:key+"-"+(v>63?11:7),start:t/1000,span:d/1000,rate:2**((p-key)/12),volume:.68*(v/80)**.75};
  });
}

async function play() {
  if(position>=duration-.01) position=0;
  active=true;
  const ticket = ++generation;
  $("play").textContent="Ⅱ Пауза";
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    const todo = planPlayback().filter(n=>n.start+n.span>position);
    await ctx.resume();
    const buffers = await Promise.all(todo.map(n=>loadBuffer(n.key)));
    if(ticket!==generation) return;
    started=ctx.currentTime + .04 - position;
    bus=ctx.createGain();
    bus.connect(ctx.destination);
    todo.forEach(({start,rate,volume,span},i)=>{
      const buffer = buffers[i];
      const elapsed = Math.max(0,position-start);
      if(elapsed*rate>=buffer.duration) return;
      const at = started + start + elapsed, release=started + start + span;
      const voice=ctx.createBufferSource(), gain=ctx.createGain();
      voice.buffer=buffer;
      voice.playbackRate.value=rate;
      gain.gain.setValueAtTime(volume,at);
      gain.gain.setTargetAtTime(.00001,release,.1);
      voice.connect(gain).connect(bus);
      voices.push(voice);
      voice.start(at,elapsed*rate);
      voice.stop(release+.7);
    });
    tick();
  } catch {
    if(ticket!==generation) return;
    pause();
    $("warning").hidden=false;
    $("warning").textContent="Браузер не запустил звук. Откройте файл в Safari или Chrome и нажмите «Слушать».";
  }
}
function restartAt(seconds, resume) {
  pause();
  position = Math.min(duration,Math.max(0,seconds));
  progress();
  if(resume) play();
}

$("reset").onclick=()=>restartAt(0,active);
$("play").onclick=()=>active?pause():play();
let dragging=false;
$("scrub").oninput=e=>{
  const to=Number(e.target.value);
  if(active) dragging=true;
  restartAt(to,false);
};
$("scrub").onchange=()=>{ if(dragging) play(); dragging=false; };
["lh","rh"].forEach((id,i)=>{
  $(id).onclick=()=>{
    const resume=active;
    pause();
    parts[i]=!parts[i];
    if(!parts[1-i]&&!parts[i]) parts[1-i]=true;
    refreshHands();
    paint();
    if(resume) play();
  };
});
function refreshHands() {
  ["lh","rh"].forEach((id,i)=>$(id).setAttribute("aria-pressed",String(parts[i])));
}
window.addEventListener("resize",()=>{if(piece) paint();});
window.addEventListener("pagehide",pause);
