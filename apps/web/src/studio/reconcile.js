import {withPlan,restoredBook} from "../piano-migration.js";
import {projectDocument} from "./edition-merge.js";
import {dueSummary} from "./study-agenda.js";
import {mergeBooks} from "./book-merge.js";
import {mergeWeeks,restoreWeek,follows} from "./week-record.js";
import {entryKey} from "../practice-history.js";
import {combineJournal} from "./journal.js";
import {loadProject,updateProject} from "../project-store.js";

// Compare actual notes as well as the layout tag, which ignores velocity.
function musicalData(project) {
  const {song,arrangement,harmony,baseHarmony}=project;
  return JSON.stringify([song?.title,song?.tempo,song?.tempoEvents,song?.meterEvents,song?.pedalEvents,
    arrangement?.leftHand,arrangement?.rightHand,project.baseArrangement?.reviewedAttacks,harmony,baseHarmony],(_,v)=>{
    if(v && typeof v==="object" && !Array.isArray(v))
      return Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]]));
    return v;
  });
}
function mergeProgress(local,cloud) {
  const chunks={...cloud?.chunks,...local?.chunks};
  for(const [key,a] of Object.entries(local?.chunks??{})) {
    const b=cloud?.chunks?.[key];
    if(!b) continue;
    const seen=new Map();
    for(const row of [...(a.history??[]),...(b.history??[])]) seen.set(JSON.stringify([row.at,row.accuracy,row.tempoPercent]),row);
    const history=[...seen.values()].sort((x,y)=>x.at.localeCompare(y.at));
    chunks[key]={...a,bestAccuracy:Math.max(a.bestAccuracy,b.bestAccuracy),
      mastered:a.mastered||b.mastered,bestTempoPercent:Math.max(a.bestTempoPercent,b.bestTempoPercent),
      ...((b.attempts>a.attempts?b:a).passing?{passing:(b.attempts>a.attempts?b:a).passing}:{}),
      attempts:Math.max(a.attempts,b.attempts,history.length),lastAttempt:history.at(-1),history:history.slice(-10)};
  }
  return {...local,chunks};
}
export function reconcile(local,remote,advance=false,base=undefined) {
  const a=local.provenance?.lesson,b=remote.provenance?.lesson;
  if(local.documentId!==remote.documentId || !a?.study?.score || !b?.study?.score ||
    !a.journal || !b.journal || !Number.isSafeInteger(remote.revision) || musicalData(local)!==musicalData(remote)) return null;
  const piano=mergeBooks(base,restoredBook(local.provenance),restoredBook(remote.provenance),()=>projectDocument(local));
  if(piano===false)return null;
  // Practising a generated edition can temporarily use a different layout.
  // Keep its events and course, never mark cells from it on the source score.
  const split=a.study.score!==b.study.score;
  if(split&&(!base?.source||!piano||piano.source!==base.source||
      ![a.study.score,b.study.score].includes(base.source)))return null;
  const root=split&&b.study.score===base.source?b:a;
  const other=root===a?b:a;
  if(split&&other.study.week)return null;
  const journal=combineJournal(root.journal,other.journal);
  if(piano)journal.assignment=dueSummary(piano);
  const localWeek=restoreWeek(a.study.week),remoteWeek=restoreWeek(b.study.week);
  // Unrelated programmes represent different choices. Neither can silently
  // replace the other in a concurrent write.
  if(!advance && localWeek && remoteWeek && localWeek.id!==remoteWeek.id &&
    !follows(localWeek,remoteWeek) && !follows(remoteWeek,localWeek)) return null;
  const week=mergeWeeks(localWeek,remoteWeek);
  const gained=week && (JSON.stringify(week.marks)!==JSON.stringify(remoteWeek?.marks) ||
    JSON.stringify(week.history)!==JSON.stringify(remoteWeek?.history));
  // Older non-studio documents retain the explicit choice of position.
  if(!advance && !piano && !gained && journal.events.length===b.journal.events?.length && journal.events.length===a.journal.events?.length &&
    !journal.recitals.some(r=>!b.journal.recitals?.some(old=>old.id===r.id))) return null;
  const cells=new Map(),routes={};
  for(const study of split?[root.study]:[b.study,a.study]) {
    for(const cell of study.cells??[]) {
      if(!Array.isArray(cell)) continue;
      const key=cell[0]+":"+cell[1];
      if((cells.get(key)?.[2]??0)<cell[2]) cells.set(key,cell);
    }
    for(const k of ["duet","memory"]) {
      const route=study.routes?.[k];
      if((route?.at??0)>(routes[k]?.at??0)) routes[k]=route;
    }
  }
  const rows=new Map();
  for(const row of [...b.sessions,...a.sessions]) rows.set(entryKey(row),row);
  const sessions=[...rows.values()].sort((x,y)=>Date.parse(x.at)-Date.parse(y.at));
  const summary={...root.study,cells:[...cells.values()],routes,week:week??undefined};
  const lesson={...a,study:summary,journal,sessions:sessions.slice(-24)};
  return {...local,progress:split?(root===a?local:remote).progress:mergeProgress(local.progress,remote.progress),revision:remote.revision+1,
    provenance:{...(piano?withPlan(local.provenance,piano):local.provenance),lesson}};
}
export async function deliver(row,owner) {
  if(row.delivered) return row.data;
  const put=async data=>{
    if(owner()!==row.owner) throw Error("Account changed");
    if(!(await updateProject(row.project,data)).ok) throw Error("Cannot confirm delivery");
    return data;
  };
  if(!row.conflict) {
    try {return await put(row.data);}
    catch(error) {if(error.status!==409) throw error;}
  }
  if(owner()!==row.owner) throw Error("Account changed");
  const remote=await loadProject(row.project);
  // The server may have committed the PUT before a disconnect. A unique
  // per-snapshot receipt lets us acknowledge that exact change after a retry.
  if(row.change && remote.documentId===row.data.documentId &&
      remote.provenance?.lesson?.delivery===row.change && remote.revision>=row.data.revision)return remote;
  const next=reconcile(row.data,remote,false,row.pianoBase);
  if(next) return await put(next);
  const describe=p=>{
    const a=p.arrangement;
    const n=(a?.leftHand?.length??0)+(a?.rightHand?.length??0);
    return n+" нот · "+(p.provenance?.lesson?.position?.tempo??100)+" % · "+new Date(p.savedAt).toLocaleString("ru-RU");
  };
  throw Object.assign(Error("Version conflict"),{status:409,detail:
    (musicalData(row.data)===musicalData(remote)&&!row.data.provenance?.piano17?"Разные сохранения.":"Изменены ноты, разметка или решения по записи.")+
    " Здесь "+describe(row.data)+". На Mac mini "+describe(remote)+". Сохраните отдельную копию, чтобы оставить обе версии."});
}
