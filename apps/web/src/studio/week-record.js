// The diary is bounded. Keep the assignment and the last and best qualifying
// result for each slot independently of diary eviction and song position.
const validTime=n=>Number.isSafeInteger(n) && n>0 && n<8640000000000000;
const percentage=n=>Number.isInteger(n) && n>=0 && n<=100;
const speed=n=>Number.isFinite(n) && n>=40 && n<=120;
const indexOfDay=i=>Number.isInteger(i) && i>=0 && i<7;
const masks={left:1,right:2,both:3};

export function goalFor(i,task) {
  const timed=task.mode==="practice";
  return {accuracy:i===6?90:80,rhythm:timed?(i===6?75:65):null,tempo:timed?task.tempo:null};
}

export function reasonFor(i,task,mark) {
  if(!mark) return "Завершите задание";
  const goal=goalFor(i,task);
  if(mark.accuracy<goal.accuracy) return "Нужно верных нот от "+goal.accuracy+" %";
  if(mark.extras) return "Лишних нажатий · "+mark.extras;
  if(goal.tempo!=null && mark.minimum<goal.tempo) return "Держите темп от "+goal.tempo+" % весь проход";
  if(goal.rhythm!=null && !(mark.rhythm>=goal.rhythm)) return "Нужен ритм от "+goal.rhythm+" %";
  return "";
}

function cleanTask(task,layout) {
  if(!task || typeof task.title!=="string" || !task.title.trim() || task.title.length>96) return null;
  const {first,last,hand,mode,tempo,title}=task;
  if(!Number.isInteger(first) || first<0 || !Number.isInteger(last) || last<first || !["left","right","both"].includes(hand) ||
    !["practice","wait"].includes(mode) || !speed(tempo)) return null;
  if(layout) {
    if(!layout.parts.has(first) || !layout.parts.has(last)) return null;
    if(!layout.playable.some(b=>b>=first && b<=last && (layout.parts.get(b)&masks[hand]))) return null;
  }
  return {first,last,hand,mode,tempo,title};
}

function cleanMark(m) {
  if(!m || !validTime(m.at) || !percentage(m.accuracy) || !Number.isSafeInteger(m.extras) || m.extras<0 ||
    !(m.rhythm===null || percentage(m.rhythm)) || !speed(m.minimum)) return null;
  const {accuracy,rhythm,extras,minimum,at}=m;
  return {accuracy,rhythm,extras,minimum,at};
}

function results(i,task,...marks) {
  const valid=marks.map(cleanMark).filter(Boolean);
  const byTime=(a,b)=>b.at-a.at || b.accuracy-a.accuracy || b.rhythm-a.rhythm ||
    a.extras-b.extras || b.minimum-a.minimum;
  const last=valid.sort(byTime)[0]??null;
  const best=valid.filter(m=>!reasonFor(i,task,m)).sort((a,b)=>b.accuracy-a.accuracy ||
    b.rhythm-a.rhythm || b.minimum-a.minimum || byTime(a,b))[0]??null;
  return {last,best};
}

function restoreOne(plan,layout) {
  if(!plan || plan.version!==1 || !validTime(plan.created) ||
    typeof plan.id!=="string" || !plan.id || plan.id.length>128 ||
    typeof plan.score!=="string" || !plan.score || layout && plan.score!==layout.score ||
    !Array.isArray(plan.tasks) || plan.tasks.length!==7 ||
    typeof plan.day!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(plan.day) || !Number.isFinite(Date.parse(plan.day)) ||
    new Date(plan.day).toISOString().slice(0,10)!==plan.day) return null;
  const tasks=Array.from(plan.tasks,t=>cleanTask(t,layout));
  if(tasks.some(t=>!t) || tasks[6].mode!=="practice") return null;
  const {score,id,created,day}=plan;
  const focus=indexOfDay(plan.focus?.index) && validTime(plan.focus.at)
    ? {index:plan.focus.index,at:plan.focus.at,leadIn:plan.focus.leadIn!==false} : null;
  const marks=tasks.map((t,i)=>results(i,t,plan.marks?.[i]?.last,plan.marks?.[i]?.best));
  return {version:1,score,id,created,day,tasks,marks,focus};
}

const limit=12;
const same=(a,b)=>a.id===b.id && a.score===b.score && a.created===b.created &&
  a.day===b.day && JSON.stringify(a.tasks)===JSON.stringify(b.tasks);

