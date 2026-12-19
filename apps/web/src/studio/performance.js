// A take is comparable only if there was input and the conditions stayed fixed.
export function evaluateTake(result,info,tempo,whole) {
  const {target,stable,paused}=info.recital;
  const silent=!result.hits && !result.extras;
  // A running transport alone is not evidence of an uninterrupted performance.
  // Coverage affects comparison only. The goal still needs the higher 90% mark.
  const covered=result.expected>0 && result.hits/result.expected>=.8;
  const complete=!!(covered && whole && stable && !paused &&
    tempo===target && info.mode==="practice" && info.hand==="both" && !info.duet && !info.memory && !info.support);
  const notes=complete && result.accuracy>=90 && !result.extras;
  const measurable=Number.isFinite(info.rhythm);
  const qualified=notes && measurable && info.rhythm>=75;
  const incomplete=!!result.hits && !covered;
  const count="Сыграно "+result.hits+" из "+result.expected+" нот";
  const label=silent?"Нет входных нот":incomplete?count:!complete?"Репетиция":qualified?"Цель достигнута":
    notes && !measurable?"Ноты зачтены":result.hits<result.expected?count:"Полное исполнение";
  const reason=silent?"Нажатий не зарегистрировано. Проверьте ввод и повторите.":
    !result.hits?"Нет совпадений с нотами пьесы. Проверьте октаву.":
    paused?"Сыграйте без паузы.":!stable || tempo!==target?"Сохраните темп "+target+" % до конца.":
    incomplete?"Начните с первого пропущенного такта.":!complete?"Сыграйте обе партии целиком без подсказок.":
    result.extras?"Повторите без лишних нажатий.":result.accuracy<90?"Цель по точности — от 90 %.":
    !measurable?"Мало совпавших вступлений для оценки ритма.":!qualified?"Цель по ритму — от 75 %.":
    "Повторите в другой день, чтобы подтвердить результат.";
  return {...info.recital,complete,qualified,silent,notes,label,reason,covered,hits:result.hits,expected:result.expected};
}

export function familiar(journal,tempo) {
  const j=journal;
  return !!(j?.stage?.wins?.some(w=>w.qualified && w.tempo===tempo) ||
    j?.recitals?.some(r=>r.complete && r.accuracy>=80 && r.tempo===tempo) ||
    (j?.bars>0 && j.covered>=j.bars) ||
    j?.stage?.sections?.some(s=>s.tempo===tempo && s.first===0 && s.last===parseInt(j.score)-1));
}

export function combineStage(a,b) {
  const records=new Map(),achieved=new Map();
  for(const source of [a,b]) {
    if(Array.isArray(source?.sections))for(const s of source.sections) {
      if(!Number.isInteger(s?.first) || !Number.isInteger(s.last))continue;
      const key=[s.first,s.last,s.tempo,!!s.join].join("/");
      if(!records.has(key) || records.get(key).at<s.at)records.set(key,s);
    }
    if(Array.isArray(source?.wins))for(const w of source.wins) {
      if(!w?.qualified || !Number.isFinite(w.tempo))continue;
      const old=achieved.get(w.tempo);
      const best=!old || w.accuracy+w.rhythm>old.accuracy+old.rhythm?w:old;
      achieved.set(w.tempo,{...best,first:Math.min(old?.first??Infinity,w.first??w.at),
        last:Math.max(old?.last??0,w.last??w.at)});
    }
  }
  return {sections:[...records.values()].sort((x,y)=>y.at-x.at).slice(0,128),wins:[...achieved.values()].slice(0,81)};
}
export function confirmed(win,zone) {
  if(!win || !Number.isFinite(win.first) || !Number.isFinite(win.last))return false;
  let calendar;
  try {calendar=new Intl.DateTimeFormat("sv-SE",{timeZone:zone});}
  catch {calendar=new Intl.DateTimeFormat("sv-SE");}
  return calendar.format(win.first)!==calendar.format(win.last);
}
