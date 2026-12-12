import { dayKey } from "../practice-history.js";
import { stepsFor,troubleSpots } from "./coach.js";

const GOAL = 80;
const speed = n => Number.isFinite(n) ? Math.min(120,Math.max(40,Math.round(n/5)*5)) : 100;
const cache = new WeakMap();

// A server save can change the revision even with identical notes. Use the
// musical content for the plan, and a document id to separate different pieces.
export function layoutFor(doc) {
  const cached=cache.get(doc);
  if(cached && cached.version===doc.version) return cached;
  const count=doc.barCount(), parts=new Map();
  let hash=2166136261;
  function mix(n) { hash=Math.imul(hash^n,16777619); }
  for(const e of doc.timeMap.tempoEvents??[]) {
    mix(Math.round(e.beat*960));mix(Math.round(e.bpm*1000));
  }
  for(const e of doc.timeMap.meterEvents??[]) {
    mix(Math.round(e.beat*960));mix(e.numerator);mix(e.denominator);
  }
  for(const n of doc.allNotes()) {
    const bar=doc.barIndexAtBeat(n.startBeat);
    if(bar<0 || bar>=count) continue;
    const side=n.hand==="left"?1:2;
    parts.set(bar,(parts.get(bar)??0)|side);
    mix(bar);mix(n.pitch);mix(side);
    mix(Math.round(n.startBeat*960));mix(Math.round(n.durationBeats*960));
  }
  const playable=[...parts.keys()].sort((a,b)=>a-b);
  const score=count+"-"+(hash>>>0).toString(36);
  const layout={version:doc.version,count,score,parts,playable,first:playable[0]??0};
  cache.set(doc,layout);
  return layout;
}

export function validChoice(value,layout) {
  if(!value || value.score!==layout.score || !layout.parts.has(value.anchor) ||
     value.tempo!==speed(value.tempo) || typeof value.leadIn!=="boolean") return false;
  const sides=layout.parts.get(value.anchor);
  return value.hand==="both" || (value.hand==="right" && Boolean(sides&2)) ||
    (value.hand==="left" && Boolean(sides&1));
}

export function suggest(sessions,layout,target,leadIn=true) {
  const hot=troubleSpots(sessions).find(b=>b.weight>.04 && layout.parts.has(b.index));
  const anchor=hot?.index??layout.first;
  const side=hot?.left>hot?.right?"left":hot?.right>0?"right":"both";
  const choice={score:layout.score,anchor,hand:side,tempo:speed(target),leadIn,weak:Boolean(hot)};
  if(!validChoice(choice,layout)) choice.hand="both";
  return choice;
}

export function tasksFor(choice,layout) {
  const {anchor,hand,tempo,weak}=choice;
  const tasks=stepsFor(anchor,hand,tempo,layout.first,layout.count,weak);
  return tasks.map((t,i)=>{
    // Do not start with or finish on whole measures containing only rests.
    const has=bar=>Boolean((layout.parts.get(bar)??0)&(t.hand==="left"?1:t.hand==="right"?2:3));
    while(t.first<anchor && !has(t.first)) t.first++;
    while(t.last>anchor && !has(t.last)) t.last--;
    const parts=(layout.parts.get(t.first)??0)|(layout.parts.get(t.last)??0)|(layout.parts.get(anchor)??0);
    if(i===1 && parts!==3) t.title="Сыграйте ровно";
    return {...t,step:i,choice};
  });
}

// A single performance can earn one step only. One-bar pieces have two
// identically bounded timed tasks, sometimes even at the same speed.
export function qualifying(row,task) {
  if(!row || row.partial || !(row.accuracy>=GOAL)) return false;
  const {insight:i}=row;
  const attempt=i?.lesson;
  if(!attempt || attempt.step!==task.step || !samePath(attempt,task.choice)) return false;
  return i.first===task.first && i.last===task.last && i.mode===task.mode && i.hand===task.hand &&
    (task.mode==="wait" || (Number.isFinite(attempt.minimum) && attempt.minimum>=task.tempo));
}

