import {weekProgress,weekTask} from "./week-record.js";
import {courseExercise} from "./course.js";
import {nextLesson} from "./learner.js";
import {EXAMPLES} from "../examples.js";

export const labels={
  course:"Следующий шаг курса",week:"Задание недели",warm:"Пульс и вступления",ear:"Послушайте и повторите",
  phrase:"Разберите фразу",control:"Проверьте себя",review:"Короткое повторение",recital:"Пьеса целиком",
};
export function remaining(row) {return Math.max(0,row.minutes*60-row.elapsed);}
export function bounds(doc,task) {
  const start=doc.beatAtBarIndex(task.first);
  const end=Math.min(doc.endBeat(),doc.beatAtBarIndex(task.last+1));
  return {start,end};
}
export function duration(doc,task) {
  if(task.block==="course") {
    const ex=courseExercise(task,task.index);
    return Math.ceil((Math.max(...ex.notes.map(n=>n.startBeat+n.durationBeats))+(ex.mode==="practice"?4:0))*60/ex.bpm);
  }
  const {start,end}=bounds(doc,task);
  const map=doc.timeMap;
  const count=task.lead?map.barLengthAtBeat(start)*map.secondsPerBeatAt(start):0;
  return Math.max(1,Math.ceil((map.beatToSeconds(end)-map.beatToSeconds(start)+count)*100/task.tempo));
}

export function phraseEnd(doc,first) {
  const max=Math.min(first+3,doc.barCount()-1);
  if(first>=max)return first;
  // Stop at a rest or a phrase boundary, four measures at most.
  const notes=doc.onsetsIn(doc.beatAtBarIndex(first),doc.beatAtBarIndex(max+2),"both")
    .slice().sort((a,b)=>a.startBeat-b.startBeat);
  let end=first,until=-1;
  for(const n of notes){
    const bar=doc.barIndexAtBeat(n.startBeat);
    if(bar>max)break;
    if(bar>end && until>=0 && (n.startBeat-until>=.8 || bar>end+1))break;
    end=Math.max(end,bar);until=Math.max(until,n.startBeat+n.durationBeats);
  }
  return end;
}

export function baseline(profile,minutes,now=Date.now()) {
  return {id:crypto.randomUUID(),started:now,changed:now,closed:false,minutes,elapsed:0,steps:0,
    score:null,project:null,example:null,block:"phrase",first:0,last:0,hand:"both",mode:"wait",
    tempo:100,target:100,lead:false,style:profile.style,level:profile.level,index:1,week:null,aim:profile.goal,deferred:false};
}
export function course(row,index) {
  const ex=courseExercise(row,index);
  return {...row,block:"course",index,tempo:100,target:100,hand:ex.side,mode:ex.mode,lead:ex.mode==="practice",
    first:0,last:Math.floor(Math.max(...ex.notes.map(n=>n.startBeat))/4),score:null,project:null,example:null,week:null};
}
export function piece(row,app,choice,last=phraseEnd(app.doc,choice.anchor)) {
  const {doc}=app;
  const example=EXAMPLES.find(e=>e.title===doc.song.title)?.id??null;
  const pulse=row.aim==="time",hear=row.aim==="ear";
  const hands=doc.onsetsIn(doc.beatAtBarIndex(choice.anchor),doc.beatAtBarIndex(last+1),"both");
  const hand=choice.hand!=="both"?choice.hand:pulse?(hands.some(n=>n.hand==="left")?"left":"right"):"both";
  return {...row,block:pulse?"warm":hear?"ear":"phrase",first:choice.anchor,last,hand,
    mode:pulse?"practice":"wait",tempo:Math.max(40,choice.tempo-15),target:choice.tempo,
    lead:pulse,score:choice.score,project:app.library.linked()?.id??null,example,week:null,deferred:false};
}

