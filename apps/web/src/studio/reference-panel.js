import {action,node} from "./elements.js";
import {assessReference,maxReferenceBytes,readReference,toleranceMs} from "./reference-score.js";

// Only the current tab owns the reference. Never put the name, bytes or
// comparison into a document, history, network request or browser database.
export function renderReference(box,app,state,refresh) {
  const {doc}=app;
  const title=node("div",box,"","studioLine");
  node("strong",title,"Эталонный MIDI");
  const reset=()=>{
    state.reference=null;state.offset=0;state.index=0;state.last=null;
    refresh();
  };
  if(!state.reference) {
    node("p",box,"Выберите MIDI того же исполнения. Сравним высоту и время нажатий с допуском ±"+toleranceMs+" мс. Другая версия пьесы даст ложные расхождения.");
    const input=/** @type {HTMLInputElement} */(node("input",box));
    input.type="file";input.accept=".mid,.midi,audio/midi";
    input.setAttribute("aria-label","Эталонный MIDI");
    const message=node("p",box,"","notice");message.setAttribute("role","alert");
    node("small",box,"До 2 МБ. Файл остаётся в этой вкладке. После перезагрузки выберите его заново.");
    input.onchange=async()=>{
      const file=input.files?.[0];
      if(!file) return;
      const song=doc.song;
      input.disabled=true;
      try {
        if(file.size>maxReferenceBytes) throw Error("Выберите MIDI до 2 МБ.");
        const notes=readReference(await file.arrayBuffer());
        if(!box.isConnected || doc.song!==song) return;
        state.reference={name:file.name,notes};
        state.offset=0;state.index=0;state.last=null;
        refresh();
      } catch(error) {
        input.disabled=false;input.value="";
        message.textContent=error instanceof Error?error.message:"Не удалось открыть файл.";
      }
    };
    return null;
  }
  action(title,"Убрать эталон",reset);
  node("small",box,state.reference.name+" · только в этой вкладке · допуск ±"+toleranceMs+" мс","refFile");
  const result=assessReference(doc,state.reference.notes,state.offset);
  const {outside,report}=result;
  if(report) {
    const stats=node("table",box,"","auditStats");
    stats.setAttribute("aria-label","Сверка нажатий с эталоном");
    const header=stats.createTHead().insertRow();
    for(const label of ["Ноты","После импорта","Сейчас"]) node("th",header,label).setAttribute("scope","col");
    const rows=stats.createTBody();
    for(const [key,name] of [["matched","Совпало"],["missing","Пропущено"],["extra","Лишних"]]) {
      const row=rows.insertRow();
      node("th",row,name).setAttribute("scope","row");
      node("td",row,report.before[key]);
      node("td",row,report.after[key]);
    }
    const count=s=>s.missing+s.extra;
    const delta=count(report.before)-count(report.after);
    const line=node("div",box,"","studioLine");
    const status=node("strong",line,delta>0?"Ошибок меньше на "+delta:delta<0?"Ошибок больше на "+(-delta):
      "Нот в эталоне · "+report.expected,delta<0?"auditWorse":"auditGain");
    status.setAttribute("role","status");
    action(line,"Скачать отчёт",()=>app.downloadBlob(JSON.stringify(report,null,2),"piano-check.json","application/json"));
  }
  if(outside) node("p",box,report?"За границами записи · "+outside+". Эти ноты не вошли в таблицу. Проверьте сдвиг.":
    "Все ноты эталона вне записи. Уточните сдвиг или выберите другой файл.","notice");
  if(report && report.after.matched<report.expected*.4 && countNotes(doc)>2) {
    node("p",box,"Мало совпадений. Проверьте, что это одно исполнение и начала записей совпадают.","notice");
  }
  const details=/** @type {HTMLDetailsElement} */(node("details",box,"","refOffset"));
  node("summary",details,"Сдвиг эталона · "+(state.offset>0?"+":"")+state.offset+" мс");
  details.open=!report;
  node("p",details,"Плюс сдвигает MIDI позднее. Например, при секунде тишины в начале аудио укажите 1000. Темп не меняется.");
  const form=/** @type {HTMLFormElement} */(node("form",details));
  const input=/** @type {HTMLInputElement} */(node("input",form));
  input.type="number";input.min="-86400000";input.max="86400000";input.step="1";
  input.required=true;input.value=String(state.offset);
  input.setAttribute("aria-label","Сдвиг эталона, мс");
  node("button",form,"Применить").setAttribute("type","submit");
  const align=value=>{state.offset=value;state.index=0;state.last=null;refresh();};
  form.onsubmit=e=>{e.preventDefault();if(form.reportValidity()) align(input.valueAsNumber);};
  const row=node("div",details,"","labButtons");
  if(doc.song.notes.length) action(row,"Совместить первые ноты",()=>{
    const first=doc.song.notes.reduce((low,n)=>Math.min(n.startBeat,low),Infinity);
    align(Math.round((doc.timeMap.beatToSeconds(first)-state.reference.notes[0].time)*1000));
  });
  if(state.offset) action(row,"Сбросить сдвиг",()=>align(0));
  node("small",box,"Проверяем только нажатия. В пьесу попадут лишь выбранные вами правки.");
  return result;
}

function countNotes(doc) {
  const {leftHand,rightHand}=doc.baseArrangement;
  return leftHand.length+rightHand.length;
}
