import {mixReviewText} from "./comparison.js";
import {writeArrangementMidi} from "../midi-writer.js";
import {sendToLesson} from "./piano-practice.js";
import {layoutFor} from "./lesson-path.js";
import {exportScore} from "./musicxml.js";
import {node,action,rangeName} from "./elements.js";
import {purpose,wholeSong} from "./import-goal.js";
import {lighterPhrase} from "./light-phrase.js";
import {arrangementTrial} from "./arrangement-trial.js";
import {comparison} from "./piano-listen.js";
import {saveVersions} from "./piano-history.js";
import {propose,applyEdits} from "./piano-edits.js";
import {handsFor,levels} from "./piano-score.js";
import {astraScores,astraWork} from "./astra-score.js";
import {astraControls,names} from "./astra-controls.js";
import {scope} from "./import-cache.js";
import {reviewBox} from "./review-box.js";
import {phraseBox} from "./phrase-box.js";
import {photoCheck} from "./sheet-review.js";

import {bookFor,carryMelody,restoreVariant,variantId,writeBook,saveBook,rememberHands} from "./piano-book.js";
import {shapeVersion} from "./arranger-style.js";
import {phraseLaunch} from "./phrase-launch.js";
import {pinControls,useIntent} from "./study-agenda.js";
import {lessonPlan} from "./phrase-course.js";
import {recommend} from "./recommend.js";
import {detectForm,legacyForm,restoreWindow} from "./song-form.js";
import {journeyView} from "./journey-view.js";
import {songMap,settings} from "./song-map.js";
import {blindListen} from "./blind-listen.js";
import {listeningPoints} from "./listening-points.js";
import {noteRepair} from "./note-repair.js";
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
  const preferred=scores.hybrid?.review.length?"hybrid":recommend(scores).mode;
  const parts=detectForm(scores.local);
  const key=JSON.stringify([scope(),doc.documentId,layoutFor(doc).score]);
  const session=bookFor(doc,info?.level??meta?.level,preferred,meta,restoreWindow(doc,info?.window));
  const dynamics=session.voicing===17?legacyForm(scores.local):detectForm(scores.local,true);
  const intent=useIntent(app,session,scores.local.bars.length,scores);
  session.pinned=intent.task;
  if(!Object.hasOwn(scores,session.mode))session.mode=preferred;
  let score=scores[session.mode];
  const active={map:score.map,get notes(){return score.notes;},get bars(){return score.bars;}};
  const head=node("section",panel,"","studioBlock pianoBox");
  const heading=node("h3",head,"Версия для пианино");
  heading.tabIndex=-1;
  const sync=node("small",head);
  sync.setAttribute("role","status");
  const syncStatus=()=>{sync.textContent=app.library.linked()?.conflict?"Требует решения · откройте библиотеку":
    app.library.linked()?cloudStatus:"На этом устройстве · добавьте пьесу в библиотеку для синхронизации";};
  let cloudStatus="";
  let received=app.library.linked()?.received;
  app.disposeWithPanel(app.library.watch(text=>{
    cloudStatus=text;syncStatus();
    const book=app.library.linked()?.received;
    if(book&&book!==received){
      received=book;
      queueMicrotask(()=>{
        if(!panel.isConnected)return;
        if(preview){
          clear();
          app.notify("Поступили изменения с другого устройства. Проверьте обновлённые ноты перед новой правкой.");
        }
        app.open("arrange");
      });
    }
  }));
  const anchor=node("h3",head,"Сравнение и настройки");anchor.tabIndex=-1;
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
  const span=select(controls,"Размах руки · правая",[5,6,7,8,9,10,11,12].map(n=>n+" полут."),session.span-5);
  const refreshSettings=settings(head,session,select,change,()=>{draw();persist();});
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
  const blind=blindListen(head,session,listen,()=>({score,v:version(),parts:dynamics}),scores,meta);
  const reviews=reviewBox(head,scores.local,i=>choose(i,i),key=>{
    if(key)key.split(",").forEach(k=>current.dismissed.add(k));else current.dismissed.clear();
    draw();persist();
  });
  const count=score.bars.length;
  const map=songMap(head,parts,session,count,choose,()=>Math.max(0,Math.min(count-1,
    doc.barIndexAtBeat(doc.timeMap.secondsToBeat(listen.position())))),()=>{draw();return persist()&&flush();},
    (button,first,last,accent)=>{
      const notes=accent==null?version().notes:version().notes.map(n=>{
        const a=score.bars[accent].a;
        const factor=n.startBeat>=a&&n.startBeat<a+.25?1.22:n.startBeat>=a-1&&n.startBeat<a?.7:1;
        return {...n,velocity:Math.max(1,Math.min(127,Math.round((n.velocity??78)*factor)))};
      });
      listen.phrase(button,notes,first,last,session.config.tempo/100);
    },(first,last)=>{
      if(preview||current.incompatible){hero.error("Сначала завершите правку партии.");return;}
      choose(first,last);start(false);
    });
  const timeline=node("div",head,"","pianoRibbon");
  const caption=node("small",head);
  const box=node("section",panel,"","studioBlock pianoBox");
  node("h3",box,"Правка фразы");
  const fields=node("div",head,"","pianoFields rangeInputs");
  const from=number(fields,"С такта",session.first+1,count),to=number(fields,"По такт",session.last+1,count);
  const hand=select(box,"Рука",["Левая","Правая"],Number(session.hand==="right"));
  const repair=noteRepair(head,app,scores,parts,listen,()=>({score,version:version(),history:current.history}),showPreview,()=>{clear();draw();});
  const points=listeningPoints(head,doc,session,scores,listen,choose);
  function choose(first,last,keepAudio=false){
    from.value=String(first+1);to.value=String(last+1);range(keepAudio);
  }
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
  function clear(keepAudio=false){
    phrasing.clear();
    preview=null;confirm.hidden=true;message.textContent="";if(!keepAudio)listen.stop();
  }
  function range(keepAudio=false){
    keepAudio=keepAudio&&!preview;
    clear(keepAudio);
    try{
      const next=selection();
      Object.assign(session,next);
      if(!keepAudio)listen.seek(score.bars[next.first].a);
      draw();persist();
    }catch(err){draw();message.textContent=err.message;hero.error(err.message);}
  }
  // A blur-time redraw can replace the target between pointerdown and
  // click in WebKit. Invalidate the preview when the value changes.
  from.oninput=to.oninput=hand.onchange=()=>range();
  command.oninput=()=>{clear();draw();};
  function showPreview(result,selected,origin=""){
    const edits=result.edit?.changes??[];
    const copyBar=edits.length===2&&edits.every(e=>e.intent==="note")?edits.find(e=>e.bar!==selected.first+1)?.bar:null;
    preview={...result,listenRange:selected,copyBar:copyBar==null?null:copyBar-1};
    hearCopy.hidden=copyBar==null;
    listen.seek(score.bars[selected.first].a);
    message.textContent=(origin?origin+" · ":"")+"Предпросмотр · "+rangeName(selected.first,selected.last)+" · "+(selected.hand==="right"?"правая":"левая")+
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
  const undo=action(choices,"Отменить правку",()=>{if(current.history.length>1)blind.undone(current.history.pop().edit.selection);clear();draw();store();});
  function store(){
    saveVersions(current.id,current.history);persist();
  }
  for(const [i,label] of ["До правки","После правки"].entries()){
    const play=action(confirm,label,()=>{
      if(!preview)return;
      const {first,last}=preview.listenRange;
      listen.phrase(play,i?preview.notes:version().notes,first,last);
    });
    play.setAttribute("aria-pressed","false");
  }
  const hearCopy=action(confirm,"Слушать исправленный повтор",()=>{
    if(preview?.copyBar!=null)listen.phrase(hearCopy,preview.notes,preview.copyBar,preview.copyBar);
  });
  action(confirm,"Принять правку",()=>{
    if(!preview)return;
    blind.accepted(preview.edit.selection);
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
  let pending,dirty=false;
  function flush(){
    clearTimeout(pending);
    const done=dirty&&app.doc.song===song&&saveBook(app);
    dirty=false;return done;
  }
  function persist(){
    if(app.doc.song!==song||preview)return false;
    if(!current?.history.length){changed=true;return false;}
    if(!writeBook(app,session,current,listen.position())){
      sync.textContent="Не удалось сохранить все правки. Скачайте MIDI перед закрытием.";return false;
    }
    dirty=true;clearTimeout(pending);pending=setTimeout(flush,300);
    return true;
  }
  const plan=()=>lessonPlan(session,version(),score.bars,current.variant);
  function start(guided){
    try{
      selection();
      if(preview||!persist())throw Error("Сначала завершите правку и сохраните партию.");
      listen.stop();flush();
      app.phraseCourse.start(plan(),version(),guided,score.bars,intent.budget);
    }catch(err){hero.error(err.message);}
  }
  const hero=phraseLaunch(head,app,session,scores,listen,()=>preview??version(),start,anchor,change);
  let playChoice=false;
  const trial=arrangementTrial(hero.section,session,dynamics,listen,()=>({score,blocked:preview||!from.checkValidity()||
    !to.checkValidity()||from.valueAsNumber>to.valueAsNumber}), (n,first,last)=>{
    choose(first,last);level.selectedIndex=n;playChoice=true;change();
  });
  const light=lighterPhrase(hero.section,app,listen,()=>({score,version:version(),selection:selection(),
    tempo:session.config.tempo,history:current.history,blocked:preview||current.incompatible}),showPreview,choose);
  const pin=pinControls(hero.section,app,intent,session,score.bars,listen,()=>{const ok=persist();flush();return ok;},
    (task,notes)=>{
      listen.stop();flush();
      const original=lessonPlan({...session,first:task.first,last:task.last,mode:task.mode,level:task.level,
        config:{...session.config,tempo:task.tempo}},{notes},score.bars,current.variant);
      app.phraseCourse.start({...original,key:task.key,pin:task},{notes},true);
    });
  heading.after(hero.section);hero.section.hidden=true;
  const journey=journeyView({app,head,hero:hero.section,save,session,intent,parts,bars:score.bars,listen,choose,
    commit:()=>{const ok=persist();flush();return ok;},read:version});
  listen.strip.querySelector("input").addEventListener("change",()=>persist());
  async function play(mode){
    try{
      const {first,last}=selection();
      if(preview)throw Error("Примите или отклоните правку.");
      if(!version().notes.some(n=>n.startBeat>=score.bars[first].a&&n.startBeat<score.bars[last].b))
        throw Error("В этом отрывке нет нажатий.");
      listen.stop();persist();flush();
      if(await app.study(bytes(),output()))sendToLesson(app,first,Math.min(last,doc.barCount()-1),mode,session.config.tempo);
    }catch(err){message.textContent=err.message;}
  }
  action(launch,"Открыть партию",()=>play("play"),"primaryButton");
  for(const [mode,title] of [["day","Мой день"],["duet","Дуэт"],["steps","По ступеням"]])action(launch,title,()=>play(mode));
  const files=node("div",save,"","pianoButtons");
  const shelve=action(hero.section,"Сохранить в библиотеке",()=>{
    if(preview){hero.error("Примите или отклоните правку.");return;}
    if(persist()){flush();app.open("shelf");}
  },"saveEdition");
  hero.section.querySelector(".startPhrase").after(shelve);
  // Safari can skip buttons on Tab. Preserve the short path through this
  // one group, leaving the browser to move beyond either end.
  head.addEventListener("keydown",event=>{
    if(event.key!=="Tab"||event.altKey||event.ctrlKey||event.metaKey)return;
    const path=[heading,listen.strip.querySelector("input"),...hero.section.querySelectorAll(".startPhrase button"),shelve]
      .filter(item=>item&&!item.disabled&&item.getClientRects().length);
    const i=path.indexOf(document.activeElement);
    const next=path[i+(event.shiftKey?-1:1)];
    if(i>=0&&next){event.preventDefault();next.focus();}
  });
  const where=node("small",hero.section,"","editionStorage");
  shelve.after(where);
  app.disposeWithPanel(app.library.watch(text=>{where.textContent=app.library.linked()?text:"На этом устройстве · сохраните для переноса";}));
  action(files,"Скачать MIDI",()=>app.downloadBlob(bytes(),output()+".mid","audio/midi"));
  action(files,"Скачать MusicXML",()=>{
    const notes=version().notes;
    const xml=exportScore({song:{...song,title:output()},barCount:()=>count,beatAtBarIndex:i=>doc.beatAtBarIndex(i),
      notesIn:(a,b)=>notes.filter(n=>n.startBeat<b&&n.startBeat+n.durationBeats>a)});
    app.downloadBlob(xml,output()+".musicxml","application/vnd.recordare.musicxml+xml");
  });
  if(info&&(info.clip.start||info.clip.end))action(save,"Подготовить всю запись",()=>{const {first,last}=session;
    const offset=Number(info.clip.start)||0;
    wholeSong(app,info,session.level,[offset+score.map.beatToSeconds(score.bars[first].a),
      offset+score.map.beatToSeconds(score.bars[last].b)]);
  });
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
    const marked=reviews(score,v,current.dismissed,session.first,session.last);
    const course=plan();
    const invalid=!from.checkValidity()||!to.checkValidity()||from.valueAsNumber>to.valueAsNumber;
    hero.update(v,!!preview||invalid,course.started?course:null);
    pin(course,version(),!!preview||invalid||!v.notes.length);
    journey(!!preview||invalid||!v.notes.length);trial();light();
    repair(score,version(),first);points(v,!!preview||invalid);map();refreshSettings();blind.refresh(preview);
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
    const title=session.tags.find(t=>first>=t.first&&first<=t.last)?.title??
      parts.find(p=>first>=p.first&&first<=p.last)?.label;
    caption.textContent="Такт "+(first+1)+(title?" · "+title:"")+
      (bar.pattern&&Number(bar.pattern)!==first+1?" · повтор рисунка такта "+bar.pattern:"")+
      (bar.review||marked.has(first)?" · проверьте на слух":"")+" · "+(bar.chord?.inferred?"гармония предположительная":"по анализу")+
      ". "+(part.map(n=>(n.generated?"+":"")+app.pitchName(n.pitch)).join(" ")||"Пауза")+" · + добавленная нота.";
    undo.disabled=current.history.length<2||!!preview;
    for(const button of save.querySelectorAll("button"))button.disabled=!!preview||!v.notes.length||invalid;
  }
  function build(){
    if(paused||!panel.isConnected)return;
    if(!current.history.length&&!work.advance()){
      status.textContent="Готово тактов "+work.position()+" из "+count;
      timer=setTimeout(build,16);return;
    }
    let warning="";
    if(!current.history.length){
      const initial={...shapeVersion(score,work.result(),session.config,dynamics),revision:1};
      current.history=restoreVariant(score,current,initial,session);
      if(current.carry&&current.history.length===1&&!session.archive.some(x=>x?.id===current.variant)){
        try{current.history=carryMelody(score,current.carry,initial);}
        catch{warning="Не все правки мелодии совместимы с этим басом. Они остались в предыдущем рисунке.";}
      }
      delete current.carry;
    }
    hold.hidden=true;hero.section.hidden=box.hidden=save.hidden=false;
    draw();
    if(warning)message.textContent=warning;
    if(current.incompatible)sync.textContent="Часть правок не совпала с исходником. Оригинал сохранён.";
    if(changed)persist();
    if(playChoice){playChoice=false;if(!current.incompatible)start(true);return;}
    if(intent.auto&&!current.incompatible&&(intent.task||intent.short)){
      const pinned=intent.task;
      queueMicrotask(()=>{
        if(!panel.isConnected||preview||!intent.auto)return;
        intent.auto=false;
        if(intent.short){
          const first=intent.journey?.split??session.first;
          const firstNote=version().notes.find(n=>n.startBeat>=score.bars[first].a);
          if(!firstNote)return;
          const bar=doc.barIndexAtBeat(firstNote.startBeat);
          listen.stop();flush();
          app.phraseCourse.start({...plan(),first:bar,last:bar,step:"both",done:false,short:true},version(),false);
        }else if(pinned?.key===plan().key)start(true);
        else hero.error("Ноты изменились. Выберите прежнюю или текущую версию.");
      });
    }
  }
  let changed=false;
  function change(){
    changed=!!current;
    head.querySelector(".blindListen").setAttribute("hidden","");
    hero.section.hidden=true;
    clearTimeout(timer);clear();paused=false;
    session.level=level.selectedIndex;session.span=span.selectedIndex+5;
    score=scores[session.mode];
    const variant=variantId(session,meta);
    if(!session.variants.has(variant)){
      const melody=session.mode+"-"+session.level+"-"+session.span;
      const carry=melody===current?.melody&&current.history.length>1?current.history:null;
      session.variants.set(variant,{variant,melody,carry,id:key+variant,history:[],work:astraWork(score,session.level,session.span)});
    }
    current=session.variants.get(variant);work=current.work;
    hold.textContent="Приостановить";hold.hidden=false;box.hidden=save.hidden=true;
    build();
  }
  const saveHidden=()=>{if(document.hidden)flush();};
  document.addEventListener("visibilitychange",saveHidden);
  app.disposeWithPanel(()=>{document.removeEventListener("visibilitychange",saveHidden);clearTimeout(timer);flush();});
  level.onchange=change;
  span.onchange=()=>{change();rememberHands(session);};
  listen.seek(session.at?doc.timeMap.secondsToBeat(session.at/1000):score.bars[session.first].a);
  change();
  queueMicrotask(()=>heading.focus({preventScroll:true}));
}
