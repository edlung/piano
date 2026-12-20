// Calendar arithmetic on civil dates, independent of UTC offset and DST.
const calendars=new Map();
export function civilDay(now=new Date(),zone=undefined){
  if(!Number.isFinite(+now))return "";
  try{
    if(!zone)return new Intl.DateTimeFormat("sv-SE").format(now);
    if(!calendars.has(zone))calendars.set(zone,new Intl.DateTimeFormat("sv-SE",{timeZone:zone}));
    return calendars.get(zone).format(now);
  }
  catch{return new Intl.DateTimeFormat("sv-SE").format(now);}
}
export function addDays(date,n){
  const d=new Date(date+"T12:00:00Z");
  d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);
}
export function statusFor(t,date){
  if(t.finished===date&&t.due>date)return "Выполнено";
  if(t.working&&t.due<=date)return "В работе";
  if(t.due<=date)return "Сегодня";
  return t.manual?"Перенесено":"Запланировано";
}
export const intervals={regular:[1,3,7],often:[1,2,4],spaced:[2,5,10],weekly:[3,7,14]};
export const cadence=t=>Object.hasOwn(intervals,t.cadence)?t.cadence:"regular";
export function updateReview(t,plan,attempt,date){
  const working={...t,started:true,working:true,step:t.finished||t.step==="done"?"done":plan.step};
  if(attempt?.id&&attempt.id===t.result)return t;
  if(!attempt)return working;
  const comparable=attempt.independent&&attempt.tempo===t.tempo;
  const previous=Array.isArray(t.history)?t.history.slice(-13):[];
  const history=comparable&&plan.atMemory?[...previous,attempt]:previous;
  const next={...working,history};
  if(!plan.done||!comparable){
    if(!plan.passed&&(!t.manual||t.due<=date))next.due=date;
    if(t.finished||t.step==="done")next.step="done";
    if(!plan.passed)next.interval=0;
    return next;
  }
  if(t.finished===date&&t.due>date)return t;
  const index=Math.max(0,Math.min(2,t.interval|0));
  const delay=intervals[cadence(t)][index];
  const manual=t.manual&&t.due>date;
  return {...next,working:false,finished:date,result:attempt.id,manual:!!manual,
    due:manual?t.due:addDays(date,delay),interval:Math.min(2,index+1)};
}
export function memoryChange(previous,take){
  if(!take.independent)return "С подсказкой, паузой или сменой темпа · без сравнения.";
  const same=(Array.isArray(previous)?previous:[]).filter(p=>p?.independent&&p.hand===take.hand&&
    p.tempo===take.tempo&&p.day<take.day);
  const prior=same.at(-1);
  const confirmed=take.passed&&same.some(p=>p.passed);
  const diff=prior?(prior.missed&&!take.missed?"Раньше · "+prior.missed+". Сегодня вход верный.":
    "Точность "+prior.day+" · "+prior.accuracy+" % → сегодня "+take.accuracy+" %."):"";
  return [confirmed?"Подтверждено в другой день":take.passed?"Самостоятельно · проверьте в другой день":
    "Повторите по памяти",diff].filter(Boolean).join(" · ");
}