export function planFor(app,profile,minutes,saved,manual=false) {
  const row=baseline(profile,minutes);
  const {doc}=app;
  const plan=doc.arrangement?app.guide.current():null;
  const playable=plan?.layout.playable.length && !doc.song?.exerciseKind;
  if(playable && (manual || (plan.chosenBy==="manual" && (!saved || app.guide.lastChoice()>saved.changed)))) {
    return {task:piece(row,app,plan.choice),why:"Вы выбрали такт и темп в плане занятия."};
  }
  if(saved && !saved.closed)return {task:saved,why:saved.deferred?"Контроль перенесён. Закрепите начало фразы.":"Продолжите сохранённый блок."};
  const week=playable && app.checkpoints.week();
  if(week) {
    const index=weekProgress(week).next;
    const target=weekTask(week,index,week.focus?.leadIn!==false);
    if(target)return {task:{...piece(row,app,plan.choice),block:"week",index,week:week.id,
      first:target.first,last:target.last,hand:target.hand,tempo:target.tempo,target:target.tempo,lead:target.leadIn,mode:target.mode},
      why:"Программа недели · день "+(index+1)+" · "+target.title};
  }
  if(playable && (plan.choice.weak || plan.due || plan.chosenBy==="locked")) {
    return {task:piece(row,app,plan.choice),why:plan.due?"Пришло время повторить знакомый такт.":"Здесь в прошлый раз понадобилась помощь."};
  }
  if(playable && app.state.currentRecentId) {
    return {task:piece(row,app,plan.choice),why:"Начните с фразы открытой пьесы."};
  }
  const next=nextLesson(profile);
  if(next || !playable)return {task:course(row,next||8),why:next===1?"Начните с одной ноты по подсказке.":"Продолжите курс в своём темпе."};
  return {task:piece(row,app,plan.choice),why:"Пора применить навыки курса в пьесе."};
}

export function fit(doc,row) {
  if(!remaining(row))return null;
  if(duration(doc,row)<=remaining(row))return row;
  if(row.block==="course")return null;
  const short={...row,block:"review",deferred:true,week:null,mode:"wait",hand:"both",lead:false,last:row.first};
  return duration(doc,short)<=remaining(row)?short:null;
}

// Continue through the piece once. Skip empty measures and offer one short
// consolidation at the end, never a cycle back to the first phrase.
function following(done,doc) {
  if(!doc || done.week || done.deferred)return {...done,closed:true};
  const boundary=doc.beatAtBarIndex(done.last+1);
  const next=doc.onsetsIn(boundary,doc.endBeat(),"both")
    .reduce((beat,n)=>n.startBeat>=boundary?Math.min(beat,n.startBeat):beat,Infinity);
  if(!Number.isFinite(next)) {
    const repeat={...done,block:"review",hand:"both",mode:"wait",lead:false,tempo:done.target};
    return duration(doc,repeat)<=remaining(done)?repeat:{...done,closed:true};
  }
  const first=doc.barIndexAtBeat(next);
  const task={...done,first,last:phraseEnd(doc,first),block:"phrase",hand:"both",
    mode:"wait",lead:false,tempo:Math.max(40,done.target-15)};
  return fit(doc,task)??{...task,closed:true,deferred:true};
}

export function advanceDay(row,passed,profile,doc=null) {
  if(!passed)return row;
  const done={...row,steps:row.steps+1};
  if(!remaining(done))return {...done,closed:true};
  if(row.block==="course") {
    const index=nextLesson(profile);
    return index && row.style===profile.style?course(done,index):{...done,closed:true};
  }
  if(["review","recital"].includes(row.block))return {...done,closed:true};
  if(row.block==="control")return following(done,doc);
  if(row.block==="week" && row.index===6)return {...done,closed:true};
  const task={...done,week:null,hand:"both",mode:"practice",lead:true};
  if(["ear","warm"].includes(row.block) && (row.mode!=="practice" || row.hand!=="both")) {
    return {...task,block:"phrase",tempo:Math.max(40,row.target-10)};
  }
  if(row.hand==="both" && row.mode==="practice" && row.tempo===row.target)return following(done,doc);
  return {...task,block:"control",tempo:row.target};
}
