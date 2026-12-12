// Pinned projects have their own store. Pruning the recent list never evicts them.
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
