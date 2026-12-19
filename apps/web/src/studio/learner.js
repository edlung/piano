import {authFetchJson,getToken} from "../auth-client.js";
import {scope} from "./import-cache.js";

export const levels={new:"Начинаю",return:"Играю понемногу",regular:"Играю уверенно"};
export const styles={classic:"Классика",pop:"Поп",jazz:"Джаз"};
export const goals={piece:"Выучить пьесу",time:"Держать ритм",ear:"Развить слух"};
export const durations=[5,10,15,20,30];
const cache=new Map();
const key=who=>"piano-trainer:learner:1:"+who;
function valid(value) {
  const marks={};
  for(const [step,mark] of Object.entries(value?.marks??{})) {
    if(/^(classic|pop|jazz)-[1-8]$/.test(step) && Number.isInteger(mark) && mark>=85 && mark<=100) marks[step]=mark;
  }
  return {level:Object.hasOwn(levels,value?.level)?value.level:"new",
    goal:Object.hasOwn(goals,value?.goal)?value.goal:"piece",
    style:Object.hasOwn(styles,value?.style)?value.style:"classic",
    minutes:durations.includes(value?.minutes)?value.minutes:10,
    changed:Number.isSafeInteger(value?.changed) && value.changed>0?value.changed:0,marks};
}

export function combineLearner(left,right) {
  const a=valid(left),b=valid(right);
  const rank=v=>[v.level,v.style,v.goal,String(v.minutes).padStart(2,"0")].join("/");
  const best=b.changed>a.changed || (b.changed===a.changed && rank(b)>rank(a))?b:a;
  const marks={...a.marks};
  for(const [id,mark] of Object.entries(b.marks)) marks[id]=Math.max(marks[id]??0,mark);
  return {...best,marks};
}
export function learner() {
  const who=scope();
  try {
    return combineLearner(cache.get(who),JSON.parse(localStorage.getItem(key(who))??"null"));
  } catch {return valid(cache.get(who));}
}
function store(profile) {
  const who=scope();
  cache.set(who,profile);
  try {localStorage.setItem(key(who),JSON.stringify(profile));return true;}
  catch {return false;}
}

// Take an immutable copy before the request and merge again after it. A late
// response must never undo another device's course mark or cross a sign-out.
export async function syncLearner() {
  const who=scope();
  if(who==="local" || who==="unknown" || !getToken()) return false;
  try {
    const remote=await authFetchJson("/api/practice/learner",{
      method:"POST",headers:{"Content-Type":"application/json"},
      cache:"no-store",signal:AbortSignal.timeout(5000),body:JSON.stringify(learner()),
    });
    if(scope()!==who) return false;
    store(combineLearner(learner(),remote));
    return true;
  } catch {return false;}
}
export function updateLearner(data) {
  const saved=store(combineLearner(learner(),data));
  void syncLearner();
  return saved;
}
export const completed=p=>Array.from({length:8},(_,i)=>p.marks[p.style+"-"+(i+1)]??0);
export const nextLesson=p=>completed(p).findIndex(n=>!n)+1;
export const pieces={classic:"Утренний свет",pop:"Окна города",jazz:"Вечерний поезд"};
