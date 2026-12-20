import {action,node,hands} from "./elements.js";

// A different excerpt or edited score must not look like an improvement.
export function compatible(a,b) {
  if(!a || !b || a.id===b.id || a.partial || b.partial || !a.document || a.document!==b.document ||
    a.mode!=="practice" || b.mode!==a.mode || a.owner!==b.owner || a.hand!==b.hand ||
    a.goal!==b.goal || a.tempo!==b.tempo || !a.reference?.length || a.reference.length!==b.reference?.length) return false;
  return a.reference.every((n,i)=>{
    const r=b.reference[i];
    return n.pitch===r.pitch && n.hand===r.hand && n.bar===r.bar && n.beat===r.beat &&
      n.velocity===r.velocity && Math.abs(n.time-r.time)<.001 && Math.abs(n.length-r.length)<.001;
  });
}

export function takeStats(row) {
  const matched=row.notes.filter(n=>Number.isFinite(n.delta));
  const midi=matched.filter(n=>n.midi);
  const mean=values=>values.length?Math.round(values.reduce((sum,x)=>sum+x,0)/values.length):null;
  let pedal=0,down=null;
  for(const e of row.pedal??[]) {
    if(e.value>=64) down??=e.beat;
    else if(down!=null) {pedal+=Math.max(0,e.beat-down)/2;down=null;}
  }
  return {hits:matched.length,extra:row.notes.length-matched.length,
    ms:mean(matched.map(n=>Math.abs(n.delta)*1000)),velocity:mean(midi.map(n=>n.velocity)),
    length:mean(midi.filter(n=>n.released).map(n=>n.length*1000)),
    pedal:row.pedal?.length?Number(pedal.toFixed(2)):null};
}

function overlay(card,a,b) {
  const canvas=/** @type {HTMLCanvasElement} */(node("canvas",card,"","takeChart"));
  canvas.setAttribute("aria-label","Наложение дублей. Сверху более высокие ноты, время идёт слева направо.");
  canvas.width=960;canvas.height=220;
  const ctx=canvas.getContext("2d");
  let end=.1,low=108,high=21;
  for(const notes of [a.reference,a.notes,b.notes]) for(const n of notes) {
    end=Math.max(end,n.time+n.length);low=Math.min(low,n.pitch);high=Math.max(high,n.pitch);
  }
  const x=t=>t/end*950;
  for(const [i,list] of [a.reference,a.notes,b.notes].entries()) {
    ctx.fillStyle=["#ffffff63","#c3a2ff","#68edd4"][i];
    for(const n of list) {
      const y=14+(high-n.pitch)/Math.max(1,high-low)*184;
      const height=n.midi?3+n.velocity/32:4;
      ctx.fillRect(4+x(n.time),y+i*6-6,Math.max(3,x(n.length)),height);
    }
  }
}

export function renderTakePair(container,rows,listen,stop) {
  container.replaceChildren();
  const pairs=rows.filter(r=>rows.some(other=>compatible(r,other)));
  if(!pairs.length) {
    if(rows.length) node("small",container,"Для сравнения запишите ещё один полный дубль той же партии в том же темпе.");
    return;
  }
  const card=node("section",container,"","studioBlock takePair");
  node("h3",card,"Сравнить дубли");
  const label=row=>row.title+" · "+hands[row.hand]+" · "+row.tempo+" % · "+new Date(row.at).toLocaleString("ru-RU");
  function picker(name) {
    const line=node("label",card,"Дубль "+name,"studioLine");
    const select=/** @type {HTMLSelectElement} */(node("select",line));
    select.setAttribute("aria-label","Дубль "+name);return select;
  }
  const from=picker("A"),to=picker("B");
  const info=node("div",card,"","takePairData");
  const selected=el=>pairs.find(r=>r.id===el.value);
  const fill=(el,items)=>el.replaceChildren(...items.map(r=>new Option(label(r),r.id)));
  function draw() {
    stop();info.replaceChildren();
    const a=selected(from),b=selected(to);
    if(!compatible(a,b)) return;
    const before=takeStats(a),after=takeStats(b);
    overlay(info,a,b);
    node("small",info,"Серый · эталон   Сиреневый · A   Мятный · B");
    const table=node("table",info);
    for(const [key,title] of [["","Показатель"],["hits","Попадания"],["extra","Лишние"],["ms","Отклонение, мс"],
      ["velocity","Сила MIDI, 1–127"],["length","Удержание, мс"],["pedal","Педаль, с"]]) {
      if(key && before[key]==null && after[key]==null) continue;
      const line=node("tr",table);
      node("th",line,title).setAttribute("scope",key?"row":"col");
      node(key?"td":"th",line,key?before[key]??"—":"A");
      node(key?"td":"th",line,key?after[key]??"—":"B");
    }
    const buttons=node("div",info,"","labButtons");
    action(buttons,"Слушать A",()=>listen(a,false));
    action(buttons,"Слушать B",()=>listen(b,false));
    action(buttons,"Стоп",stop);
  }
  from.onchange=()=>{fill(to,pairs.filter(r=>compatible(selected(from),r)));draw();};
  to.onchange=draw;
  fill(from,pairs);
  from.value=pairs.find(r=>compatible(r,pairs[0])).id;
  fill(to,pairs.filter(r=>compatible(selected(from),r)));draw();
}
