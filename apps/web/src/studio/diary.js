import {authFetchJson,onAuthChange,getToken} from "../auth-client.js";
import {loadHistory,entryKey} from "../practice-history.js";
import {scope} from "./import-cache.js";
import {durations} from "./learner.js";

const ttl=32*86400000;
const key=who=>"piano:diary:1:"+who;
const current=new Map();
const listeners=new Set();
const loggedIn=who=>who!=="local" && who!=="unknown";
const identity=/^(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|legacy-[0-9a-f]{16})$/;
const scoreVersion=/^[0-9]{1,9}-[0-9a-z]{1,9}$/;
const kinds=["course","week","warm","phrase","control","review","free","repair","recital","ear"];
const eventKey=e=>e.id+"@"+e.at;
let flight,timer,failures=0;
const changed=()=>{for(const listener of listeners)listener();};

function read(who=scope()) {
  const empty={events:[],queue:[],cursor:null,dirty:false,ack:0,zone:null};
  if(current.has(who))return current.get(who);
  try {
    const data=JSON.parse(localStorage.getItem(key(who))||"null");
    if(Array.isArray(data?.queue)&&Array.isArray(data?.events))return data;
  } catch { /* A private tab can keep working in memory. */ }
  return empty;
}
function write(who,state) {
  try {localStorage.setItem(key(who),JSON.stringify(state));current.delete(who);}
  catch {current.set(who,state);}
  changed();
}

