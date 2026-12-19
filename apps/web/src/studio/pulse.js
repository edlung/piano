// These controls belong to the current instrument, independently of account.
const key="piano-trainer:pulse:v1";
let memory;
export function pulseSettings() {
  let value=memory;
  if(!value) try {value=JSON.parse(localStorage.getItem(key)??"null");} catch { /* private mode */ }
  return {enabled:value?.enabled===true,limit:[80,90,100,110,120].includes(value?.limit)?value.limit:100};
}
export function setPulse(value) {
  memory=value;
  try {localStorage.setItem(key,JSON.stringify(value));} catch { /* current device session */ }
}

// Decisions happen at the boundary of two complete, comparable passes. The
// transport and evaluation clock are never retimed mid-note.
export function stablePulse(summary,insight) {
  return summary.expected>=4 && Number.isFinite(insight.rhythm) && Number.isFinite(insight.flow) &&
    summary.accuracy>=90 && !summary.extras && insight.rhythm>=85 && insight.flow>=85;
}
export function adaptivePulse() {
  let previous=null;
  function reset() { previous=null; }
  function decide({summary,insight,tempo,minimum,signature,limit}) {
    const {flow,rhythm}=insight;
    const enough=summary.expected>=4 && Number.isFinite(rhythm) && Number.isFinite(flow);
    const fixed=tempo===minimum;
    const stable=fixed && stablePulse(summary,insight);
    const repeat=stable && previous===signature;
    previous=stable && !repeat?signature:null;
    const hold=tip=>({next:tempo,tip:"Метроном · "+tip});
    if(!fixed) return hold("Повторите без смены скорости.");
    if(!enough) return hold("Нужно больше нажатий для оценки ритма.");
    if(summary.accuracy<70 || flow<65 || rhythm<65 || summary.extras>summary.expected/4) {
      if(tempo<=40) return hold("Возьмите более короткий отрывок.");
      const next=Math.max(40,tempo-5);
      return {next,tip:"Метроном · вернём ровный ритм на "+next+" %."};
    }
    if(!stable) return hold("Сохраняем темп. Следите за ровностью и чистотой.");
    if(tempo>=limit) return hold("Целевой темп достигнут.");
    if(!repeat) return hold("Ещё один ровный проход для ускорения.");
    const next=Math.min(limit,tempo+5);
    return {next,tip:"Метроном · два ровных прохода. Попробуйте "+next+" %."};
  }
  return {decide,reset};
}
