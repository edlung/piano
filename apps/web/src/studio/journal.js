import {dueSummary as assignmentSummary} from "./study-agenda.js";
import {phraseEnd} from "./daily-plan.js";
import {mergeSpeeds} from "./speed-record.js";
import {combineStage} from "./performance.js";
import {authFetchJson} from "../auth-client.js";
import {eventId,diaryEvents,diaryZone} from "./diary.js";
import {scope} from "./import-cache.js";
import {entryKey} from "../practice-history.js";
import {node} from "./elements.js";
import {recurringBoundary} from "./passages.js";

const day=86400000;
const cache=new Map();
function read(key,fallback) {
  if(cache.has(key)) return cache.get(key);
  try {return JSON.parse(localStorage.getItem(key)??"null")??fallback;}
  catch {return fallback;}
}
function write(key,value) {
  cache.set(key,value);
  try {localStorage.setItem(key,JSON.stringify(value));cache.delete(key);}
  catch { /* The committed document can still be read from the account. */ }
}
const key=(id,who=scope())=>"piano:journal:1:"+JSON.stringify([who,id]);
export function importGuest(id) {
  const guest=read(key(id,"local"),null);
  if(guest && scope()!=="local") keep(id,guest);
}
const overviewKey=()=>"piano:overview:1:"+scope();
export function previous(id) {
  return read(key(id),null);
}
export function zoneOf(rows) {
  for(const item of rows) {
    const zone=item.journal?.zone;
    if(typeof zone!=="string") continue;
    try {return new Intl.DateTimeFormat("en",{timeZone:zone}).resolvedOptions().timeZone;}
    catch { /* Ignore a malformed time zone from an older client. */ }
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// Compact event tuple: opaque attempt identity, UTC timestamp, played seconds, completed, optional accuracy.
// Keep a margin for the date boundary when changing time zones.
export function unionEvents(sources,now=Date.now()) {
  const unique=new Map();
  for(const source of sources) {
    if(!Array.isArray(source)) continue;
    for(const event of source) {
      if(!Array.isArray(event)) continue;
      const [id,at,seconds,complete]=event;
      if(typeof id!=="string" || !id || id.length>512 || !Number.isSafeInteger(at) ||
        at<now-32*day || at>now+day || !Number.isFinite(seconds) || seconds<0 || seconds>86400) continue;
      const k=JSON.stringify([eventId(id),at]);
      const row=[id,at,seconds,Number(complete===1)];
      const accuracy=event[4]??unique.get(k)?.[4];
      if(complete===1 && Number.isFinite(accuracy) && accuracy>=0 && accuracy<=100) row.push(accuracy);
      const goal=event[5]??unique.get(k)?.[5];
      if([5,10,15,20,30].includes(goal))row[5]=goal;
      unique.set(k,row);
    }
  }
  return [...unique.values()].sort((a,b)=>a[1]-b[1] || a[0].localeCompare(b[0]));
}
export function eventsFor(rows) {
  return rows.map(r=>[eventId(r.attemptId||entryKey(r)),Date.parse(r.at),Number(r.seconds)||0,Number(!r.partial),...(r.dayGoal?[!r.partial?r.accuracy:null,r.dayGoal]:Number.isFinite(r.accuracy)&&!r.partial?[r.accuracy]:[])]);
}
export function dayTotals(events,zone,now=Date.now()) {
  const fmt=new Intl.DateTimeFormat("sv-SE",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
  const today=Date.parse(fmt.format(now)+"T00:00:00Z");
  const days=Array.from({length:7},(_,i)=>{
    const date=new Date(today-(6-i)*day);
    return {date:date.toISOString().slice(0,10),day:date.toLocaleDateString("ru-RU",{weekday:"short",timeZone:"UTC"}),seconds:0,count:0};
  });
  const lookup=new Map(days.map(d=>[d.date,d]));
  for(const [,at,sec] of events) {
    const d=lookup.get(fmt.format(at));
    if(d){d.count++;d.seconds+=sec;}
  }
  return days;
}
export function combineJournal(local,remote) {
  if(!remote) return local;
  const same=remote.score===local?.score;
  const setting=same && (remote.goal?.changed||0)>(local.goal?.changed||0)?remote.goal:local?.goal;
  const recitals=new Map();
  for(const r of [same?remote.recitals:null,local?.recitals]) {
    if(Array.isArray(r)) for(const m of r) if(m?.id) recitals.set(m.id,m);
  }
  return {...local,goal:setting,speeds:mergeSpeeds(local?.speeds,same?remote.speeds:null),zone:remote.zone||local?.zone,stage:combineStage(local?.stage,same?remote.stage:null),
    incompleteUntil:Math.max(local?.incompleteUntil||0,remote.incompleteUntil||0),
    recitals:[...recitals.values()].sort((a,b)=>b.at-a.at).slice(0,12),
    events:unionEvents([local?.events,remote.events])};
}
export function keep(id,journal) {
  if(journal?.version!==1) return;
  write(key(id),combineJournal(journal,previous(id)));
}
export function overview() {
  const entries=read(overviewKey(),[]);
  return Array.isArray(entries)?entries:[];
}
export async function fetchOverview() {
  const who=scope();
  if(who==="local") return [];
  const rows=await authFetchJson("/api/practice/overview",{cache:"no-store"});
  if(who!==scope() || !Array.isArray(rows)) throw Error("Profile changed");
  write(overviewKey(),rows);
  return rows;
}
export function makeJournal(app,rows,study) {
  const {doc}=app;
  const old=previous(doc.documentId);
  const cells=app.checkpoints.reviews(rows);
  const mine=rows.filter(r=>r.documentId===doc.documentId);
  const {layout,sessions}=app.guide.current();
  const now=Date.now();
  const current={version:1,score:study.score,zone:zoneOf(overview()),events:eventsFor(mine),
    incompleteUntil:mine.some(r=>!r.attemptId)&&!old?now+7*day:0,
    assignment:assignmentSummary(doc.provenance?.piano17),
    bridge:recurringBoundary(sessions)??null,
    opening:{first:layout.first,last:phraseEnd(doc,layout.first)},
    seconds:Math.ceil(doc.timeMap.beatToSeconds(doc.endBeat())),bars:layout.playable.length,
    covered:new Set(cells.filter(r=>r.side==="both" && r.streak).map(r=>r.bar)).size,
    review:cells.filter(r=>Number.isInteger(r.bar)).map(r=>({bar:r.bar,hand:r.side,when:now+r.due*day,accuracy:r.accuracy})).slice(0,5),
  };
  const data=combineJournal({...current,events:unionEvents([current.events])},old);
  write(key(doc.documentId),data);
  return data;
}

export function weekView(parent,rows) {
  const who=scope();
  const box=node("div",parent,"","weeklyReport");
  function draw(items,confirmed) {
    if(scope()!==who) return;
    const zone=diaryZone()||zoneOf(items);
    const cloud=unionEvents([diaryEvents(true),...items.map(i=>i.journal?.events)]);
    const local=unionEvents([eventsFor(rows)]);
    const all=unionEvents([cloud,local,diaryEvents()]);
    const days=dayTotals(all,zone);
    const secs=days.reduce((a,b)=>a+b.seconds,0);
    const count=days.reduce((a,b)=>a+b.count,0);
    box.replaceChildren();
    node("p",box,Math.round(secs/60)+" мин · Попытки "+count+" · Дни за инструментом "+days.filter(d=>d.count).length+"/7");
    if(who!=="local"){
      const extra=count-dayTotals(cloud,zone).reduce((s,d)=>s+d.count,0);
      node("small",box,(confirmed?"Mac mini":"Последние доступные данные")+" · "+zone+
        (extra?" · Только здесь или в очереди "+extra:""));
      if(items.some(r=>!r.journal || r.journal.incompleteUntil>Date.now()))
        node("small",box,"Данные прежних версий за эту неделю могут быть неполными.");
    }
    const chart=node("div",box,"","weekChart");
    const peak=Math.max(1,...days.map(d=>d.seconds));
    for(const day of days) {
      const col=node("div",chart);
      col.title=day.day+" · "+day.seconds+" с";
      node("small",col,String(day.count));
      node("i",col).style.height=(4+40*day.seconds/peak)+"px";
      node("span",col,day.day);
    }
  }
  draw(overview(),false);
  if(who!=="local") void fetchOverview().then(items=>draw(items,true)).catch(()=>{});
}
