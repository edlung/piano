import {repeatFragment} from "./fragment.js";
import {renderDisputes} from "./disputes.js";
import { listenToSource } from "./source.js";
import { node,action } from "./elements.js";

export function mixReviewText(review){
  if(review.reason==="no_notes")return "После разделения ноты не найдены. Сохранён общий микс.";
  if(review.reason==="unavailable")return "Сверка с миксом не завершилась. Сохранены разделённые партии.";
  return (review.selected==="mix"?"В общем миксе лучше слышна недостающая партия. Сохранён микс.":"После сверки оставлены раздельные партии.")+
    " Интервалы с нажатиями по регистрам · микс "+review.mix+" · дорожки "+review.stems+".";
}

// Render peak amplitude, both note passes and the inferred pedal on one timeline.
export function renderRecording(panel,app) {
  const {doc}=app;
  const song=doc.song;
  const data=song?.analysis;
  if(song) action(panel,"Сделать версию для пианино",()=>app.open("arrange"),"pianoEntry");
  if(data?.modelWarning)node("p",panel,"Одна модель не нашла нот или не завершила обработку. Сохранён результат другой модели.");
  if(data?.mixReview)node("p",panel,mixReviewText(data.mixReview));
  if(data?.separation?.requested)node("p",panel,data.separation.fallback_to_mix?
    "Разделение не удалось. Использован общий микс.":
    "Дорожки разделены. До объединения · ведущая партия "+data.parts?.lead+" · бас "+data.parts?.bass);
  if (!song || song.sourceType!=="audio_import") {
    node("h3",panel,"Сравнение записи и MIDI");
    node("p",panel,"При импорте записи выберите «Сравнить обе». Здесь появятся звуковая волна, ноты двух моделей и участки для проверки.");
    action(panel,"Импортировать запись",()=>{ app.close(); app.openAudioImportDialog(); },"primaryButton");
    return;
  }
  const comp=data?.comparison;
  const suspects=new Set(comp?.suspect ?? []);
  const missing=new Set(comp?.primaryOnly ?? []);
  const block=node("section",panel,"","studioBlock");
  node("h3",block,comp ? "Piano Transcription и Transkun" : data?.engine==="transkun" ? "Transkun" : "Piano Transcription");
  node("p",block,comp ? "Совпало "+comp.matched+" · Только основная "+missing.size+" · Только Transkun "+comp.alternateOnly.length :
    "Для сравнения двух версий выберите «Сравнить обе» при импорте.");
  if(comp?.merged) node("p",block,"Объединено · добавлено "+comp.merged.added+" · отфильтровано "+comp.merged.removed);
  if(data?.tempoEvents?.length>1) node("p",block,"Изменения темпа · "+(data.tempoEvents.length-1));
  const timeline=node("section",panel,"","studioBlock");
  const canvas=/** @type {HTMLCanvasElement} */(node("canvas",timeline,"","compareChart"));
  canvas.width=1080;canvas.height=350;
  canvas.setAttribute("aria-label","Амплитуда записи, ноты MIDI и нажатия педали");
  const ctx=canvas.getContext("2d");
  const end=Math.max(1,Number(data?.durationBeats) || song.durationBeats);
  const x=b=>b/end*canvas.width;
  const peaks=data?.waveform ?? [];
  ctx.fillStyle="#8b8cae";
  peaks.forEach((level,i)=>{
    const half=Math.max(1,level*.44);
    const pos=x(doc.timeMap.secondsToBeat(i*data.duration/peaks.length));
    ctx.fillRect(Number.isFinite(pos)?pos:i*canvas.width/peaks.length,54-half,1.7,half*2);
  });
  const line = (pitch,at,len,colour)=>{
    ctx.fillStyle=colour;
    ctx.fillRect(x(at),118+(108-pitch)*2.28,Math.max(2,x(len)),4);
  };
  const active=[...doc.baseArrangement.leftHand,...doc.baseArrangement.rightHand];
  const arrangementIds=new Set(active.map(n=>n.id));
  const originals=new Set(song.notes.map(n=>n.id));
  const alternate=new Set((comp?.alternateOnly??[]).map(n=>n.addedId).filter(Boolean));
  for(const n of active) line(n.pitch,n.startBeat,n.durationBeats,
    alternate.has(n.id)?"#c4a2ff":suspects.has(n.id)?"#ff9678":missing.has(n.id)?"#f7d995":
    originals.has(n.id)?"#65e1ce":"#f2f4ff");
  const pedal=data?.pedal ?? [];
  ctx.fillStyle="#b698fc";
  pedal.forEach((e,i)=>{
    if(e.value>=64)ctx.fillRect(x(e.beat),335,x((pedal[i+1]?.beat??end)-e.beat),7);
  });
  node("small",timeline,comp ? "Текущие ноты. Мятный · совпали    Жёлтый · основная    Сиреневый · Transkun    Коралловый · возможный обертон    Белый · добавлено вручную" : "Верхняя полоса показывает амплитуду, ниже расположены ноты.");
  node("p",timeline,"Предполагаемых нажатий педали · "+pedal.filter(e=>e.value>=64).length+"  /  Левая рука · "+doc.arrangement.leftHand.length+"  /  Правая · "+doc.arrangement.rightHand.length);
  const bar=/** @type {HTMLInputElement} */ (node("input",timeline,"","listenBar"));
  bar.type="range";bar.min="0";bar.max=String(end);bar.step="0.01";bar.value=String(app.currentBeat());
  bar.setAttribute("aria-label","Место прослушивания");
  const at=node("small",timeline);
  const ranked=data?.errorRisk ? active.filter(n=>n.id in data.errorRisk)
    .sort((a,b)=>a.startBeat-b.startBeat) : [];
  if(ranked.length) node("small",timeline,"Риск от 0 до 100 учитывает согласие моделей, громкость и длительность. Это ориентир для проверки на слух.");
  function indicate() {
    const beat=Number(bar.value);
    at.textContent="Такт "+(doc.barIndexAtBeat(beat)+1)+" · "+doc.timeMap.beatToSeconds(beat).toFixed(1)+" с";
    if(ranked.length) {
      let lo=0,hi=ranked.length;
      while(lo<hi) {
        const mid=(lo+hi)>>>1;
        if(ranked[mid].startBeat<beat) lo=mid+1; else hi=mid;
      }
      const before=ranked[lo-1],after=ranked[lo];
      const note=before && (!after || beat-before.startBeat<after.startBeat-beat)?before:after;
      while(lo>0 && ranked[lo-1].startBeat>=note.startBeat-.035) lo--;
      const scores=[];
      while(lo<ranked.length && ranked[lo].startBeat<=note.startBeat+.035) {
        const n=ranked[lo++];
        scores.push(app.pitchName(n.pitch)+" "+data.errorRisk[n.id]);
      }
      at.textContent+=" · риск "+scores.join(", ");
    }
  }
  const source=listenToSource(song,timeline,bar,doc.timeMap,indicate);
  if(source) {
    source.seek();
    app.disposeWithPanel(source.dispose);
  }
  const seek=()=>{ indicate(); source?.seek(); };
  bar.oninput=seek;
  indicate();
  canvas.onclick=e=>{bar.value=String(end*e.offsetX/canvas.clientWidth);seek();};
  const openIds=renderDisputes(panel,app,source,bar,seek);
  panel.append(timeline);
  repeatFragment(timeline,app,bar);
  app.tools.backing.render(timeline,bar);
  action(timeline,"Слушать MIDI отсюда",()=>{app.tools.backing.clear();app.listen(Number(bar.value));},"primaryButton");
  if (comp && !comp.merged && [...suspects].some(id=>openIds.has(id))) {
    const review=node("section",panel,"","studioBlock");
    const current=arrangementIds;
    const notes=song.notes.filter(n=>suspects.has(n.id) && current.has(n.id) && openIds.has(n.id));
    node("h3",review,"Проверить на слух · "+notes.length);
    node("p",review,"Эти более тихие ноты есть только у основной модели. Возможны настоящие октавы и квинты. Нажмите, чтобы перейти к ноте.");
    const row=node("div",review,"","scoreRows");
    const selected=new Set();
    const footer=node("div",review,"","labButtons");
    const prev=action(footer,"Назад",()=>draw(page-1));
    const info=node("small",footer);
    const next=action(footer,"Дальше",()=>draw(page+1));
    const remove=action(review,"Убрать отмеченные ноты с возможностью отмены",()=>app.filter(selected));
    let page=0;
    function draw(index) {
      page=index;
      row.replaceChildren();selected.clear();
      const visible=notes.slice(page*20,page*20+20);
      info.textContent=(page+1)+" / "+Math.ceil(notes.length/20);
      footer.hidden=notes.length<=20;
      prev.disabled=!page;
      next.disabled=page*20+20>=notes.length;
      const check=()=>{remove.disabled=!selected.size || selected.size>=current.size;};
      for(const n of visible) {
        const entry=node("div",row,"","studioLine");
        const select=/** @type {HTMLInputElement} */(node("input",entry));
        select.type="checkbox";select.checked=true;
        select.setAttribute("aria-label","Убрать "+app.pitchName(n.pitch)+" · такт "+(doc.barIndexAtBeat(n.startBeat)+1));
        selected.add(n.id);
        select.onchange=()=>{if(select.checked) selected.add(n.id);else selected.delete(n.id);check();};
        const risk=data.errorRisk?.[n.id];
        action(entry,app.pitchName(n.pitch)+" · такт "+(doc.barIndexAtBeat(n.startBeat)+1)+(risk!=null?" · риск "+risk+"/100":""),()=>app.review(n));
      }
      check();
    }
    remove.hidden=!notes.length;
    if(notes.length) draw(0);
    node("small",review,"Применяется только к отмеченным нотам на текущей странице. Риск — оценка по согласованности моделей, громкости и длительности.");
  }
}
