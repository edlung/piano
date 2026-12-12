// Evaluate timed attacks in beats. Wait mode has no meaningful timing score.
const pct = x => Math.max(0,Math.min(100,Math.round(x*100)));
const mean = values => values.reduce((a,b)=>a+b,0)/Math.max(1,values.length);

export function analyseAttempt(notes, evaluation, barAt, mode, extras = []) {
  const bars = new Map(), attacks = new Map(), errors = [];
  function at(beat) {
    const index = barAt(beat);
    if (!bars.has(index)) bars.set(index, {index,count:0,missed:0,late:0,extra:0,left:0,right:0});
    return bars.get(index);
  }
  for (const {id,startBeat,hand} of notes) {
    const b = at(startBeat);
    b.count++;
    const delta = evaluation.timingErrorsByNote.get(id);
    const missed = !Number.isFinite(delta);
    const off = !missed && mode === "practice" && Math.abs(delta) > .14;
    if (missed) b.missed++;
    if (off) b.late++;
    if (missed || off) b[hand === "left" ? "left" : "right"]++;
    if (!missed && mode === "practice") {
      errors.push(Math.abs(delta));
      const list = attacks.get(startBeat) ?? [];
      list.push(delta);
      attacks.set(startBeat,list);
    }
  }
  for (const beat of extras) at(beat).extra++;
  // Average simultaneous fingers, then compare successive onset deviations.
  const deltas = [...attacks].sort(([a],[b])=>a-b).map(([,values])=>mean(values));
  const jumps = deltas.slice(1).map((d,i)=>Math.abs(d-deltas[i]));
  return { rhythm:errors.length ? pct(1-mean(errors)/.45) : null,
    flow:jumps.length ? pct(1-mean(jumps)/.55) : null,mode,bars:[...bars.values()] };
}

export function coachTempo(summary, insight, earlier, tempo) {
  const {rhythm,flow} = insight;
  if (insight.mode === "wait") return {next:tempo,tip:"Закрепите аппликатуру и попробуйте сыграть с оценкой."};
  const unstable = (flow ?? 100)<65 || (rhythm ?? 100)<65;
  const previous = earlier?.at(-1);
  const repeatable = previous?.mode==="practice" && previous.accuracy>=90 && previous.extras<=2 && previous.tempoPercent===tempo &&
    (previous.flow ?? 100)>=75 && (previous.rhythm ?? 100)>=75;
  let next = summary.nextTempoPercent;
  if (unstable) next = Math.min(next,tempo-5);
  if (next>tempo && (!repeatable || (flow ?? 100)<75 || (rhythm ?? 100)<75)) next=tempo;
  const tip = unstable ? "Повторите под метроном. Держите равные интервалы между нотами."
    : next>tempo ? "Два уверенных прохода подряд. Можно немного ускориться."
    : next<tempo ? "Разберите трудные такты в медленном темпе."
    : "Закрепите результат ещё одним проходом в этом темпе.";
  return {next:Math.max(40,Math.min(next,120)),tip};
}

export function troubleSpots(sessions) {
  const scores = new Map();
  for (const session of sessions.slice(-12)) {
    for (const b of session.insight.bars) {
      if (!Number.isInteger(b?.index) || b.index<0 || !Number.isFinite(b.count) || b.count<=0) continue;
      const rate = (b.missed+b.late*.55+b.extra*.5)/b.count;
      scores.set(b.index,{...b,weight:(scores.get(b.index)?.weight ?? 0)*.55+rate});
    }
  }
  return [...scores.values()].sort((a,b)=>b.weight-a.weight || a.index-b.index);
}

export function dailyPlan(sessions, count, tempo, firstBar = 0) {
  const target = troubleSpots(sessions).find(s=>s.weight>.04 && s.index>=firstBar && s.index<count);
  const i = target?.index ?? firstBar;
  const side = target?.left>target?.right ? "left" : target?.right>0 ? "right" : "both";
  return stepsFor(i,side,tempo,firstBar,count,Boolean(target));
}

export function stepsFor(i,side,tempo,firstBar,count,weak=false) {
  const slow = Math.max(40,Math.min(90,tempo-20));
  const step = (title,first,last,mode,hand,speed)=>({
    title,goalTempo:tempo,first:Math.max(firstBar,first),last:Math.min(count-1,last),mode,hand,tempo:speed,
  });
  return [
    step(weak ? "Разберите сложное место" : "Разминка по нотам",i,i+1,"wait",side,slow),
    step("Соедините обе руки",i-1,i+1,"practice","both",Math.min(tempo,slow+10)),
    step("Проверьте себя в темпе",i-2,i+2,"practice","both",tempo),
  ];
}
