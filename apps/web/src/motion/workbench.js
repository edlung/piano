import {action,node} from "../studio/elements.js";
import {pitchName} from "../piano-utils.js";
import {icon} from "./icons.js";

// Keep the document's existing edit/undo path. Both the compact note toolbar
// and this inspector use the same commands and the same selected note id.
export function workbench(app,host) {
  const {doc,state,elements:el}=app;
  const board=node("section",host,"","onlyMotion noteBench");
  host.prepend(board);
  const line=node("div",board,"","benchHeading");
  node("h2",line,"Правка нот");
  const undo=action(line,"Отменить",()=>el.undo.click(),"benchUndo");
  const selector=node("div",board,"","noteSelector");
  const previous=action(selector,"",()=>step(-1),"notePrev");
  const select=action(selector,"",()=>selected()?app.listenToSelectedNote():step(0),"noteListen");
  const title=node("strong",select);
  const info=node("span",select);
  const next=action(selector,"",()=>step(1),"noteNext");
  previous.innerHTML=icon("chevron");
  next.innerHTML=icon("chevron");
  previous.setAttribute("aria-label","Предыдущая нота");
  next.setAttribute("aria-label","Следующая нота");
  const strip=node("div",board,"","noteSequence");
  strip.setAttribute("role","group");
  strip.setAttribute("aria-label","Ноты рядом с позицией игры");
  const edits=node("div",board,"","noteEdits");
  const fields=[];
  for(const [name,less,more] of [
    ["Высота",el.pitchDown,el.pitchUp],["Начало",el.timeBack,el.timeForward],["Длина",el.shorter,el.longer],
  ]) {
    const group=node("div",edits);
    node("small",group,name);
    const pair=node("div",group);
    function adjust(control,symbol) {
      const b=action(pair,symbol,()=>control.click());
      b.setAttribute("aria-label",control.getAttribute("aria-label")||control.title);
      b.title=control.title;
    }
    adjust(less,"−");
    const value=node("output",pair);
    value.setAttribute("aria-label",name);
    fields.push(value);
    adjust(more,"+");
  }
  const tail=node("div",board,"","benchTail");
  const clear=action(tail,"Снять выбор",()=>el.noteToolbarClose.click());
  const remove=action(tail,"Удалить ноту",()=>el.deleteNote.click(),"dangerGhost");
  const status=node("small",board,"","benchHint");
  status.setAttribute("role","status");
  const list=[];
  let arranged,version,position=-1;
  const selected=()=>list[position];
  function step(direction) {
    if(!list.length || state.playing) return;
    pick((position<0?nearby():position)+direction);
  }
  function nearby() {
    const now=app.currentBeat();
    // Prefer the chord under the playhead even when we are between attacks.
    let sounding=-1;
    for(let i=0;i<list.length;i++) {
      const n=list[i];
      if(n.startBeat>now+.01)return sounding<0?i:sounding;
      if(n.startBeat+n.durationBeats>now && (sounding<0 || n.startBeat>list[sounding].startBeat+.01))sounding=i;
    }
    return sounding<0?list.length-1:sounding;
  }
  function pick(index) {
    const n=list[index];
    if(!n || state.playing) return;
    const hadFocus=strip.contains(document.activeElement);
    if(!state.paused && Math.abs(app.currentBeat()-n.startBeat)>.0001) app.seekToBeat(n.startBeat);
    state.selectedNoteId=n.id;
    state.selectedChordKey=null;
    app.updateEditor();
    app.draw();
    if(hadFocus)strip.querySelector("button[aria-pressed=true]")?.focus({preventScroll:true});
    app.audio.resume().catch(()=>{});
    app.audio.playNote(n.pitch,.32,n.velocity);
  }
  function sync() {
    if(!app.prefs.enabled || el.shell.classList.contains("sidebarCollapsed") || host.hidden) return;
    if(arranged!==doc.arrangement || version!==doc.version) {
      arranged=doc.arrangement;
      version=doc.version;
      list.length=0;
      for(const n of doc.allNotes()) list.push(n);
      list.sort((a,b)=>a.startBeat-b.startBeat || a.pitch-b.pitch);
    }
    position=state.selectedNoteId==null?-1:list.findIndex(n=>n.id===state.selectedNoteId);
    const n=selected();
    const current=n?position:nearby();
    const disabled=state.playing || !list.length;
    const editable=n && !disabled;
    previous.disabled=disabled || current===0;
    next.disabled=disabled || current===list.length-1;
    select.disabled=disabled;
    undo.disabled=!doc.canUndo || state.playing;
    title.textContent=n?pitchName(n.pitch)+" · "+(n.hand==="left"?"Левая рука":"Правая рука"):"Выбрать ноту";
    info.textContent=n?"Слушать в такте "+(app.barIndexAtBeat(n.startBeat)+1):"В позиции игры";
    edits.hidden=tail.hidden=!editable;
    clear.disabled=remove.disabled=!editable;
    if(n) {
      fields[0].textContent=pitchName(n.pitch);
      const format=v=>Number(v.toFixed(2)).toLocaleString("ru-RU");
      fields[1].textContent=format(n.startBeat-doc.beatAtBarIndex(app.barIndexAtBeat(n.startBeat))+1);
      fields[2].textContent=format(n.durationBeats);
    }
    status.textContent=state.playing?"Поставьте игру на паузу для правки.":!list.length?"Откройте пьесу для редактирования.":
      n?"Нота "+(position+1)+" из "+list.length+" · начало и длина в долях":"Нажмите на ноту здесь или на дорожке.";
    const focus=strip.contains(document.activeElement);
    const prior=focus?document.activeElement.getAttribute("data-note"):null;
    strip.replaceChildren();
    const first=Math.max(0,Math.min(current-3,list.length-7));
    const slice=list.slice(first,first+7);
    const low=Math.min(...slice.map(item=>item.pitch));
    const range=Math.max(5,Math.max(...slice.map(item=>item.pitch))-low);
    for(const [i,item] of slice.entries()) {
      const key=action(strip,"",()=>pick(first+i),item.hand);
      key.dataset.note=String(item.id);
      key.disabled=disabled;
      key.setAttribute("aria-pressed",String(n===item));
      key.setAttribute("aria-label",pitchName(item.pitch)+" · "+(item.hand==="left"?"левая":"правая")+" · такт "+(app.barIndexAtBeat(item.startBeat)+1));
      const mark=node("i",key);
      mark.style.bottom=23+Math.round((item.pitch-low)/range*22)+"px";
      node("span",key,pitchName(item.pitch));
      if(focus && key.dataset.note===prior) key.focus({preventScroll:true});
    }
  }
  return sync;
}
