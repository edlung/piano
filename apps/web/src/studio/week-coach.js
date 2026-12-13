import {sameExercise} from "./repetition.js";
import {rangeName} from "./elements.js";

const mean=numbers=>Math.round(numbers.reduce((a,b)=>a+b,0)/numbers.length);

export function weekStats(plan) {
  const best=plan.marks.map(m=>m.best);
  const timed=best.filter((_,i)=>plan.tasks[i].mode==="practice");
  return {accuracy:mean(best.map(m=>m.accuracy)),rhythm:mean(timed.map(m=>m.rhythm)),tempo:best[6].minimum};
}

// Compare the control exercise, not an average across seven potentially
// different assignments. A tempo change is evidence of speed, not accuracy.
export function compareControls(older,recent) {
  const a=older.tasks[6],b=recent.tasks[6];
  const same=Boolean(sameExercise({...a,score:older.score},{...b,score:recent.score}));
  const before=older.marks[6].best,after=recent.marks[6].best;
  const steady=same && before.minimum===after.minimum;
  return {same,steady,before,after,tempo:same?after.minimum-before.minimum:null,
    accuracy:steady?after.accuracy-before.accuracy:null,rhythm:steady?after.rhythm-before.rhythm:null};
}

function weakPoint(plan) {
  const spots=[];
  for(const [index,task] of plan.tasks.entries()) {
    const best=plan.marks[index].best;
    const accuracy=(index===6?95:90)-best.accuracy;
    const rhythm=task.mode==="practice"?(index===6?85:80)-best.rhythm:0;
    if(Math.max(accuracy,rhythm)>0) spots.push({index,task,best,notes:accuracy>=rhythm,gap:Math.max(accuracy,rhythm)});
  }
  return spots.sort((a,b)=>b.gap-a.gap || b.index-a.index)[0];
}

// Advice is based on the completed programme itself, even after all the
// original attempts have fallen out of the device's recent history.
export function nextWeek(plan,layout) {
  if(!plan || plan.score!==layout.score || !plan.marks.every(m=>m.best)) return null;
  const tasks=plan.tasks.map(t=>({...t}));
  const control=tasks[6];
  const mark=plan.marks[6].best;
  const weak=weakPoint(plan);
  if(weak) {
    const {index,task,best,notes}=weak;
    const place=rangeName(task.first,task.last);
    const tempo=notes?task.tempo:Math.max(40,task.tempo-5);
    tasks[0]={...task,mode:notes?"wait":"practice",tempo,title:notes?"Уточните ноты":"Выровняйте пульс"};
    const tip=notes?"точность "+best.accuracy+" %. Начните с разбора нот в режиме ожидания.":
      "ритм "+best.rhythm+" %. Повторите этот фрагмент с оценкой в темпе "+tempo+" %.";
    return {tasks,kind:notes?"notes":"rhythm",title:notes?"Закрепите ноты":"Укрепите ритм",
      detail:place+" · день "+(index+1)+", "+tip+" Цель контроля останется "+control.tempo+" %."};
  }
  if(mark.minimum<100) {
    const goal=Math.min(100,mark.minimum+5);
    for(const task of tasks) if(task.mode==="practice") task.tempo=Math.min(goal,task.tempo+5);
    control.tempo=goal;
    return {tasks,kind:"faster",title:"Поднимите темп до "+goal+" %",
      detail:"Контроль пройден в темпе "+mark.minimum+" % с точностью "+mark.accuracy+" % и ритмом "+mark.rhythm+
        " %. Сыграйте те же такты чуть быстрее."};
  }
  const outside=layout.playable.filter(b=>b>control.last || b<control.first);
  const bar=outside.find(b=>b>control.last)??outside[0];
  if(bar!=null) return {bar,kind:"phrase",title:"Перейдите к такту "+(bar+1),
    detail:"Контроль пройден в исходном темпе или быстрее. Разберите следующий фрагмент с 85 % и соедините его с соседними тактами."};
  return {tasks,kind:"steady",title:"Сохраните ровный темп",
    detail:"Вся пьеса уже вошла в контроль. Повторите её с тем же целевым темпом "+control.tempo+
      " %, чтобы проверить устойчивость результата."};
}
