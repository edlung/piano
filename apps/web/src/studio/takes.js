import {transfer} from "./take-transfer.js";
import {renderTakePair} from "./take-compare.js";
import { addExpression } from "./expression.js";
import { referenceFor } from "./phrase-data.js";
import { scope } from "./import-cache.js";
import { table } from "./storage.js";
import { node,action } from "./elements.js";
import { writeArrangementMidi } from "../midi-writer.js";

const saved=table("performances");
const clock=()=>performance.now()/1000;
const channel=-741;

export function compareTake(row) {
  const played=row.notes.filter(n=>Number.isFinite(n.delta));
  const extra=row.notes.length-played.length;
  const missed=Math.max(0,row.reference.length-played.length);
  const error=played.reduce((s,n)=>s+Math.abs(n.delta),0)/Math.max(1,played.length);
  return {played:played.length,missed,extra,ms:Math.round(error*1000)};
}

export function takes(app) {
  let take=null,last=null,armed=false,loading=0,volatile=false,candidate=null;
  const held=new Map();
  const {doc,state,audio,elements,notify}=app;
  function begin(notes) {
    finish();
    if((!armed&&!volatile)||elements.modeSelect.value!=="practice") return;
    take={id:crypto.randomUUID(),owner:scope(),title:doc.song.title,document:doc.documentId,at:Date.now(),
      start:clock(),offset:0,pause:null,notes:[],pedal:[],tempo:state.tempoPercent,
      revision:doc.revision,hand:elements.handModeSelect.value,mode:"practice",targets:notes};
    if(!volatile)document.body.classList.add("recordingTake");
  }
  function at() {return Math.max(0,(take.pause??clock())-take.start-take.offset);}
  function pause() {if(take && take.pause==null)take.pause=clock();}
  function resume() {if(take && take.pause!=null){take.offset+=clock()-take.pause;take.pause=null;}}
  function release(pitch) {
    const n=held.get(pitch);
    if(n && take) n.length=Math.max(.06,at()-n.time);
    held.delete(pitch);
  }
  // A key heard by the microphone is told of `lag` seconds after it was struck.
  // Only keys that were judged come here.  One struck while the sound is still
  // starting is among them: the take stands at its beginning, and so does the key.
  function note(pitch,velocity,beat,result,lag=0) {
    if(!take) return;
    release(pitch);
    const expected=result?.note;
    const delta=expected ? state.attempt.secondsAt(doc.timeMap,beat)-state.attempt.secondsAt(doc.timeMap,expected.startBeat) : null;
    const bar=doc.barIndexAtBeat(expected?.startBeat??Math.max(beat,state.attempt.start));
    const n={pitch,velocity,time:Math.max(0,at()-lag),length:.2,delta,bar,expectedId:expected?.id,offset:result?.timingErrorBeats};
    take.notes.push(n);held.set(pitch,n);
  }
  function pedal(down) {
    if(take && take.pause==null) take.pedal.push({beat:at()*2,value:down?127:0});
  }
  function finish(partial=false) {
    if(!take) return;
    for(const pitch of held.keys()) release(pitch);
    if(take.pedal.at(-1)?.value)take.pedal.push({beat:at()*2,value:0});
    const row=take;
    row.partial=partial;
    const target=partial ? row.targets.filter(n=>app.practice.judgedNotes.has(n.id)) : row.targets;
    row.reference=referenceFor(doc,state.attempt,target);
    addExpression(row,doc,state);
    delete row.targets;
    delete row.start;
    delete row.pause;
    delete row.offset;
    armed=false;
    take=null;
    document.body.classList.remove("recordingTake");
    if(volatile){
      candidate=!partial&&row.notes.length?row:null;
      volatile=false;return;
    }
    if(!row.notes.length) {notify("В дубле нет нажатий. Запись не сохранена.");return;}
    last=row;
    saved.put(row).then(async()=>{
      const rows=(await saved.all()).filter(r=>r.owner===row.owner).sort((a,b)=>b.at-a.at);
      for(const old of rows.filter(r=>!r.pin).slice(10)) await saved.remove(old.id);
    }).catch(()=>notify("Дубль остался в памяти вкладки. Скачайте MIDI."));
  }
  function offer(parent,goal){
    const row=candidate;
    candidate=null;
    if(!row)return;
    const save=action(parent,"Сохранить исполнение",async()=>{
      if(row.owner!==scope())return;
      save.disabled=true;
      try{
        await saved.put({...row,goal,pin:true});
        save.textContent="Сохранено на устройстве";
        action(parent,"Сравнить исполнения",()=>app.open("takes"));
      }catch{save.disabled=false;notify("Мало места. Экспортируйте исполнение в MIDI.");
        action(parent,"Скачать дубль MIDI",()=>download(row));}
    });
  }
  function download(row){
    const rightHand=row.notes.map(n=>({pitch:n.pitch,velocity:n.velocity,startBeat:n.time*2,durationBeats:n.length*2}));
    app.downloadBlob(writeArrangementMidi({pedalEvents:row.pedal},{rightHand,leftHand:[]}),"performance.mid","audio/midi");
  }
  function stopListening(){
    clearInterval(loading);loading=0;
    audio.releaseVoices({generation:channel});
  }
  function listen(row,reference) {
    stopListening();
    const events=reference?row.reference:row.notes;
    audio.resume().catch(()=>notify("Браузер не разрешил звук."));
    const start=audio.context.currentTime+.06;
    let i=0;
    const tick=()=>{
      const now=audio.context.currentTime;
      while(i<events.length && start+events[i].time<now+.24){
        const n=events[i++];
        if(start+n.time<now-.2) continue;
        let length=n.length;
        if(!reference){
          const next=row.pedal.find(e=>e.beat>=(n.time+length)*2);
          if(next?.value===0) length=Math.max(length,next.beat/2-n.time);
        }
        audio.scheduleNoteAt(n.pitch,{startTime:start+n.time,durationSec:length,velocity:n.velocity,generation:channel});
      }
      if(i>=events.length) clearInterval(loading);
    };
    loading=window.setInterval(tick,60);
    tick();
  }
  function chart(row,block) {
    const result=compareTake(row);
    node("p",block,"Верно "+result.played+" · Пропущено "+result.missed+" · Лишних "+result.extra+
      (result.played?" · Среднее отклонение "+result.ms+" мс":""));
    const canvas=/** @type {HTMLCanvasElement} */(node("canvas",block,"","takeChart"));
    canvas.width=960;canvas.height=224;
    canvas.setAttribute("aria-label","Эталон и запись на общей временной шкале");
    const c=canvas.getContext("2d");
    let end=1;
    for(const group of [row.reference,row.notes]) for(const n of group) end=Math.max(end,n.time+n.length);
    for(const [idx,notes] of [row.reference,row.notes].entries()){
      for(const n of notes) {
        c.fillStyle=idx===0?"#beabff":n.delta==null?"#ff9d81":"#63e2cd";
        c.fillRect(n.time/end*960,idx*112+108-n.pitch,Math.max(3,n.length/end*960),5);
      }
    }
    node("small",block,"Вверху эталон, внизу ваш дубль. Коралловые ноты лишние.");
  }
  async function render(panel) {
    const card=node("section",panel,"","studioBlock");
    node("h3",card,"Записать исполнение");
    node("p",card,"Сохраняем нажатия и педаль на этом устройстве. Храним 10 последних дублей. Звук микрофона не записывается.");
    const start=action(card,"Записать с оценкой",()=>{
      stopListening();
      app.close();
      app.hideResultCard();
      const at=app.selectedChunk().startBeat;
      if(state.playing || state.paused) app.stopPlayback({keepSelection:true});
      app.setPracticeMode("practice");
      app.seekToBeat(at);
      armed=true;app.startPlayback();
    },"primaryButton");
    start.disabled=!doc.song || !app.selectedChunk() || !doc.allNotes().length;
    app.disposeWithPanel(stopListening);
    const rows=(await saved.all().catch(()=>[])).filter(r=>r.owner===scope());
    if(last && last.owner===scope() && !rows.some(r=>r.id===last.id)) rows.push(last);
    if(!panel.isConnected) return;
    const compare=node("div",panel);
    const recent=rows.sort((a,b)=>Number(!!b.pin)-Number(!!a.pin)||b.at-a.at);
    node("small",card,"Закреплено · "+rows.filter(r=>r.pin).length+" · "+Math.ceil(new Blob([JSON.stringify(rows)]).size/1024)+" КиБ на устройстве");
    const share=transfer(app,saved,recent,card);
    renderTakePair(compare,recent,listen,stopListening);
    for(const row of recent){
      const block=node("section",panel,"","studioBlock");
      node("h3",block,row.title);
      node("small",block,new Date(row.at).toLocaleString("ru-RU")+" · "+row.tempo+" %");
      chart(row,block);
      const controls=node("div",block,"","labButtons");
      if(row.mode==="practice" && row.reference.some(n=>Number.isInteger(n.bar))) {
        action(controls,"Разобрать по нотам",()=>app.openReview(row),"primaryButton");
      }
      action(controls,"Эталон",()=>listen(row,true));
      action(controls,"Мой дубль",()=>listen(row,false));
      action(controls,"Стоп",stopListening);
      action(controls,"Скачать MIDI",()=>download(row));
      share(controls,row);
      action(controls,row.pin?"Открепить дубль":"Закрепить дубль",async()=>{
        try{await saved.put({...row,pin:!row.pin});app.open("takes");}catch{notify("Не удалось изменить закрепление.");}
      });
      action(controls,"Удалить дубль",async()=>{
        if(!confirm("Удалить этот дубль с устройства?")) return;
        stopListening();
        try {
          await saved.remove(row.id);
          if(last?.id===row.id) last=null;
          block.remove();
          recent.splice(recent.indexOf(row),1);
          renderTakePair(compare,recent,listen,stopListening);
        } catch {notify("Не удалось удалить запись.",{type:"error"});}
      });
    }
  }
  return {capture(){volatile=true;candidate=null;},offer,begin,note,release,pedal,pause,resume,finish,render,active:()=>!!take,
    align(){if(take)Object.assign(take,{start:clock(),offset:0,pause:null});}};
}
