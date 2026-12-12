// Pinned projects have their own store. Pruning the recent list never evicts them.
import {scope} from "./import-cache.js";

export const pinKey=(documentId,owner=scope())=>owner==="local"?documentId:JSON.stringify([owner,documentId]);

// Read and update in the same transaction. Never re-create a removed pin.
export async function updatePin(row,project) {
  return transaction("readwrite",store=>{
    const request=store.get(pinKey(row.source,row.owner));
    request.onsuccess=()=>{
      const pin=request.result;
      if(!pin || pin.owner!==row.owner || pin.project.documentId!==project.documentId ||
        pin.remote!==row.project || pin.project.revision>project.revision || (pin.dirty && pin.local!==row.local)) return;
      store.put({...pin,project:{...project,id:row.project},dirty:false});
    };
    return request;
  });
}
function transaction(mode, run) {
  return new Promise((resolve,reject)=>{
    const open = indexedDB.open("piano-pinned",1);
    open.onupgradeneeded = ()=>open.result.createObjectStore("scores",{keyPath:"id"});
    open.onerror = open.onblocked = ()=>reject(new Error("Нет доступа к хранилищу"));
    open.onsuccess = ()=>{
      const db = open.result;
      const tx = db.transaction("scores",mode);
      const req = run(tx.objectStore("scores"));
      tx.oncomplete = ()=>{ db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = ()=>{ db.close(); reject(tx.error); };
    };
  });
}

export const pins = {
  list: () => transaction("readonly",store=>store.getAll()),
  keep: row => transaction("readwrite",store=>store.put(row)),
  forget: id => transaction("readwrite",store=>store.delete(id)),
};
