import {node,action} from "./elements.js";
import {attachSource} from "./source.js";
import {fingerprint} from "./import-cache.js";
import {preview} from "./listen.js";
import {changeAttack,confirmAttack,reviewQueue,scoreNotes} from "./attack-review.js";
import {chordProposal,chordReview} from "./chord-review.js";
import {renderReference} from "./reference-panel.js";

const positions=new WeakMap();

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
  const state=positions.get(song)??{mode:"models",all:false,index:0,last:null};
  positions.set(song,state);
  const queue=reviewQueue(song,doc.baseArrangement);
  const pending=queue.filter(n=>!n.done);
  const openIds=new Set(pending.filter(n=>n.remove).map(n=>n.id));
  const done=queue.length-pending.length;
  const comparison=song.analysis?.comparison;
  const checking=state.mode==="reference";
  const box=node("section",panel,"","studioBlock disputes");
  const heading=node("div",box,"","studioLine");
  const title=node("h3",heading,checking?"Сверка нажатий":"Проверка на слух");
  title.tabIndex=-1;
  function refresh(anchor="title") {
    if(song!==doc.song) return;
    app.open("compare");
    const next=/** @type {HTMLElement} */(document.querySelector(".studioDialog .disputes"));
    const target=next?.querySelector(anchor==="task"?".reviewStep":"h3")??next;
    if(target instanceof HTMLElement) {
      target.focus({preventScroll:true});
      target.scrollIntoView({block:"nearest"});
    }
  }
  action(heading,checking?"К записи":"Сверить с MIDI",()=>{
    state.mode=checking?"models":"reference";
    state.index=0;state.last=null;refresh();
  });
  if(doc.transpose) node("small",box,"Сверка и фрагменты звучат в исходной тональности. Для экспорта без транспонирования верните сдвиг в 0.","notice");
  const reference=checking?renderReference(box,app,state,()=>refresh()):null;
  if(!checking && queue.length) {
    const progress=node("div",box,"","reviewProgress");
    const score=node("div",progress,"","studioLine");
    node("strong",score,"Проверено "+done+" из "+queue.length);
    node("small",score,"Изменено · "+queue.filter(n=>n.changed).length);
    const meter=/** @type {HTMLProgressElement} */(node("progress",progress));
    meter.max=queue.length;meter.value=done;meter.setAttribute("aria-label","Проверенные места");
    if(done || state.all) action(box,state.all?"Только оставшиеся":"Все места",()=>{
      state.all=!state.all;state.index=0;refresh("task");
    });
  }
  if(!checking && comparison?.merged?.removed && !comparison.filteredPrimary) {
    node("small",box,"В старой версии нет данных об отброшенных нотах. Повторите импорт с объединением моделей, чтобы их проверить.");
  }
  const notes=checking?(reference?.errors??[]):state.all?queue:pending;
  const last=state.last?.version===doc.version?state.last:null;
  if(notes.length) {
    renderStep();
  } else if(checking ? reference?.report : queue.length) {
    const summary=node("strong",box,checking?"Все нажатия в пределах записи совпали":"Все расхождения разобраны","reviewStep auditGain");
    summary.tabIndex=-1;summary.setAttribute("role","status");
  } else if(!checking) {
    node("small",box,comparison?"Нет доступных расхождений между моделями.":"Если есть MIDI того же исполнения, сверьте его с полученными нотами.");
  }
  if(last) action(box,last.keep?"Отменить решение":"Отменить правку",()=>{
    if(doc.song!==song || doc.version!==last.version) return;
    app.undoEdit();
    state.index=last.index;state.all=last.all;state.last=null;refresh("task");
  });
  if(!source) reconnect(panel,app);
  return openIds;

  function renderStep() {
    const step=node("div",box,"","reviewStep");
    step.tabIndex=-1;
    const nav=node("div",step,"","studioLine");
    const prev=action(nav,"‹",()=>show(state.index-1));
    const count=node("strong",nav);
    const next=action(nav,"›",()=>show(state.index+1));
    prev.setAttribute("aria-label","Предыдущее расхождение");
    next.setAttribute("aria-label","Следующее расхождение");
    const info=node("div",step,"","reviewPitch");
    info.setAttribute("aria-live","polite");
    const tag=node("strong",info);
    const description=node("span",info);
    const controls=node("div",step,"","labButtons");
    const score=scoreNotes(doc.baseArrangement);
    let from=0,to=0;
    const clip=events=>({notes:events,first:from,last:to});
    const player=preview(app,controls,"MIDI фрагмента",()=>clip(score));
    panel.querySelector("audio")?.addEventListener("play",player.stop);
    if(checking) preview(app,controls,"Эталон фрагмента",()=>clip(reference.target),player);
    else preview(app,controls,"Вариант правки",()=>clip(scoreNotes(changeAttack(doc.baseArrangement,notes[state.index]))),player);
    if(source) action(controls,"Оригинал фрагмента",async()=>{
      player.stop();app.tools.backing.pause();
      try {await source.clip(from,to);} catch {if(box.isConnected) app.notify("Не удалось воспроизвести оригинал.");}
    });
    const choices=node("div",step,"","labButtons");
    const keep=action(choices,"Оставить как есть",()=>apply(true));
    const edit=action(choices,"",()=>apply(false),"primaryButton");
    const group=node("div",step,"","chordReview");
    function show(index) {
      player.stop();source?.pause();
      state.index=Math.max(0,Math.min(index,notes.length-1));
      const n=notes[state.index];
      count.textContent="Расхождение "+(state.index+1)+" / "+notes.length;
      prev.disabled=state.index===0;next.disabled=state.index===notes.length-1;
      tag.textContent=app.pitchName(n.pitch);
      const kind=checking?(n.remove?"Лишняя нота":"Пропущенная нота"):
        n.origin==="primary"?"Только основная модель":"Только Transkun";
      const status=n.filtered?" · отфильтрована при импорте":n.added?" · добавлена при импорте":"";
      description.textContent="Такт "+(doc.barIndexAtBeat(n.beat)+1)+" · "+doc.timeMap.beatToSeconds(n.beat).toFixed(2)+" с · "+kind+
        status+(n.done?" · проверено":"");
      from=Math.max(0,n.beat-1);to=n.beat+Math.max(1.2,Math.min(n.duration,6));
      slider.value=String(from);seek();
      slider.dispatchEvent(new Event("fragmentposition"));
      if(!checking) {
        const related=chordProposal(pending,n,b=>doc.timeMap.beatToSeconds(b),score);
        chordReview(group,app,related,player,clip,(next,changed)=>{
          if(doc.song!==song || !doc.edit(()=>next,{immutable:true})) return;
          if(changed) app.afterArrangementChanged();
          app.updateUi();app.draw();
          state.last={version:doc.version,index:state.index,all:state.all,keep:!changed};
          refresh("task");
        });
      }
      keep.hidden=checking || n.done;
      edit.textContent=n.remove?"Убрать эту ноту":"Добавить эту ноту";
      edit.disabled=n.remove && score.length<=1;
      if(edit.disabled) description.textContent+=" · последнюю ноту удалить нельзя";
    }
    function apply(accept) {
      const n=notes[state.index];
      if(doc.song!==song || !box.isConnected || !n || (!accept && edit.disabled)) return;
      const change=accept?confirmAttack:changeAttack;
      if(!doc.edit(base=>change(base,n),{immutable:true})) return;
      if(!accept) app.afterArrangementChanged();
      app.updateUi();app.draw();
      state.last={version:doc.version,index:state.index,all:state.all,keep:accept};
      refresh("task");
    }
    show(state.index);
  }
}
