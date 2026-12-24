import {setBook} from "./piano-book.js";
import {mergeBooks,alike} from "./book-merge.js";
import { table } from "./storage.js";
import { getToken } from "../auth-client.js";
import {deliver,reconcile} from "./reconcile.js";
import {updatePin} from "./offline.js";
import {keep} from "./journal.js";
import {mergeHistory} from "../practice-history.js";
const outbox=table("sync-outbox-v1");

const prefix="piano:sync:1:";
const storageKey=(user,id)=>prefix+user+":"+id;
const uid=()=>crypto.randomUUID();
function read(user,id) {
  try { return JSON.parse(localStorage.getItem(storageKey(user,id)) || "null"); }
  catch { return null; }
}
function write(value) {
  try { localStorage.setItem(storageKey(value.owner,value.local),JSON.stringify(value)); }
  catch { /* A private tab may only sync during its lifetime. */ }
}

// Transient network failures can recover. Replaying a rejected payload or
// overwriting unresolved musical edits repeatedly never fixes either.
export function syncFailure(status) {
  if(status===401) return "login";
  if(status===409) return "conflict";
  return status>=400 && status<500 && ![408,425,429].includes(status) ? "paused" : "retry";
}
export const retryMs=attempt=>Math.min(120000,5000*2**Math.min(5,attempt));

