// A navigation and all its static assets always come from one complete release.
// The build embeds its content hash here. A failed install leaves the active
// worker and its shell untouched. There is no automatic mid-song takeover.
const BUILD = "e5f3aaaa913cbf0da9d58649";
const PREFIX = "piano-trainer-shell-";
const CACHE = PREFIX + BUILD;
const ALLOWED = /^\/(?:index\.html|assets\/[^/?#]+)?$/;

async function install() {
  const response = await fetch("/precache-manifest.json", { cache: "no-store" });
  if (!response.ok) throw Error("Missing release manifest");
  const manifest = await response.json();
  if (manifest.version !== BUILD || !Array.isArray(manifest.files) ||
      !manifest.files.includes("/index.html") || !manifest.files.includes("/") ||
      !manifest.files.every(path => ALLOWED.test(path))) throw Error("Mixed release");
  const cache = await caches.open(CACHE);
  // addAll commits the batch atomically and rejects the entire install on a 404.
  await cache.addAll(manifest.files.map(path => new Request(path, { cache: "reload" })));
  const check = await fetch("/precache-manifest.json", { cache: "no-store" });
  if (!check.ok || (await check.json()).version !== BUILD) throw Error("Release changed");
}

self.addEventListener("install", event => event.waitUntil(install()));
self.addEventListener("message", event => {
  if (event.data?.type === "SKIP_WAITING") event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || !ALLOWED.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const path = req.mode === "navigate" && (url.pathname === "/" || url.pathname === "/index.html")
      ? "/index.html" : url.pathname;
    return (await cache.match(path)) || fetch(req);
  })());
});

// A hidden/closing page may hand over outstanding writes. The worker never
// persists a credential. After browser eviction, the next signed-in page
// resumes delivery from the outbox. Writes share a lock with every open tab.
const SYNC_TAG="piano-project-updates";
let session=null;

function transact(db,mode,operation) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("rows",mode);
    const request=operation(tx.objectStore("rows"));
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=tx.onerror=()=>reject(tx.error);
  });
}

async function deliver(auth) {
  if(!auth || !self.navigator.locks || auth!==session || Date.now()>auth.until) return;
  return self.navigator.locks.request("piano-sync-outbox",async()=>{
    const db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open("piano-sync-outbox-v1",1);
      request.onupgradeneeded=()=>request.result.createObjectStore("rows",{keyPath:"id"});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    try {
      const rows=await transact(db,"readonly",store=>store.getAll());
      for(const row of rows) {
        if(row.owner!==auth.owner || row.delivered || row.conflict || row.paused) continue;
        if(auth!==session || Date.now()>auth.until) return;
        const response=await fetch("/api/projects/"+encodeURIComponent(row.project),{
          method:"PUT",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000),
          headers:{"Content-Type":"application/json",Authorization:"Bearer "+auth.token},
          body:JSON.stringify(row.data),
        });
        if(response.status===401) {session=null;return;}
        const rejected=response.status>=400 && response.status<500 && ![408,409,425,429].includes(response.status);
        if(!rejected && response.status!==409 && (!response.ok || !(await response.json()).ok)) throw Error("Deferred write");
        await transact(db,"readwrite",store=>{
          const request=store.get(row.id);
          request.onsuccess=()=>{
            const latest=request.result;
            if(!latest) return;
            if(rejected) {
              if(latest.change!==row.change) return;
              latest.paused=true;latest.rejected=response.status;
            } else if(response.status===409) latest.conflict=true;
            else if(latest.change===row.change) latest.delivered=true;
            else latest.data.revision=row.data.revision+1;
            store.put(latest);
          };
          return request;
        });
      }
      for(const client of await self.clients.matchAll({type:"window"}))
        client.postMessage({type:"PIANO_SYNC_RESULT"});
      if(session===auth) session=null;
    } finally {db.close();}
  });
}

self.addEventListener("message",event=>{
  if(event.data?.type==="PIANO_SYNC_END") {session=null;return;}
  if(event.data?.type!=="PIANO_SYNC" || !event.data.owner || !event.data.token) return;
  const auth=session={owner:event.data.owner,token:event.data.token,until:Date.now()+300000};
  event.waitUntil(deliver(auth).catch(async()=>{
    if(auth===session && self.registration.sync) await self.registration.sync.register(SYNC_TAG);
  }));
});
self.addEventListener("sync",event=>{
  if(event.tag===SYNC_TAG) event.waitUntil(deliver(session));
});
