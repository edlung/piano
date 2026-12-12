import {node,action} from "./elements.js";
import {attachSource} from "./source.js";
import {fingerprint} from "./import-cache.js";
import {preview} from "./listen.js";

const positions=new WeakMap();
export function disputedNotes(song,base) {
  const data=song.analysis?.comparison;
  if(!data || !base) return [];
  const active=[...base.leftHand,...base.rightHand];
  const known=new Set([...(data.primaryOnly??[]),...(data.suspect??[])]);
  const risk=song.analysis?.errorRisk??{};
  const results=active.filter(n=>known.has(n.id)).map(n=>({
    id:n.id,pitch:n.pitch,beat:n.startBeat,duration:n.durationBeats,velocity:n.velocity,hand:n.hand,remove:true,risk:risk[n.id]??0,
  }));
  const byPitch=new Map();
  for(const n of active){
    if(!byPitch.has(n.pitch)) byPitch.set(n.pitch,[]);
    byPitch.get(n.pitch).push(n);
  }
  for(const n of data.alternateOnly??[]){
    if(!Number.isInteger(n.pitch) || n.pitch<21 || n.pitch>108 || !Number.isFinite(n.start) ||
       n.start<0 || !Number.isFinite(n.duration) || n.duration<=0) continue;
    if(byPitch.get(n.pitch)?.some(m=>Math.abs(m.startBeat-n.start)<.04)) continue;
    results.push({id:null,pitch:n.pitch,beat:n.start,duration:n.duration,velocity:n.velocity,hand:n.hand,remove:false,risk:0});
  }
  return results.sort((a,b)=>a.beat-b.beat || b.risk-a.risk || a.pitch-b.pitch);
}

function reconnect(panel,app) {
  const song=app.doc.song;
  const proof=song.analysis?.sourceProof;
  const box=node("section",panel,"","studioBlock");
  if(!proof?.digest) {
    node("small",box,"У этой записи нет контрольной суммы исходника. Для сверки звука импортируйте файл повторно.");
    return;
  }
  node("strong",box,"Подключить исходную запись");
  node("small",box,"Выберите тот же файл. Совпадение проверяется на устройстве, без повторной загрузки на сервер.");
  const pick=/** @type {HTMLInputElement} */(node("input",box));
  pick.type="file";pick.accept="audio/*";pick.setAttribute("aria-label","Исходный аудиофайл");
  const message=node("small",box);
  message.setAttribute("role","status");
  pick.onchange=async()=>{
    const file=pick.files?.[0];
    if(!file) return;
    pick.disabled=true;
    const key=await fingerprint(file,"verify");
    pick.disabled=false;
    if(!box.isConnected || song!==app.doc.song) return;
    if(!key || JSON.parse(key).at(-1)!==proof.digest){
      message.textContent=key?"Файл отличается от исходной записи.":"Не удалось сверить файл. Предел проверки — 100 МБ.";
      pick.value="";return;
    }
    attachSource(song,file,proof.start,proof.end);
    app.open("compare");
  };
}

export function renderDisputes(panel,app,source,slider,seek) {
  const {doc}=app;
  const song=doc.song;
  if(!source) reconnect(panel,app);
  const notes=disputedNotes(song,doc.baseArrangement);
  if(!notes.length && !positions.has(song)) return;
  const box=node("section",panel,"","studioBlock disputes");
  const nav=node("div",box,"","studioLine");
  const prev=action(nav,"‹",()=>show(i-1));
  const count=node("strong",nav);
  const next=action(nav,"›",()=>show(i+1));
  prev.setAttribute("aria-label","Предыдущее расхождение");
  next.setAttribute("aria-label","Следующее расхождение");
  const info=node("p",box);
  info.setAttribute("aria-live","polite");
  const controls=node("div",box,"","labButtons");
  let i=0,from=0,to=0;
  const player=preview(app,controls,"MIDI фрагмента",()=>({
    notes:doc.onsetsIn(from,to,"both"),first:from,last:to,
  }));
  if(source) action(controls,"Оригинал фрагмента",async()=>{
    player.stop();app.tools.backing.pause();
    try {await source.clip(from,to);} catch {app.notify("Не удалось воспроизвести оригинал.");}
  });
  const edit=action(box,"",apply,"primaryButton");
  const undo=action(box,"Отменить правку",()=>{
    if(positions.get(song)?.version!==doc.version) return;
    const original=positions.get(song).i;
    app.undoEdit();positions.set(song,{i:original});app.open("compare");
  });
  undo.hidden=positions.get(song)?.version!==doc.version;
  function show(index){
    player.stop();source?.pause();
    if(!notes.length){
      count.textContent="Все расхождения разобраны";
      prev.disabled=next.disabled=true;edit.hidden=controls.hidden=true;return;
    }
    i=Math.max(0,Math.min(index,notes.length-1));
    const n=notes[i];
    count.textContent="Расхождение "+(i+1)+" / "+notes.length;
    prev.disabled=i===0;next.disabled=i===notes.length-1;
    info.textContent="Такт "+(doc.barIndexAtBeat(n.beat)+1)+" · "+app.pitchName(n.pitch)+" · "+
      (n.remove?"Только основная модель":"Только Transkun");
    from=Math.max(0,n.beat-1);to=n.beat+Math.max(1.2,n.duration??0);
    slider.value=String(from);seek();
    edit.textContent=n.remove?"Убрать эту ноту":"Добавить эту ноту";
    edit.disabled=n.remove && doc.allNotes().length<=1;
  }
  function apply(){
    const n=notes[i];
    if(!n || doc.song!==song || edit.disabled) return;
    if(!doc.edit(base=>{
      if(n.remove) return {...base,leftHand:base.leftHand.filter(m=>m.id!==n.id),rightHand:base.rightHand.filter(m=>m.id!==n.id)};
      const side=n.hand==="left" || (n.hand!=="right" && n.pitch<60)?"left":"right";
      const key=side+"Hand";
      const note={id:"review-"+crypto.randomUUID(),pitch:n.pitch,startBeat:n.beat,durationBeats:n.duration,
        velocity:Math.max(1,Math.min(127,Math.round(n.velocity||76))),hand:side,source:"audio_import"};
      return {...base,[key]:[...base[key],note].sort((a,b)=>a.startBeat-b.startBeat||a.pitch-b.pitch)};
    })) return;
    app.afterArrangementChanged();app.updateUi();app.draw();
    positions.set(song,{i,version:doc.version});app.open("compare");
  }
  show(positions.get(song)?.i??0);
}
