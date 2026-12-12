import {node,action} from "./elements.js";

const signed=n=>n>0?"+"+n:String(n);
export function expressionHint(item) {
  const {actual,ref}=item;
  if(!actual?.midi || !ref) return "";
  const target=Number.isFinite(ref.velocity)?" / "+ref.velocity:"";
  const hold=actual.released?" · Удержание "+Math.round(actual.length*1000)+" / "+Math.round(ref.length*1000)+" мс":"";
  return " MIDI · Сила "+actual.velocity+target+hold+" (вы / эталон).";
}

export function renderExpression(panel,app,row) {
  const info=row?.expression;
  const block=node("section",panel,"","studioBlock dynamicsCard");
  node("h3",block,"Выразительность");
  if(!info) {
    node("p",block,"Подключите MIDI-клавиатуру и сыграйте с оценкой. Нужны совпавшие ноты. Для анализа динамики клавиатура должна передавать силу нажатия.");
    return;
  }
  const top=node("div",block,"","studioLine");
  node("small",top,"Сила нажатия · MIDI 1–127");
  const legend=node("small",top,"Вы","dynamicLegend");
  node("span",legend,"Эталон");
  const plot=/** @type {HTMLCanvasElement} */(node("canvas",block,"","dynamicChart"));
  plot.width=1100;plot.height=200;plot.setAttribute("aria-hidden","true");
  const c=plot.getContext("2d");
  const map=new Map(row.reference.map(n=>[n.id,n]));
  const played=row.notes.filter(n=>n.midi);
  for(const y of [50,100,150]) {c.fillStyle="#ffffff12";c.fillRect(0,y,1100,2);}
  const w=1080/played.length;
  for(const [i,n] of played.entries()) {
    for(const [j,v] of [n.velocity,map.get(n.expectedId)?.velocity].entries()) {
      if(!Number.isFinite(v)) continue;
      c.fillStyle=j?"#c4a9ff":"#68e5ce";
      const height=Math.max(2,v*184/127);
      c.fillRect(10+(i+.5)*w+(j-1)*Math.min(35,w*.4),194-height,Math.max(1,Math.min(33,w*.37)),height);
    }
  }
  function metric(name,actual,target,hint) {
    const line=node("div",block,"","dynamicRow");
    node("strong",line,name);node("span",line,actual);
    node("small",line,target==null?"Нет эталона":"Эталон "+target);
    node("p",line,hint);
  }
  const equal=info.range===1 && info.hits>=3;
  metric("Средняя сила",info.velocity,info.target,equal?
    "Сила всех нажатий одинакова. Проверьте чувствительность клавиатуры.":info.target==null?
    "В исходной партии нет данных о силе нажатия.":Math.abs(info.target-info.velocity)<9?
    "Средняя сила близка к исходной партии.":info.velocity>info.target?
    "Попробуйте более мягкую атаку.":"Попробуйте чуть более уверенную атаку.");
  if(info.balance!=null) {
    const line=node("div",block,"","dynamicRow");
    node("strong",line,"Баланс рук");
    const played=node("span",line),target=node("small",line);
    const controls=node("div",line,"","melodyHand");
    const left=action(controls,"Мелодия слева",()=>select(-1));
    const right=action(controls,"Мелодия справа",()=>select(1));
    const help=node("p",line);
    function select(sign) {
      left.setAttribute("aria-pressed",String(sign<0));
      right.setAttribute("aria-pressed",String(sign>0));
      played.textContent=signed(sign*info.balance);
      target.textContent="Эталон "+signed(sign*info.expectedBalance);
      const diff=sign*(info.balance-info.expectedBalance);
      help.textContent="Мелодия минус сопровождение, по разметке рук. "+(Math.abs(diff)<9?
        "Баланс близок к эталону.":diff>0?"Попробуйте смягчить мелодию.":"Сыграйте сопровождение тише.");
    }
    select(1);
  } else node("p",block,"Для сравнения баланса сыграйте обе партии.");
  if(info.held) metric("Удержание",info.hold+" мс",info.expectedHold+" мс",
    "Учтено отпусканий · "+info.held+" из "+info.hits+". Педаль не удлиняет нажатие. "+
    (Math.abs(info.hold-info.expectedHold)<70?"Длительности близки.":info.hold>info.expectedHold?
      "Отпускайте клавиши чуть раньше.":"Попробуйте удерживать звук дольше."));
  else node("p",block,"Нет отпусканий до конца фрагмента. Удержание не оценивалось.");
  const p=info.pedal;
  metric("Педаль",p.played.toFixed(1)+" с",p.reference?p.reference.toFixed(1)+" с":null,
    "Нажатий CC64 · "+p.presses+". "+(p.agreement==null?
      "В выбранных тактах нет разметки педали.":"Совпадение интервалов · "+p.agreement+" %."));
  node("small",block,"Эталон — текущая MIDI-партия в темпе исполнения. Сила зависит от инструмента. Эти показатели не меняют оценку нот.");
  action(block,"Сравнить по нотам",()=>app.openReview(row));
}