export function samePath(a,b) {
  return a.score===b.score && a.anchor===b.anchor && a.tempo===b.tempo && a.hand===b.hand;
}

export function progressFor(tasks,today) {
  const progress=tasks.map(task=>{
    const rows=today.filter(s=>s.insight?.lesson?.step===task.step && samePath(s.insight.lesson,task.choice));
    const passed=rows.filter(s=>qualifying(s,task));
    const bestRow=passed.reduce((prior,r)=>!prior || r.accuracy>=prior.accuracy?r:prior,null);
    return {task,done:passed.length>0,best:bestRow?.accuracy??0,bestRow,last:rows.at(-1)};
  });
  return {progress,completed:progress.filter(p=>p.done).length,next:progress.find(p=>!p.done)?.task};
}

export function nextReview(layout,reviews) {
  return reviews.filter(r=>!r.legacy && r.due<=0 && r.score===layout.score &&
    validChoice({score:layout.score,anchor:r.bar,hand:r.side==="memory"?"both":r.side,tempo:100,leadIn:true},layout))
    .sort((a,b)=>a.due-b.due || a.accuracy-b.accuracy || a.bar-b.bar || a.side.localeCompare(b.side))[0];
}

export function buildLesson(doc,rows,tempo,preference=null,now=new Date(),reviews=[]) {
  const layout=layoutFor(doc);
  const sessions=rows.filter(s=>s.documentId===doc.documentId && s.title===doc.song.title &&
    !s.partial && !s.insight?.passage?.short && Array.isArray(s.insight?.bars) && Number.isFinite(Date.parse(s.at)) &&
    (!s.insight.score || s.insight.score===layout.score));
  const day=dayKey(now);
  const today=sessions.filter(s=>dayKey(new Date(s.at))===day);
  const target=today[0]?.insight.goalTempo??today[0]?.tempo??sessions.at(-1)?.insight.goalTempo??sessions.at(-1)?.tempo??tempo;
  const due=nextReview(layout,reviews);
  const automatic=due ? {anchor:due.bar,hand:due.side==="memory"?"both":due.side,
    tempo:speed(target),leadIn:true,score:layout.score,weak:true} : suggest(sessions,layout,target);
  // Keep an earned task stable even after a different bar becomes harder.
  // An explicit local edit wins until a newer completed step is synced.
  const locked=today.slice().reverse().find(row=>{
    const a=row.insight.lesson;
    return validChoice(a,layout) && Number.isInteger(a.step) && a.step>=0 && a.step<3 &&
      (a.custom || a.step===0 || qualifying(row,tasksFor(a,layout)[a.step]));
  });
  const manual=preference?.day===day && validChoice(preference,layout) &&
    (!locked || preference.changed>=Date.parse(locked.at));
  const chosen=manual?preference:locked?.insight.lesson??automatic;
  const {anchor,hand,leadIn,score,weak,custom}=chosen;
  const choice={anchor,hand,leadIn,score,weak:Boolean(weak),custom:Boolean(custom),tempo:chosen.tempo};
  const tasks=tasksFor(choice,layout);
  return {day,layout,sessions,today,choice,automatic,tasks,due,chosenBy:manual?"manual":locked?"locked":due?"due":weak?"weak":"start",...progressFor(tasks,today)};
}

// Share at most 24 rows per score. Retain each earned step of today's
// lesson even if many later attempts would normally push it out of the slice.
export function shelfSessions(doc,rows,now=new Date()) {
  const piece=rows.filter(r=>r.documentId===doc.documentId);
  if(piece.length<=24) return piece;
  const recent=piece.slice(-24);
  if(!piece.some(s=>s.insight?.lesson)) return recent;
  const plan=buildLesson(doc,piece,100,null,now);
  const keep=new Set(plan.progress.map(p=>p.bestRow).filter(Boolean));
  for(let i=recent.length-1;i>=0 && keep.size<24;i--) keep.add(recent[i]);
  return piece.filter(row=>keep.has(row)).slice(-24);
}

export function lessonStamp(task,minimum) {
  return {...task.choice,step:task.step,minimum};
}