// Old journals sometimes used a serialized key containing a local song title.
// Keep it on this device. Only the stable numeric digest crosses the network.
export function eventId(raw) {
  if(identity.test(raw))return raw;
  let a=2166136261,b=5381;
  for(const c of String(raw)) {
    a=Math.imul(a^c.charCodeAt(0),16777619);
    b=Math.imul(b,33)^c.charCodeAt(0);
  }
  return "legacy-"+[a,b].map(n=>(n>>>0).toString(16).padStart(8,"0")).join("");
}
const mark=n=>Number.isInteger(n)&&n>=0&&n<=100?n:null;
export function eventFor(row) {
  const info=row.insight;
  const score=info?.score??row.scoreVersion;
  const at=Date.parse(row.at);
  if(!Number.isSafeInteger(at)||at<=0||at>Date.now()+300000)return null;
  return {
    id:eventId(row.attemptId||entryKey(row)),at,
    seconds:Math.round(Math.max(0,Math.min(86400,Number(row.seconds)||0))),
    complete:!row.partial,accuracy:row.partial?null:mark(row.accuracy),
    rhythm:!row.partial && info?.mode==="practice"?mark(info.rhythm):null,
    goal:durations.includes(row.dayGoal)?row.dayGoal:null,
    score:scoreVersion.test(score)?score:null,
    session:identity.test(row.session)?row.session:null,
    block:kinds.includes(row.block)?row.block:"free",
  };
}
function collect(state,rows) {
  const known=new Set(state.events.map(eventKey));
  const cutoff=Date.now()-ttl;
  const pending=new Map(state.queue.filter(e=>e.at>=cutoff).map(e=>[eventKey(e),e]));
  for(const row of rows) {
    const item=eventFor(row);
    if(item && item.at>=cutoff && !known.has(eventKey(item)))pending.set(eventKey(item),item);
  }
  return [...pending.values()];
}
export function diaryEvents(confirmedOnly=false) {
  const data=read();
  return (confirmedOnly?data.events:[...data.events,...data.queue]).map(e=>[e.id,e.at,e.seconds,Number(e.complete),e.accuracy,e.goal]);
}
export const diaryZone=()=>read().zone;
// The 1.2 client must be able to send its original cursor after a rollback.
export const sessionCursor=()=>{
  const data=read();
  if(!data.cursor)return null;
  const row=data.cursor;
  const route=data.metaAt===row.changed?data.route:null;
  // A 1.2 manual finish left the pending block on the deferred cursor.
  if(!route && row.closed && row.deferred && row.score && row.block!=="course")
    return {...row,route:{promise:{...row,closed:false,deferred:false},cause:"manual"}};
  return {...row,route};
};
export const alternatives=()=>read().alternatives??[];
export const plainTask=({route,...task})=>task;
export function routeFor(cursor,patch={}) {
  return {...cursor,route:{...cursor.route,...patch}};
}
export function saveCursor(cursor) {
  const who=scope(),data=read(who);
  const changed=Math.max(Date.now(),(data.cursor?.changed??0)+1);
  const previous=sessionCursor();
  const same=previous?.id===cursor.id;
  const intent=cursor.route?.intent;
  if(same && (previous.closed || previous.steps>cursor.steps || previous.changed>cursor.changed))return previous;
  const next={...plainTask(cursor),changed,started:Math.min(changed,cursor.started),
    elapsed:same?Math.max(previous.elapsed,cursor.elapsed):cursor.elapsed};
  const route={...cursor.route,version:(previous?.route?.version??0)+1,
    intent:cursor.closed?"finish":intent??(same?"progress":"start"),parent:same?previous.route?.parent:previous?.id};
  write(who,{...data,cursor:next,route,metaAt:changed,dirty:loggedIn(who),
    alternatives:intent==="select"?[]:data.alternatives});
  schedule();
  return {...next,route};
}
export function enqueueAttempt(row) {
  const who=scope();
  if(!loggedIn(who))return;
  const data=read(who);
  write(who,{...data,queue:collect(data,[row])});
  schedule();
}
function schedule(delay=190) {
  if(!loggedIn(scope()))return;
  clearTimeout(timer);
  timer=setTimeout(()=>void syncDiary(),delay);
}
async function deliver(who,signal) {
  const initial=read(who);
  // Backfill only the signed-in profile, never another user's or guest rows.
  const queue=collect(initial,loadHistory(localStorage));
  if(queue.length!==initial.queue.length)write(who,{...initial,queue});
  const zone=initial.zone||Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
  let more=false;
  do {
    if(signal.aborted || scope()!==who)return false;
    const before=read(who);
    const result=await authFetchJson("/api/practice/diary",{
      method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",signal,
      body:JSON.stringify({events:before.queue.slice(0,200),cursor:before.dirty?before.cursor:null,zone,
        route:before.dirty && before.metaAt===before.cursor?.changed?before.route:undefined}),
    });
    if(signal.aborted || scope()!==who || !Array.isArray(result?.events))return false;
    const live=read(who);
    // The server merged this submission under lock. Keep edits made in flight
    // and replay them exactly once against the confirmed position.
    const moved=live.cursor?.id!==before.cursor?.id || live.cursor?.changed!==before.cursor?.changed ||
      live.route?.version!==before.route?.version;
    // A different tab may already have acknowledged a newer cursor.
    if(moved && !live.dirty) {more=true;continue;}
    const dirty=live.dirty && moved;
    const cursor=dirty?live.cursor:result.cursor;
    const route=dirty?live.route:result.route;
    const queue=[];
    const seen=new Set(result.events.map(eventKey));
    for(const e of live.queue)if(e.at>=Date.now()-ttl && !seen.has(eventKey(e)))queue.push(e);
    write(who,{...live,cursor,route,metaAt:cursor?.changed,alternatives:result.alternatives??[],dirty,queue,
      events:result.events,zone:result.zone,ack:Date.now()});
    more=queue.length>0 || dirty;
    if(more && queue.length>=before.queue.length && before.queue.length>0 && !seen.has(eventKey(before.queue[0])))throw Error("No acknowledgement");
  }while(more);
  return true;
}
export function syncDiary() {
  const who=scope();
  if(!loggedIn(who)||!getToken())return Promise.resolve(false);
  if(flight?.who===who)return flight.job;
  const controller=new AbortController();
  const deadline=setTimeout(()=>controller.abort(),12000);
  const job=deliver(who,controller.signal).then(ok=>{if(ok)failures=0;return ok;})
    .catch(()=>{if(scope()===who)schedule(Math.min(120000,3000*2**Math.min(6,failures++)));return false;})
    .finally(()=>{
      clearTimeout(deadline);
      if(flight?.controller===controller)flight=null;
      changed();
    });
  flight={controller,job,who,token:getToken()};
  return job;
}
export function connectDiary() {
  function reset() {
    clearTimeout(timer);
    flight?.controller.abort();flight=null;failures=0;
    changed();schedule(0);
  }
  onAuthChange(reset);
  window.addEventListener("storage",event=>{
    if(event.key==="piano_auth_token" || event.key==="piano_auth_user" ||
       (flight && (scope()!==flight.who || flight.token!==getToken()))) reset();
    if(event.key===key(scope()))changed();
  });
  // The pauses grew while there was no network: do not wait the last one out.
  window.addEventListener("online",()=>{failures=0;schedule(0);});
  window.addEventListener("pageshow",()=>schedule());
  window.addEventListener("visibilitychange",()=>{if(!document.hidden)schedule();});
  schedule();
}
export function diaryStatus() {
  const who=scope();
  const {queue,dirty,ack}=read(who);
  const local=current.has(who)?" · Только в памяти вкладки":"";
  if(!loggedIn(who))return "Гостевое занятие · на этом устройстве"+local;
  if(!getToken())return "Войдите снова. Занятие сохранено на устройстве"+local;
  const pending=queue.length+Number(dirty);
  const stamp=ack?new Date(ack).toLocaleString("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"пока нет";
  return (navigator.onLine?"Дневник":"Без сети")+" · В очереди "+pending+" · Подтверждение "+stamp+local;
}
export function onDiaryChange(fn) {
  listeners.add(fn);
  return ()=>listeners.delete(fn);
}
export function watchDiary(app,fn) {
  app.disposeWithPanel(onDiaryChange(fn));
  fn();
}
