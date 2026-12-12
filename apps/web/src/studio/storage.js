// Separate, origin-scoped databases for the outbox, takes and local import cache.
// Resolve writes only after IndexedDB commits, including quota errors.
export function table(name) {
  let handle;
  function open() {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open("piano-"+name,1);
      req.onupgradeneeded=()=>req.result.createObjectStore("rows",{keyPath:"id"});
      req.onsuccess=()=>resolve(req.result);
      req.onblocked=req.onerror=()=>reject(Error("IndexedDB unavailable"));
    });
  }
  async function tx(mode,run) {
    const db=await (handle??=open());
    return new Promise((resolve,reject)=>{
      const transaction=db.transaction("rows",mode);
      const store=transaction.objectStore("rows");
      const req=run(store);
      transaction.oncomplete=()=>resolve(req.result);
      transaction.onabort=transaction.onerror=()=>reject(transaction.error);
    });
  }
  return {
    all:()=>tx("readonly",s=>s.getAll()),
    get:id=>tx("readonly",s=>s.get(id)),
    put:row=>tx("readwrite",s=>s.put(row)),
    remove:id=>tx("readwrite",s=>s.delete(id)),
    change:(id,fn)=>tx("readwrite",s=>{
      const read=s.get(id);
      read.onsuccess=()=>{
        if(!read.result) return;
        const next=fn(read.result);
        if(next) s.put(next); else s.delete(id);
      };
      return read;
    }),
  };
}
