import {authFetchJson,getToken,onAuthChange} from "../auth-client.js";
import {scope} from "./import-cache.js";
import {durations} from "./learner.js";

const key=who=>"piano:queue:1:"+who;
const memory=new Map(),listeners=new Set(),flights=new Map();
const empty={revision:0,draft:null,dirty:false,conflict:null};
const remote=who=>who!=="local" && who!=="unknown" && !!getToken();
function read(who=scope()) {
  if(memory.has(who))return memory.get(who);
  try {
    const data=JSON.parse(localStorage.getItem(key(who))||"null");
    if(data && Number.isSafeInteger(data.revision) && (!data.draft ||
      (durations.includes(data.draft.minutes) && Array.isArray(data.draft.line) &&
       data.draft.line.length>=1 && data.draft.line.length<=3)))return data;
  } catch { /* In-memory fallback for private tabs. */ }
  return empty;
}
function notify(){for(const listener of listeners)listener();}
function write(who,value) {
  try {localStorage.setItem(key(who),JSON.stringify(value));memory.delete(who);}
  catch {memory.set(who,value);}
  notify();
}
export const queueState=()=>read();
export const preparedQueue=()=>read().conflict?null:read().draft;
export function watchQueue(fn) {
  listeners.add(fn);
  return ()=>listeners.delete(fn);
}
export function saveDraft(draft) {
  const who=scope();
  const current=read(who);
  write(who,{...current,draft,dirty:who!=="local",edit:crypto.randomUUID()});
  if(!current.conflict)void syncQueue();
}
export function chooseDraft(useLocal) {
  const who=scope(),value=read(who);
  if(!value.conflict)return;
  const {revision,draft}=value.conflict;
  write(who,{revision,draft:useLocal?value.draft:draft,dirty:useLocal,conflict:null,edit:crypto.randomUUID()});
  if(useLocal)void syncQueue();
}
async function send(who,token) {
  do {
    const before=read(who);
    if(before.conflict)return;
    const result=await authFetchJson("/api/practice/queue",{method:"POST",cache:"no-store",
      headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(10000),
      body:JSON.stringify({revision:before.revision,write:!!before.dirty,draft:before.dirty?before.draft:null})});
    if(who!==scope() || getToken()!==token || !Number.isSafeInteger(result?.revision))return;
    const live=read(who);
    if(live.revision>result.revision || live.conflict)return;
    const {revision,draft}=result;
    if(result.conflict || (live.edit!==before.edit && !before.dirty && revision!==live.revision)) {
      write(who,{...live,conflict:{revision,draft}});
      return;
    }
    // A second edit while a write is in flight inherits its acknowledgement.
    if(live.edit!==before.edit) {
      if(!live.dirty)return;
      write(who,{...live,revision});
      continue;
    }
    if(live.dirty || revision!==live.revision)write(who,{revision,draft,dirty:false,conflict:null});
    return;
  } while(scope()===who && token===getToken());
}
export function syncQueue() {
  const who=scope();
  if(!remote(who))return Promise.resolve();
  if(flights.has(who))return flights.get(who);
  const job=send(who,getToken()).catch(()=>{}).finally(()=>flights.delete(who));
  flights.set(who,job);
  return job;
}
export function connectQueue() {
  onAuthChange(()=>{notify();void syncQueue();});
  window.addEventListener("storage",event=>{if(event.key===key(scope()))notify();});
  window.addEventListener("online",()=>void syncQueue());
  window.addEventListener("pageshow",()=>void syncQueue());
  window.addEventListener("visibilitychange",()=>{if(!document.hidden)void syncQueue();});
  void syncQueue();
}