export function createSync({owner,app,snapshot}) {
  const {doc,state,notify}=app;
  let current=null, timer=0, retry=0, failures=0;
  const pending=new Map();
  let running=Promise.resolve(true);
  function linked() {
    return current && current.owner===owner() && current.song===doc.song ? current : null;
  }
  const watchers=new Set();
  function status() {
    const link=linked();
    if(!link) return "Только здесь";
    if(link.rejected) return "Отклонено Mac mini · на устройстве осталась копия";
    if(link.conflict) return "Нужно выбрать версию";
    if(link.failed) return "Только здесь · не удалось сохранить очередь";
    if(link.sending || pending.size) return "В очереди";
    return link.confirmed?"Сохранено на Mac mini · "+new Date(link.confirmed).toLocaleString("ru-RU"):"Проверяем синхронизацию";
  }
  function emit() {for(const fn of watchers) fn(status());}
  function watch(fn) {watchers.add(fn);fn(status());return ()=>watchers.delete(fn);}
  function detach() {current=null;emit();}
  function bind(id,documentId,revision,confirmed=Date.now()) {
    const descriptor={pianoBase:doc.provenance?.piano17??null,owner:owner(),local:state.currentRecentId,source:doc.documentId,id,documentId,revision,confirmed};
    if(descriptor.local) write(descriptor);
    last=JSON.stringify(app.drafts.position());
    current={...descriptor,song:doc.song,writer:uid(),conflict:false};emit();
  }
  /** Remember where a piece that is no longer open was saved. */
  function record(link) {write({pianoBase:null,owner:owner(),confirmed:Date.now(),...link});}
  /** A piece deleted from the library is no longer synchronised from here. */
  async function forget(id) {
    if(linked()?.id===id) await disconnect();
    const mine=prefix+owner()+":";
    for(const key of Object.keys(localStorage)) {
      if(!key.startsWith(mine)) continue;
      const local=key.slice(mine.length);
      if(read(owner(),local)?.id===id) localStorage.removeItem(key);
    }
    for(const row of await list()) if(row.project===id && !row.delivered) await outbox.remove(row.id);
  }
  function restore(local) {
    const saved=read(owner(),local);
    if (saved?.owner===owner() && owner() && saved?.source===doc.documentId) {
      last=JSON.stringify(app.drafts.position());
      current={...saved,song:doc.song,writer:uid(),conflict:false,fresh:true};
    }
    void flush();
  }
  async function disconnect() {
    const link=linked();
    detach();
    if(!link) return;
    try {localStorage.removeItem(storageKey(link.owner,link.local));} catch { /* private tab */ }
    await Promise.allSettled([...pending.values()]);
    for (const row of await list()) {
      if(row.local===link.local && row.project===link.id && !row.delivered)
        await outbox.change(row.id,latest=>({...latest,paused:true}));
    }
  }
  function schedule(immediate=false) {
    const link=linked();
    if(!link || link.conflict) return Promise.resolve(false);
    last=JSON.stringify(app.drafts.position());
    const data=snapshot();
    const change=uid();
    data.provenance.lesson.delivery=change;
    data.documentId=link.documentId;
    data.revision=link.revision+1;
    const row={pianoBase:link.pianoBase,id:link.writer,change,owner:link.owner,local:link.local,source:link.source,project:link.id,data};
    link.sending=true;link.failed=false;link.rejected=false;emit();
    const saving=outbox.put(row).then(()=>true,()=>{
      link.sending=false;link.failed=true;emit();
      notify("Не удалось поставить синхронизацию в очередь. Сохраните проект в файл.",{type:"error"});
      return false;
    });
    pending.set(row.change,saving);
    saving.then(()=>{pending.delete(row.change);emit();});
    clearTimeout(timer);
    if(immediate===true) return saving.then(ok=>ok && flush());
    timer=window.setTimeout(flush,1100);
    return saving;
  }
  async function list() {
    return (await outbox.all()).filter(row=>owner() && row.owner===owner());
  }
  async function send() {
    const account=owner();
    if(!account) return false;
    clearTimeout(retry);
    await Promise.allSettled([...pending.values()]);
    let ok=true;
    for(const row of await list()) {
      if(account!==owner() || row.owner!==account) return false;
      const link=linked();
      const same=link && link.local===row.local && link.id===row.project;
      if(row.paused || (row.conflict && row.detail)) {
        if(same && (link.writer===row.id || link.fresh)) {
          link.sending=false;link.rejected=Boolean(row.rejected);
          if(row.conflict) {link.conflict=true;link.detail=row.detail;}
          ok=false;emit();
        }
        continue;
      }
      if(same) {link.sending=true;emit();}
      try {
        const data=await deliver(row,owner);
        if(row.owner!==owner()) return false;
        failures=0;
        const version=data.revision,confirmed=Date.now();
        const lesson=data.provenance.lesson;
        if(data!==row.data) {
          const rows=lesson.sessions.map(r=>({...r,documentId:row.source,localRecent:row.local}));
          mergeHistory(localStorage,rows);
          keep(row.source,lesson.journal);
          if(same && linked()===link) {app.checkpoints.merge(lesson.study);app.renderHistoryUi();}
        }
        const pianoBase=data.provenance?.piano17??null;
        const sent=row.data.provenance?.piano17??null;
        const known=read(row.owner,row.local);
        if(known?.id===row.project && known.revision<version) write({...known,pianoBase,revision:version,confirmed});
        // A newer edit could have arrived during PUT. Advance that edit only
        // when it was created by the same writer, never another browser tab.
        if(same && (link.writer===row.id || link.fresh)) {
          link.pianoBase=pianoBase;
          if(link===linked()&&!alike(sent,pianoBase)){
            const merged=mergeBooks(sent,doc.provenance?.piano17??null,pianoBase,()=>doc);
            if(merged){
              setBook(doc,merged);void app.drafts.snapshot();
              link.received=merged;
            }
          }
          link.revision=version;
          link.confirmed=confirmed;link.sending=false;link.failed=false;link.conflict=false;
          link.fresh=false;
        }
        await outbox.change(row.id,latest=>{
          if(latest.change===row.change) return null;
          if(data!==row.data){
            const merged=reconcile(latest.data,data,true,sent);
            if(!merged){
              if(same){link.conflict=true;link.sending=false;}
              return {...latest,conflict:true,detail:"Новые изменения пересекаются. Сравните версии."};
            }
            latest.data=merged;
          }
          latest.pianoBase=pianoBase;
          latest.data.revision=version+1;
          if(same) link.sending=true;
          return latest;
        });
        emit();
        try {await updatePin(row,data);}
        catch {notify("Пьеса сохранена. Не удалось обновить офлайн-копию.",{type:"error"});}
      } catch(error) {
        ok=false;
        if(row.owner!==owner()) return false;
        const reason=syncFailure(error.status);
        if(reason==="login") return false;
        if(reason==="paused") {
          if(same) {link.sending=false;link.rejected=true;emit();}
          await outbox.change(row.id,latest=>latest.change===row.change?
            {...latest,paused:true,rejected:error.status}:latest);
          notify("Mac mini отклонил запись. Сохраните копию в «Моих пьесах».",{type:"error"});
        } else if(reason==="conflict") {
          if(same) {link.sending=false;link.conflict=true;link.detail=error.detail;emit();}
          await outbox.change(row.id,latest=>({...latest,conflict:true,detail:error.detail}));
          notify("Конфликт версий. В «Моих пьесах» можно сохранить копию.",{type:"error"});
        } else {
          clearTimeout(retry);
          retry=window.setTimeout(flush,retryMs(failures++));
          if(!row.warned) {
            await outbox.change(row.id,latest=>({...latest,warned:true}));
            notify("Изменения остались в очереди на устройстве. Повторим отправку автоматически.");
          }
          break;
        }
      }
    }
    return ok;
  }
  function flush() {
    const run=async()=>navigator.locks?.request ? await navigator.locks.request("piano-sync-outbox",send) : await send();
    running=running.then(run,run).catch(()=>false);
    return running;
  }
  window.addEventListener("online",()=>{failures=0;void flush();});
  function handoff() {
    const worker=navigator.serviceWorker?.controller;
    if(!owner() || !worker || !navigator.locks) return void flush();
    worker.postMessage({type:"PIANO_SYNC",owner:owner(),token:getToken()});
  }
  navigator.serviceWorker?.addEventListener("message",e=>{
    if(e.data?.type==="PIANO_SYNC_RESULT") void flush();
  });
  window.addEventListener("pagehide",handoff);
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden) {void flush();return;}
    if(linked() && (state.playing || JSON.stringify(app.drafts.position())!==last))
      void schedule().then(handoff);
    else handoff();
  });
  // Position changes that did not involve pause (e.g. seeking between bars).
  let last="";
  setInterval(()=>{
    if(!linked() || document.hidden || state.playing) return;
    const stamp=JSON.stringify(app.drafts.position());
    if(last && last!==stamp) schedule();
    last=stamp;
  },15000);
  return {watch,bind,record,forget,known:local=>Boolean(read(owner(),local)),restore,detach,linked,schedule,flush,disconnect,list,discard:id=>outbox.remove(id)};
}