// Archive only the seven best passes. No nested history, last retries or playback
// state. A delayed save from a second device can improve an archived result.
function retain(plan,rows) {
  const unique=new Map();
  for(const row of rows) {
    if(!row || row.score!==plan.score || row.id===plan.id || row.created>=plan.created) continue;
    const older=unique.get(row.id);
    if(older && !same(older,row)) continue;
    const marks=row.tasks.map((task,i)=>({
      best:results(i,task,row.marks[i].best,older?.marks[i]?.best).best,
    }));
    if(marks.every(m=>m.best)) {
      const {version,id,created,day,score,tasks}=row;
      unique.set(id,{version,id,created,day,score,tasks,marks});
    }
  }
  const history=[...unique.values()].sort((a,b)=>b.created-a.created ||
    (a.id>b.id?1:-1)).slice(0,limit);
  return history.length?{...plan,history}:plan;
}

export function restoreWeek(value,layout=null) {
  const plan=restoreOne(value,layout);
  if(!plan || !Array.isArray(value.history)) return plan;
  return retain(plan,value.history.slice(0,limit).map(row=>restoreOne(row,layout)));
}

export function follows(plan,previous) {
  return !!previous && !!plan?.history?.some(row=>same(row,previous));
}

// Called at launch, never during the preview. Replacing a partial week keeps
// previous completions, but does not add the abandoned week to the history.
export function continueWeek(plan,previous) {
  if(!previous || !plan || previous.score!==plan.score) return plan;
  return retain(plan,[...(previous.history??[]),previous]);
}

export function newWeek(layout,days,day,created=Date.now()) {
  return restoreWeek({version:1,id:crypto.randomUUID(),created,day,score:layout.score,tasks:days},layout);
}

// A new programme supersedes an older one as a unit. Two devices working on
// the same programme may earn different days, or improve the same result.
export function mergeWeeks(local,remote,layout=null) {
  const a=restoreWeek(local,layout),b=restoreWeek(remote,layout);
  if(!a || !b) return a??b;
  if(a.id!==b.id) {
    const [newer,older]=a.created>b.created || a.created===b.created && a.id>b.id?[a,b]:[b,a];
    const rows=[...(newer.history??[]),...(older.history??[])];
    if(follows(newer,older)) rows.push(older);
    return retain(newer,rows);
  }
  if(!same(a,b)) return a;
  const marks=a.tasks.map((task,i)=>results(i,task,a.marks[i].last,a.marks[i].best,b.marks[i].last,b.marks[i].best));
  const focus=[a.focus,b.focus].filter(Boolean).sort((x,y)=>y.at-x.at || x.index-y.index)[0]??null;
  return retain({...a,marks,focus},[...(a.history??[]),...(b.history??[])]);
}

export function weekProgress(plan) {
  const completed=plan.marks.filter(s=>s.best).length;
  const focus=plan.focus?.index;
  const order=Array.from({length:7},(_,i)=>((focus??0)+i)%7);
  const next=order.find(i=>!plan.marks[i].best)??-1;
  return {completed,next};
}

export function weekTask(plan,index,leadIn=true) {
  if(!plan || !indexOfDay(index)) return null;
  const task=plan.tasks[index];
  return {...task,leadIn:task.mode==="practice" && leadIn,weekLeadIn:leadIn,week:{id:plan.id,index}};
}

export function recordWeek(plan,summary,at=Date.now()) {
  const insight=summary?.insight;
  const stamp=insight?.week;
  if(!plan || !stamp || stamp.id!==plan.id || !indexOfDay(stamp.index) ||
     summary.partial || !summary.expected || insight.memory || insight.duet || insight.passage ||
     insight.recital || insight.lesson || insight.score!==plan.score) return null;
  const index=stamp.index,task=plan.tasks[index];
  if(["first","last","hand","mode"].some(key=>insight[key]!==task[key])) return null;
  const mark=cleanMark({accuracy:summary.accuracy,rhythm:insight.rhythm??null,extras:summary.extras,
    minimum:stamp.minimum,at});
  if(!mark) return null;
  const marks=plan.marks.slice();
  marks[index]=results(index,task,mark,marks[index].best,marks[index].last);
  return {...plan,marks,focus:{index,leadIn:plan.focus?.leadIn!==false,at:Math.max(at,(plan.focus?.at??0)+1)}};
}
