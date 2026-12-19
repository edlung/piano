import {mixReviewText} from "./comparison.js";
import {writeArrangementMidi} from "../midi-writer.js";
import {sendToLesson} from "./piano-practice.js";
import {layoutFor} from "./lesson-path.js";
import {exportScore} from "./musicxml.js";
import {node,action,rangeName} from "./elements.js";
import {purpose,wholeSong} from "./import-goal.js";
import {comparison} from "./piano-listen.js";
import {saveVersions,restoreVersions} from "./piano-history.js";
import {propose,applyEdits} from "./piano-edits.js";
import {handsFor,levels} from "./piano-score.js";
import {astraScores,astraWork} from "./astra-score.js";
import {astraControls,names} from "./astra-controls.js";
import {scope} from "./import-cache.js";
import {reviewBox} from "./review-box.js";
import {phraseBox} from "./phrase-box.js";
import {photoCheck} from "./sheet-review.js";

const sessions=new WeakMap();
function select(parent,title,values,initial) {
  const label=node("label",parent,title);
  const field=/** @type {HTMLSelectElement} */(node("select",label));
  values.forEach((name,i)=>{const opt=/** @type {HTMLOptionElement} */(node("option",field,name));opt.value=String(i);});
  field.selectedIndex=initial;
  return field;
}
function number(parent,title,start,max) {
  const field=/** @type {HTMLInputElement} */(node("input",node("label",parent,title)));
  field.type="number";field.min="1";field.step="1";field.max=String(max);field.value=String(start);
  return field;
}
export function renderPiano(panel,app){
  const {doc}=app;
  if(!doc.song||!doc.barCount())return node("p",panel,"Сначала откройте пьесу.");
  const song=doc.song;
  const info=purpose(song);
  const scores=astraScores(doc);
  const meta=song.analysis?.astra;
  const preferred=scores.hybrid?.review.length?"hybrid":scores.studio?"studio":scores.vision?"vision":"local";
  const key=JSON.stringify([scope(),doc.documentId,layoutFor(doc).score]);
  const initial=info?.level??meta?.level;
  if(sessions.get(song)?.key!==key)sessions.set(song,{key,variants:new Map(),mode:preferred,
    level:[0,1,2].includes(initial)?initial:1,
    span:Number.isInteger(meta?.span)&&meta.span>=5&&meta.span<=12?meta.span:9});
  const session=sessions.get(song);
  if(!scores[session.mode])session.mode=preferred;
  let score=scores[session.mode];
  const active={map:score.map,get notes(){return score.notes;},get bars(){return score.bars;}};
  const head=node("section",panel,"","studioBlock pianoBox");
  const heading=node("h3",head,"Версия для пианино");
  heading.tabIndex=-1;
  node("small",head,"Исходник остаётся в недавних. Изменения сохраняются на этом устройстве.");
  const data=song.analysis;
  if(data?.mixReview)node("p",head,mixReviewText(data.mixReview));
  if(info?.mix&&!meta)node("small",head,"Общий микс · обе руки определены по высоте и движению голосов.");
  if(data?.separation?.requested)node("p",head,data.separation.fallback_to_mix?
    "Разделение недоступно. Распознан общий микс.":"Demucs · "+(data.separation.leadSource==="other"?"Инструменты":"Вокал")+" "+(data.parts?.lead??0)+
    " · бас "+(data.parts?.bass??0)+" · ударные "+(data.separation.drumAttacks?.length??0)+" атак · гармония "+(data.separation.chordCount??0)+" аккордов.");
  if(data?.modelWarning)node("p",head,"Сохранены ноты одной модели. Вторая не вернула пригодного результата.");
  const refreshAstra=astraControls(head,meta,scores,session,change,([a,b])=>{
    const index=ms=>Math.min(count,1+doc.barIndexAtBeat(doc.timeMap.secondsToBeat(ms/1000)));
    from.value=String(index(a));to.value=String(index(b-1));
    range();
    listen.seek(doc.timeMap.secondsToBeat(a/1000));
  });
  const controls=node("div",head,"","pianoFields");
  const level=select(controls,"Сложность",levels,session.level);
  const span=select(controls,"Размах руки",[5,6,7,8,9,10,11,12].map(n=>n+" полут."),session.span-5);
  const status=node("p",head);
  status.setAttribute("role","status");
  const hold=action(head,"Приостановить",()=>{
    paused=!paused;
    hold.textContent=paused?"Продолжить с такта "+(work.position()+1):"Приостановить";
    if(!paused)build();
  });
  let current,work,preview=null,paused=false,timer;
  const version=()=>current.history.at(-1);
  const listen=comparison(head,app,active,info,()=>preview?.notes??current?.history.at(-1)?.notes??[]);
  const reviews=reviewBox(head,scores.local,i=>{
    from.value=to.value=String(i+1);
    range();
  });
  const timeline=node("div",head,"","pianoRibbon");
  const caption=node("small",head);
  const box=node("section",panel,"","studioBlock pianoBox");
  node("h3",box,"Правка фразы");
  const fields=node("div",head,"","pianoFields");
  const count=score.bars.length;
  const from=number(fields,"С такта",1,count),to=number(fields,"По такт",Math.min(4,count),count);
  const hand=select(box,"Рука",["Левая","Правая"],0);
  const command=/** @type {HTMLInputElement} */(node("input",node("label",box,"Задача для выбранных тактов")));
  command.placeholder="Одиночный бас или тише";
  command.maxLength=180;
  const choices=node("div",box,"","pianoButtons");
  const message=node("p",box);
  message.setAttribute("role","status");
  const confirm=node("div",box,"","pianoButtons");
  const selection=()=>{
    const first=from.valueAsNumber-1,last=to.valueAsNumber-1;
    if(!from.checkValidity()||!to.checkValidity()||!(first<=last&&first>=0&&last<count))
      throw Error("Укажите начало и конец в пределах пьесы.");
    return {first,last,hand:hand.selectedIndex?"right":"left"};
  };
  const phrasing=phraseBox(box,app,()=>({score,version:version(),selection:selection()}),
    showPreview,message,()=>{clear();draw();});
  function clear(){
    phrasing.clear();
    preview=null;confirm.hidden=true;message.textContent="";listen.stop();
  }
  function range(){
    clear();
    try{
      const {first}=selection();
      listen.seek(score.bars[first].a);
      draw();
    }catch(err){draw();message.textContent=err.message;}
  }
  // A blur-time redraw can replace the target between pointerdown and
  // click in WebKit. Invalidate the preview when the value changes.
  from.oninput=to.oninput=hand.onchange=range;
  command.oninput=()=>{clear();draw();};
  function showPreview(result,selected,origin=""){
    preview=result;
    listen.seek(score.bars[selected.first].a);
    message.textContent=(origin?origin+" · ":"")+"Предпросмотр · "+rangeName(selected.first,selected.last)+" · "+(hand.selectedIndex?"правая":"левая")+
      ". Было нот "+version().notes.length+", станет "+preview.notes.length+". Сравните оба варианта.";
    confirm.hidden=false;
    draw();
    confirm.scrollIntoView({block:"nearest"});
  }
  function edit(text){
    try{
      clear();
      const selected=selection();
      if(phrasing.choose(text)){draw();return;}
      const changes=propose(score,version(),selected,text);
      showPreview({...applyEdits(score,version(),selected,changes),edit:{selection:selected,changes}},selected);
    }catch(err){message.textContent=err.message;}
  }
  action(choices,"Одиночный бас",()=>{hand.selectedIndex=0;edit("Одиночный бас");});
  action(choices,"Тише",()=>edit("Тише"));
  action(choices,"Предложить правку",()=>edit(command.value));
  const undo=action(choices,"Отменить правку",()=>{if(current.history.length>1)current.history.pop();clear();draw();store();});
  function store(){
    if(!saveVersions(current.id,current.history))message.textContent="Правки временные. Скачайте MIDI перед закрытием.";
  }
  for(const [i,label] of ["До правки","После правки"].entries()){
    const play=action(confirm,label,()=>{
      if(!preview)return;
      const {first,last}=preview.edit.selection;
      listen.phrase(play,i?preview.notes:version().notes,first,last);
    });
    play.setAttribute("aria-pressed","false");
  }
  action(confirm,"Принять правку",()=>{
    if(!preview)return;
    current.history.push(preview);clear();draw();message.textContent="Правка принята · версия "+version().revision;store();
  },"primaryButton");
  action(confirm,"Отклонить",()=>{clear();draw();});
  confirm.hidden=true;
  const save=node("section",panel,"","studioBlock pianoBox");
  panel.insertBefore(save,box);
  const selectedCaption=node("h3",save,"Сыграть или сохранить");
  const launch=node("div",save,"","pianoButtons");
  const output=()=>song.title+(meta?" · "+names[session.mode]:"")+" · "+levels[session.level]+" · v"+version().revision;
  const bytes=()=>writeArrangementMidi(song,handsFor(version().notes));
  async function play(mode){
    try{
      const {first,last}=selection();
      if(preview)throw Error("Примите или отклоните правку.");
      if(!version().notes.some(n=>n.startBeat>=score.bars[first].a&&n.startBeat<score.bars[last].b))
        throw Error("В этом отрывке нет нажатий.");
      listen.stop();
      if(await app.study(bytes(),output()))sendToLesson(app,first,Math.min(last,doc.barCount()-1),mode);
    }catch(err){message.textContent=err.message;}
  }
  action(launch,"Открыть партию",()=>play("play"),"primaryButton");
  for(const [mode,title] of [["day","Мой день"],["duet","Дуэт"],["steps","По ступеням"]])action(launch,title,()=>play(mode));
  const files=node("div",save,"","pianoButtons");
  action(files,"Скачать MIDI",()=>app.downloadBlob(bytes(),output()+".mid","audio/midi"));
  action(files,"Скачать MusicXML",()=>{
    const notes=version().notes;
    const xml=exportScore({song:{...song,title:output()},barCount:()=>count,beatAtBarIndex:i=>doc.beatAtBarIndex(i),
      notesIn:(a,b)=>notes.filter(n=>n.startBeat<b&&n.startBeat+n.durationBeats>a)});
    app.downloadBlob(xml,output()+".musicxml","application/vnd.recordare.musicxml+xml");
  });
  if(info&&(info.clip.start||info.clip.end))action(save,"Подготовить всю запись",()=>wholeSong(app,info,session.level));
  photoCheck(panel,app,active,selection);
  function draw(){
    if(!current?.history.length)return;
    const v=preview??version();
    phrasing.refresh();
    refreshAstra(current.history[0].localLeft);
    const added=v.notes.filter(n=>n.generated).length;
    status.textContent="Версия "+v.revision+" · "+(v.notes.length-added)+" из исходника · "+added+" добавлено · "+
      v.skipped.length+" пропущено с учётом рук";
    const first=Math.max(0,Math.min(count-1,Math.floor(from.valueAsNumber-1)||0));
    const bar=score.bars[first];
    selectedCaption.textContent=rangeName(first,Math.max(first,Math.min(count-1,Math.floor(to.valueAsNumber-1)||0)))+" · занятие";
    const marked=reviews(score,v);
    listen.paint(v.notes);
    timeline.replaceChildren();
    for(const b of score.bars.slice(Math.max(0,first-2),first+6)){
      const btn=action(timeline,String(b.i+1)+" · "+(b.chord?.label??"—"),()=>{
        from.value=to.value=String(b.i+1);range();timeline.querySelector("[aria-pressed=true]")?.focus({preventScroll:true});
      });
      btn.setAttribute("aria-pressed",String(b.i===first));
      btn.classList.toggle("reviewBar",b.review||marked.has(b.i));
    }
    const part=v.notes.filter(n=>n.startBeat>=bar.a&&n.startBeat<bar.b);
    caption.textContent="Такт "+(first+1)+(bar.section?" · "+bar.section+" (предположение)":"")+
      (bar.pattern&&Number(bar.pattern)!==first+1?" · повтор рисунка такта "+bar.pattern:"")+
      (bar.review||marked.has(first)?" · проверьте на слух":"")+" · "+(bar.chord?.inferred?"гармония предположительная":"по анализу")+
      ". "+(part.map(n=>(n.generated?"+":"")+app.pitchName(n.pitch)).join(" ")||"Пауза")+" · + добавленная нота.";
    undo.disabled=current.history.length<2||!!preview;
    for(const button of save.querySelectorAll("button"))button.disabled=!!preview||!v.notes.length;
  }
  function build(){
    if(paused||!panel.isConnected)return;
    if(!current.history.length&&!work.advance()){
      status.textContent="Готово тактов "+work.position()+" из "+count;
      timer=setTimeout(build,16);return;
    }
    if(!current.history.length)current.history=restoreVersions(score,current.id,{...work.result(),revision:1});
    hold.hidden=true;box.hidden=save.hidden=false;
    draw();
  }
  function change(){
    clearTimeout(timer);clear();paused=false;
    session.level=level.selectedIndex;session.span=span.selectedIndex+5;
    score=scores[session.mode];
    const variant=(meta?session.mode+(session.mode==="hybrid"?"-2-":"-"):"")+session.level+"-"+session.span;
    if(!session.variants.has(variant))session.variants.set(variant,{id:key+variant,history:[],work:astraWork(score,session.level,session.span)});
    current=session.variants.get(variant);work=current.work;
    hold.textContent="Приостановить";hold.hidden=false;box.hidden=save.hidden=true;
    build();
  }
  app.disposeWithPanel(()=>clearTimeout(timer));
  level.onchange=span.onchange=change;
  change();
  queueMicrotask(()=>heading.focus({preventScroll:true}));
}
