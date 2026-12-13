import {loadHistory} from "../practice-history.js";
import {layoutFor} from "./lesson-path.js";
import {reviewDates} from "./mastery.js";
import {newestRoute,progressCells,restoreCells} from "./study-record.js";
import {mergeWeeks,restoreWeek,recordWeek,continueWeek} from "./week-record.js";
import {scope} from "./import-cache.js";

const storageKey=(owner,id)=>"piano-trainer:study:v1:"+JSON.stringify([owner,id]);
const kinds=["memory","duet"];

export function studyProgress(app) {
  const {doc,state}=app;
  const unsaved=new Map();
  let warned=false;
  function current() {
    const layout=layoutFor(doc);
    const context={documentId:doc.documentId,localRecent:state.currentRecentId,title:doc.song.title};
    return {layout,context,key:storageKey(scope(),doc.documentId)};
  }
  function read(key) {
    if(unsaved.has(key)) return unsaved.get(key);
    try {return JSON.parse(localStorage.getItem(key)??"null");}
    catch {return null;}
  }
  function save(key,data) {
    try {
      localStorage.setItem(key,JSON.stringify(data));
      unsaved.delete(key);
      warned=false;
    } catch {
      unsaved.set(key,data);
      if(!warned) app.notify("Карта занятия осталась в памяти вкладки. Проверьте свободное место.",{type:"error"});
      warned=true;
    }
  }
  function collect({layout,context,key},remote=null) {
    const valid=value=>value?.version===1 && value.score===layout.score;
    const kept=[read(key),remote].filter(valid);
    const routes={};
    for(const kind of kinds) {
      routes[kind]=newestRoute(kind,layout,...kept.map(value=>value.routes?.[kind]));
    }
    const seed=kept.flatMap(value=>restoreCells(value.cells,layout,context));
    const week=mergeWeeks(kept[0]?.week,kept[1]?.week,layout);
    return {routes,seed,week};
  }
  function records({layout,context},seed,rows) {
    const matching=rows.filter(r=>r?.documentId===context.documentId &&
      r.title===context.title && (!r.insight?.score || r.insight.score===layout.score));
    // A pre-signature session attached to this document has the same cell
    // identity as its restored summary. Otherwise it could count twice.
    const sessions=matching.map(r=>r.insight?.score || !Array.isArray(r.insight?.bars)?r:
      {...r,insight:{...r.insight,score:layout.score}});
    return reviewDates(sessions,Date.now(),seed);
  }
  function build(ctx,remote,rows,changes={}) {
    const {routes,seed,week}=collect(ctx,remote);
    for(const kind of kinds) {
      if(!Object.hasOwn(changes,kind)) continue;
      const at=Math.max(Date.now(),(routes[kind]?.at??0)+1);
      routes[kind]=newestRoute(kind,ctx.layout,{at,options:changes[kind]},routes[kind]);
    }
    const data=records(ctx,seed,rows);
    const cells=progressCells(data);
    return {version:1,score:ctx.layout.score,cells,routes,...(week?{week}:{})};
  }
  function reviews(rows) {
    const ctx=current();
    return records(ctx,collect(ctx).seed,rows);
  }
  function entry(kind) {
    if(!doc.song || !doc.arrangement) return null;
    const ctx=current(),saved=read(ctx.key);
    if(saved?.version!==1 || saved.score!==ctx.layout.score) return null;
    return newestRoute(kind,ctx.layout,saved.routes?.[kind]);
  }
  const route=kind=>entry(kind)?.options??null;
  function order() {
    return kinds.map(kind=>({kind,item:entry(kind)})).filter(r=>r.item?.options)
      .sort((a,b)=>b.item.at-a.item.at).map(r=>r.kind);
  }
  function remember(kind,options) {
    if(!doc.documentId || !doc.song) return;
    const ctx=current();
    const prior=read(ctx.key);
    const valid=prior?.version===1 && prior.score===ctx.layout.score;
    const last=valid?prior.routes?.[kind]:null;
    const at=Math.max(Date.now(),(newestRoute(kind,ctx.layout,last)?.at??0)+1);
    const record=newestRoute(kind,ctx.layout,{at,options});
    if(!record) return;
    const routes={...(valid?prior.routes:{}),[kind]:record};
    save(ctx.key,{version:1,score:ctx.layout.score,cells:valid?prior.cells:[],routes,...(valid && prior.week?{week:prior.week}:{})});
  }
  function finish(changes) {
    if(!doc.documentId || !doc.song) return;
    const ctx=current();
    const rows=loadHistory(localStorage);
    const existing=read(ctx.key);
    const incremental=existing?.score===ctx.layout.score && existing?.cells?.length;
    save(ctx.key,build(ctx,null,incremental?rows.slice(-1):rows,changes));
  }
  function snapshot(rows,adding=false) {
    const ctx=current();
    // Only adopt work from the local, unsigned practice when explicitly adding
    // that same document to a shelf or opting in to a legacy import.
    const guest=adding && scope()!=="local"?read(storageKey("local",doc.documentId)):null;
    const data=build(ctx,guest,rows);
    if(guest) save(ctx.key,data);
    return data;
  }
  function merge(remote) {
    if(!doc.documentId || !doc.song || !remote) return;
    const ctx=current();
    if(remote.version!==1 || remote.score!==ctx.layout.score) return;
    save(ctx.key,build(ctx,remote,loadHistory(localStorage)));
  }
  function week() {
    if(!doc.documentId || !doc.arrangement) return null;
    const {key,layout}=current();
    const data=read(key);
    return data?.version===1 && data.score===layout.score ? restoreWeek(data.week,layout) : null;
  }
  function guestWeek() {
    if(!doc.documentId || !doc.arrangement) return false;
    const {layout}=current();
    const data=read(storageKey("local",doc.documentId));
    return data?.version===1 && data.score===layout.score && !!restoreWeek(data.week,layout);
  }
  function updateWeek(change) {
    if(!doc.documentId || !doc.arrangement) return null;
    const {key,layout}=current();
    const prior=read(key);
    const valid=prior?.version===1 && prior.score===layout.score;
    const plan=restoreWeek(change(valid?restoreWeek(prior.week,layout):null),layout);
    if(!plan) return null;
    save(key,{version:1,score:layout.score,week:plan,cells:valid?prior.cells:[],routes:valid?prior.routes:{}});
    return plan;
  }
  function focusWeek(plan,index,previousId,leadIn=true) {
    return updateWeek(current=>{
      if((current?.id??null)!==previousId) return null;
      const active=current?.id===plan.id?current:continueWeek(plan,current);
      return {...active,focus:{index,leadIn,at:Math.max(Date.now(),(active.focus?.at??0)+1)}};
    });
  }
  function scoreWeek(summary) {
    if(summary.insight?.week) return updateWeek(plan=>recordWeek(plan,summary));
    return null;
  }
  return {order,reviews,remember,finish,route,snapshot,merge,week,guestWeek,focusWeek,scoreWeek};
}
