import { table } from "./storage.js";
import { getToken } from "../auth-client.js";
import { updateProject } from "../project-store.js";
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

export function createSync({owner,app,snapshot}) {
  const {doc,state,notify}=app;
  let current=null, timer=0, retry=0;
  const pending=new Map();
  let running=Promise.resolve(true);
  function linked() {
    return current && current.owner===owner() && current.song===doc.song ? current : null;
  }
  function detach() {current=null;}
  function bind(id,documentId,revision) {
    const descriptor={owner:owner(),local:state.currentRecentId,source:doc.documentId,id,documentId,revision};
    if(descriptor.local) write(descriptor);
    last=JSON.stringify(app.drafts.position());
    current={...descriptor,song:doc.song,writer:uid(),conflict:false};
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
    data.documentId=link.documentId;
    data.revision=link.revision+1;
    const row={id:link.writer,change:uid(),owner:link.owner,local:link.local,source:link.source,project:link.id,data};
    const saving=outbox.put(row).then(()=>true,()=>{
      notify("Не удалось поставить синхронизацию в очередь. Сохраните проект в файл.",{type:"error"});
      return false;
    });
    pending.set(row.change,saving);
    saving.then(()=>pending.delete(row.change));
    clearTimeout(timer);
    if(immediate===true) return saving.then(ok=>ok && flush());
    timer=window.setTimeout(flush,1100);
    return saving;
  }
  async function list() {
    return (await outbox.all()).filter(row=>owner() && row.owner===owner());
  }
  async function send() {
    if(!owner()) return false;
    await Promise.allSettled([...pending.values()]);
    let ok=true;
    for(const row of await list()) {
      if(!owner() || row.owner!==owner()) break;
      const link=linked();
      const same=link && link.local===row.local && link.id===row.project;
      if(row.paused) continue;
      if(row.conflict) {
        if(same) link.conflict=true;
        ok=false;
        continue;
      }
      try {
        const result=row.delivered ? {ok:true} : await updateProject(row.project,row.data);
        if(!result.ok) throw Error();
        const version=row.data.revision;
        const known=read(row.owner,row.local);
        if(known?.id===row.project && known.revision<version) write({...known,revision:version});
        // A newer edit could have arrived during PUT. Advance that edit only
        // when it was created by the same writer, never another browser tab.
        if(same && (link.writer===row.id || link.fresh)) {
          link.revision=version;
          link.fresh=false;
        }
        await outbox.change(row.id,latest=>{
          if(latest.change===row.change) return null;
          latest.data.revision=version+1;
          return latest;
        });
      } catch(error) {
        ok=false;
        if(error.status===409) {
          if(same) link.conflict=true;
          await outbox.change(row.id,latest=>({...latest,conflict:true}));
          notify("Конфликт версий. В «Моих пьесах» можно сохранить копию.",{type:"error"});
        } else {
          clearTimeout(retry);
          retry=window.setTimeout(flush,30000);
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
  window.addEventListener("online",flush);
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
  return {bind,restore,detach,linked,schedule,flush,disconnect,list,discard:id=>outbox.remove(id)};
}
