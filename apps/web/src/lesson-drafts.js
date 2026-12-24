import { buildProjectSnapshot } from "./project-store.js";

import {scope} from "./studio/import-cache.js";
const ownerPrefix = () => scope()==="local" ? "" : "profile:"+scope()+":";
const lastKey = () => ownerPrefix()+"piano-trainer:last-session:1";
const scopedId = id => ownerPrefix()+id;
const positionKey = (id) => "piano-trainer:position:1:" + id;

// Positions are tiny synchronous writes on pagehide. Notes and revisions
// live in IndexedDB. A transaction completing is the durability boundary.
function openDrafts() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("piano-lesson-drafts", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts");
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(request.error);
  });
}

export function createLessonDrafts({ doc, state, practice, controls, currentBeat, panel, notify, registerPreview, registerFork }) {
  let database;
  let dirty = false;
  let durable = true;
  let revision = 0;
  let switching = false;
  let writes = Promise.resolve(true);
  let opened = {};
  const writer = crypto.randomUUID();
  const heldElsewhere = (saved, expected) => saved && saved.writer!==writer &&
    (saved.dirty || saved.editToken) && (saved.editToken??"legacy")!==expected;
  // Reading and comparing the base must be in the same IndexedDB transaction
  // as writing the snapshot. A delayed clean save cannot erase another edit.
  async function commit(id, data, handle) {
    let target=handle.branch??id;
    let fork=false;
    await transact("readwrite",store=>{
      const req=store.get(target);
      req.onsuccess=()=>{
        const previous=req.result;
        if(heldElsewhere(previous,handle.base)) {
          target=id+"-tab-"+crypto.randomUUID();
          fork=true;
        }
        data.writer=writer;
        data.editToken=data.dirty?crypto.randomUUID():handle.base;
        store.put(data,target);
      };
      return req;
    });
    handle.base=data.editToken;
    if(fork) {
      handle.branch=target;
      if(opened===handle) {
        state.currentRecentId=target;
        bookmark();
      }
      await registerFork(target,data.project);
      notify("В другой вкладке изменены ноты. Обе версии доступны в недавних пьесах.");
    }
  }

  async function transact(mode, run) {
    const db = await (database ??= openDrafts());
    return new Promise((resolve, reject) => {
      const tx = db.transaction("drafts", mode);
      const req = run(tx.objectStore("drafts"));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  }
  function position() {
    return {
      beat: Math.max(0, currentBeat()), tempo: state.tempoPercent,
      hand: controls.handModeSelect.value, mode: controls.modeSelect.value,
      chunk: controls.chunkSelect.value, range: state.barSelection, dirty,
    };
  }
  // An explicit re-import of the same bytes must not overwrite a kept edit.
  // Reopening from the library keeps the existing id instead.
  function newId(base) {
    const id=scopedId(base);
    try {
      if (!JSON.parse(localStorage.getItem(positionKey(id)) ?? "null")?.dirty) return id;
    } catch { /* avoid replacing the stored entry if the index is inaccessible */ }
    return id + "-" + crypto.randomUUID();
  }
  // Adding the current guest piece to an account creates a new bookmark.
  // Never let later account edits land in the guest's draft or overwrite
  // a pre-existing profile copy.
  function adoptProfile(){
    const prefix=ownerPrefix(),id=state.currentRecentId;
    if(!prefix||!id||id.startsWith(prefix))return null;
    if(id.startsWith("profile:"))throw Error("Пьеса открыта в другом профиле.");
    opened={};
    state.currentRecentId=scopedId("shelf-"+crypto.randomUUID());
    return state.currentRecentId;
  }
  function bookmark() {
    const id = state.currentRecentId;
    if (!id || !doc.arrangement) return;
    try {
      const prev=quickPosition(id);
      if(prev?.dirty && prev?.writer!==writer && prev?.editToken!==opened.base)return;
      localStorage.setItem(positionKey(id), JSON.stringify({...position(),writer,editToken:opened.base}));
      if(ownerPrefix()?id.startsWith(ownerPrefix()):!id.startsWith("profile:"))localStorage.setItem(lastKey(), id);
    } catch { /* The snapshot includes its own last position. */ }
  }
  function snapshot() {
    const id = state.currentRecentId;
    if (!id || !doc.arrangement) return Promise.resolve(false);
    bookmark();
    const data = {
      project: { ...buildProjectSnapshot({ ...doc.snapshotFields(), progress: practice.progress }), revision: doc.revision },
      dirty, position: position(),
    };
    const current = ++revision;
    const handle = opened;
    if (dirty) durable = false;
    writes = writes.then(async () => {
      try {
        await commit(id, data, handle);
        if (current === revision) durable = true;
        return true;
      } catch {
        if (current === revision) {
          durable = false;
          notify("Черновик не записан. Сохраните проект в файл.", { type: "error" });
        }
        return false;
      }
    });
    return writes;
  }
  function edited() {
    dirty = true;
    if (!state.currentRecentId) registerPreview();
    else snapshot();
  }
  function start() {
    state.currentRecentId = null;
    opened = {};
    dirty = false;
    durable = true;
    revision++;
    document.body.classList.remove("hasEdits");
  }
  function saved() {
    dirty = false;
    document.body.classList.remove("hasEdits");
    snapshot();
  }
  function last() {
    try { return localStorage.getItem(lastKey()); } catch { return null; }
  }
  /** @returns {Promise<object|null>} what was removed, for `putBack` */
  async function forget(id) {
    await writes;
    let blocked=false,removed=null;
    await transact("readwrite", store => {
      const req=store.get(id);
      req.onsuccess=()=>{
        if(heldElsewhere(req.result,state.currentRecentId===id?opened.base:null))blocked=true;
        else {removed=req.result??null;store.delete(id);}
      };
      return req;
    });
    if(blocked)throw Error("Черновик изменён в другой вкладке");
    const place=quickPosition(id);
    try {
      localStorage.removeItem(positionKey(id));
      if (last() === id) localStorage.removeItem(lastKey());
    } catch { /* optional */ }
    return removed && {data:removed,place};
  }
  /** Undo `forget`, unless the piece has been opened again since. */
  async function putBack(id,{data,place}) {
    await writes;
    await transact("readwrite", store => {
      const req=store.get(id);
      req.onsuccess=()=>{ if(!req.result)store.put(data,id); };
      return req;
    });
    try { if(place && !quickPosition(id))localStorage.setItem(positionKey(id),JSON.stringify(place)); } catch { /* optional */ }
  }
  async function allowChange() {
    if (!dirty) return true;
    if (switching) return false;
    switching = true;
    try {
      const dlg = /** @type {HTMLDialogElement} */ (document.getElementById("unsavedDialog"));
      const action = await new Promise(resolve => {
        dlg.returnValue = "";
        dlg.addEventListener("close", () => resolve(dlg.returnValue), {once:true});
        dlg.showModal();
      });
      if (action === "discard") {
        await forget(state.currentRecentId);
        dirty = false;
        return true;
      }
      if (action === "download") return Boolean(panel.save());
      if (action !== "keep") return false;
      if (!await snapshot()) return false;
      return true;
    } catch {
      notify("Не удалось сменить пьесу. Сохраните проект в файл.", {type:"error"});
      return false;
    } finally { switching = false; }
  }
  async function read(id) {
    await writes;
    let draft;
    try { draft = await transact("readonly", store => store.get(id)); } catch { return null; }
    if (!draft?.project) return null;
    const pos=quickPosition(id);
    if(pos && (!draft.dirty || pos.writer===draft.writer || !draft.writer))draft.position=pos;
    return draft;
  }
  function quickPosition(id) {
    try { return JSON.parse(localStorage.getItem(positionKey(id)) ?? "null"); }
    catch { return null; }
  }
  async function restore(id, draft, seek, bars) {
    const pos = draft.position;
    if (["left","right","both"].includes(pos.hand)) controls.handModeSelect.value = pos.hand;
    if (["wait","demo","practice"].includes(pos.mode)) controls.modeSelect.value = pos.mode;
    const identity = draft.project.progress?.identity;
    const differentMode = identity && (identity.handMode !== pos.hand || identity.evaluationMode !== pos.mode);
    await panel.loadObject(draft.project, { reloadProgress: !!differentMode });
    opened={base:draft.editToken??(draft.dirty?"legacy":null)};
    restorePosition(id,pos,seek,bars,!!draft.dirty);
  }
  function restorePosition(id,pos,seek,bars,edited=false) {
    state.currentRecentId = id;
    dirty = edited;
    document.body.classList.toggle("hasEdits", dirty);
    controls.tempoSlider.value = String(pos.tempo);
    controls.tempoSlider.dispatchEvent(new Event("input"));
    if (pos.chunk === "__bars__" && pos.range) bars(pos.range.startBar, pos.range.endBar);
    else if ([...controls.chunkSelect.options].some(o => o.value === pos.chunk)) controls.chunkSelect.value = pos.chunk;
    controls.chunkSelect.dispatchEvent(new Event("change"));
    seek(pos.beat);
    bookmark();
  }
  window.addEventListener("pagehide", bookmark);
  window.addEventListener("beforeunload", e => {
    if (dirty && !durable) { e.preventDefault(); e.returnValue = true; }
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) bookmark(); });
  return { position, start, saved, adoptProfile, bookmark, snapshot, allowChange, last, read, restore, forget, putBack, newId,
    quickPosition, restorePosition, scopedId,
    started() { if (!state.currentRecentId) registerPreview(); },
    edited() { document.body.classList.add("hasEdits"); edited(); },
  };
}
