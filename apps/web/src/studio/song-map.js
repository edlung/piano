import {phrasingOptions} from "./phrase-alternatives.js";
import {boundaries,mappedParts,splitRanges,adjacentCopies} from "./phrase-boundaries.js";
import {action,node,rangeName} from "./elements.js";
import {sameTheme} from "./song-form.js";
import {colors,density} from "./arranger-style.js";
import {rememberHands} from "./piano-book.js";

const group=p=>node("div",p,"","pianoButtons");
export function songMap(parent,parts,session,count,select,at,changed,listen,train=null){
  const inferred=parts.slice();
  session.sections23=boundaries(session.sections23,count);
  const sync=()=>parts.splice(0,parts.length,...mappedParts(inferred,session.sections23));
  sync();
  const past=[];
  const section=node("section",parent,"","themeMap");
  const heading=node("div",section,"","partHeader");
  node("strong",heading,"Карта песни");
  const note=node("small",heading);
  const list=node("div",section,"","themeRow");
  list.setAttribute("aria-label","Части песни");
  const quick=group(section);
  for(const length of [2,4,8])action(quick,length+(length===8?" тактов":" такта"),()=>{
    select(session.first,Math.min(count-1,session.first+length-1));
  });
  const undo=action(quick,"Отменить изменение границ",async()=>{
    if(!past.length)return;
    nextLesson.replaceChildren();
    const prior=past.pop();session.sections23=prior.map;
    sync();reset();selected="";rebuild();select(prior.first,prior.last);
    undo.disabled=!past.length;
    if(!await changed())note.textContent="Сохраните карту в файл.";
  });
  undo.disabled=true;
  function commit(groups,offset){
    const next=splitRanges(session.sections23,groups,offset,count);
    if(!next){note.textContent="Проверьте диапазон. В карте доступно до 128 частей.";return false;}
    past.push({map:session.sections23,first:session.first,last:session.last});
    if(past.length>30)past.shift();
    session.sections23=next;
    undo.disabled=false;selected="";sync();reset();rebuild();
    return true;
  }
  const nextLesson=group(section);
  const offer=edge=>{
    nextLesson.replaceChildren();
    if(train)action(nextLesson,"Отработать переход "+(edge+1)+" → "+(edge+2),()=>train(edge,edge+1),"primaryButton");
  };
  const boundary=group(section);
  function border(){
    boundary.replaceChildren();
    const {first,last}=session;
    const ranges=parts;
    const right=ranges.find(p=>p.first===last+1);
    if(!right||!ranges.some(p=>p.first===first&&p.last===last))return;
    const hear=action(boundary,"Слушать границу · "+(last+1)+"–"+(last+2),()=>listen(hear,last,last+1));
    const copies=adjacentCopies(ranges,first,last);
    const options=node("details",boundary,"","phraseChoice");
    node("summary",options,"Сравнить варианты стыка");
    const actions=group(options);
    for(const d of [-1,0,1]){
      const edge=last+d;
      if(edge<first||edge>=right.last)continue;
      const listenHere=action(actions,"Слушать "+(edge+1)+" → "+(edge+2),()=>listen(listenHere,edge,edge+1));
    }
    const targets=/** @type {HTMLSelectElement} */(node("select",node("label",options,"Перенос границы")));
    targets.add(new Option("Только здесь",""));
    for(const p of copies)targets.add(new Option("Также "+rangeName(p.first,p.last).toLowerCase()+(p.ending?" · другое окончание":""),String(p.first)));
    targets.parentElement.hidden=!copies.length;
    const other=()=>copies.find(p=>String(p.first)===targets.value);
    const preview=node("div",options,"","pianoButtons");
    const decision=node("small",options);
    const updateOptions=phrasingOptions(options,first,last,right.last,other,listen,move);
    if(updateOptions){
      const state=node("small",options,"Сравните исходное звучание и два акцента. Карта изменится после выбора.");
      options.prepend(options.querySelector("summary"),state);
    }
    targets.onchange=()=>{
      updateOptions?.();
      preview.replaceChildren();
      const copy=other();
      if(!copy){decision.textContent="Изменится только выбранный стык.";return;}
      const edge=copy.first+last-first;
      decision.textContent="Сдвиг изменит обе пары фраз. Ноты и ручные правки сохранятся.";
      for(const n of [edge-1,edge,edge+1])if(n>=copy.first&&n<copy.last){
        const b=action(preview,"Повтор · "+(n+1)+" → "+(n+2),()=>listen(b,n,n+1));
      }
    };
    async function move(at){
      if(at===last){
        offer(at);note.textContent="Граница сохранена · "+(at+1)+" → "+(at+2);
        nextLesson.querySelector("button")?.focus();return;
      }
        const pair={first,last:right.last};
        if(first!==session.first||last!==session.last)return;
        const copy=other();
        if(copy&&!adjacentCopies(parts,first,last).some(p=>p.first===copy.first&&p.last===copy.last)){
          note.textContent="Выберите стык заново.";return;
        }
        if(!commit(copy?[pair,copy]:[pair],at-first+1))return;
        select(first,at);
        if(!await changed())note.textContent="Сохраните новые границы в файл.";
        else offer(at);
    }
    for(const shift of [-1,1]){
      const at=last+shift;
      const button=action(boundary,shift<0?"Граница −1 такт":"Граница +1 такт",()=>move(at));
      button.disabled=at<first||at>=right.last;
    }
  }
  const split=node("details",section,"","splitTheme");
  node("summary",split,"Разделить часть");
  const input=/** @type {HTMLInputElement} */(node("input",node("label",split,"Первый такт второй части")));
  input.type="number";input.step="1";
  const copy=node("label",split);
  const check=/** @type {HTMLInputElement} */(node("input",copy));
  check.type="checkbox";node("span",copy,"Перенести границу на повторы");
  const noteSplit=node("small",split);noteSplit.setAttribute("role","status");noteSplit.setAttribute("role","status");
  const apply=action(split,"Подтвердить границы",async()=>{
    const {first,last}=session;
    const index=input.valueAsNumber-1;
    if(!Number.isInteger(index)||index<=first||index>last){noteSplit.textContent="Укажите такт внутри части.";return;}
    const groups=[{first,last},...(check.checked?sameTheme(parts,first,last):[])];
    if(!commit(groups,index-first))return;
    select(first,index-1);
    noteSplit.textContent="Сохранение…";
    const stored=await changed();
    noteSplit.textContent=stored?"Разделено частей · "+groups.length+" · сохранено на устройстве":
      "Не удалось записать границы. Сохраните проект в файл.";
  });
  let selected="";
  const points=group(section);
  action(points,"Начало здесь",()=>{
    const i=at();select(i,Math.max(i,session.last),true);
  });
  action(points,"Конец здесь",()=>{
    const i=at();select(Math.min(i,session.first),i,true);
  });
  const mark=node("div",section,"","saveTheme");
  const tag=/** @type {HTMLInputElement} */(node("input",mark));
  tag.placeholder="Название фразы";tag.maxLength=52;
  tag.setAttribute("aria-label","Название выбранной фразы");
  let editing=null;
  const save=action(mark,"Сохранить фразу",()=>{
    const {first,last}=session;
    const title=tag.value.trim()||rangeName(first,last);
    session.tags=[...session.tags.filter(t=>t!==editing&&(t.first!==first||t.last!==last)),{first,last,title}].slice(-100);
    editing=null;tag.value="";save.textContent="Сохранить фразу";
    rebuild();changed();
  });
  const cancel=action(mark,"Снять метку",()=>{
    if(!editing)return;
    session.tags=session.tags.filter(t=>t!==editing);
    reset();rebuild();changed();
  });
  function reset(){
    tag.value="";editing=null;save.textContent="Сохранить фразу";cancel.hidden=true;
  }
  function update(){
    for(const b of list.querySelectorAll("button"))b.setAttribute("aria-pressed",String(
      Number(b.dataset.from)===session.first&&Number(b.dataset.to)===session.last));
    note.textContent=rangeName(session.first,session.last);
    cancel.hidden=!editing;
    const id=session.first+"/"+session.last;
    if(selected!==id){
      border();selected=id;check.checked=false;noteSplit.textContent="";
      split.hidden=apply.disabled=session.last<=session.first;
      input.min=String(session.first+2);input.max=String(session.last+1);
      input.value=String(1+Math.ceil((session.first+session.last)/2));
      const copies=sameTheme(parts,session.first,session.last);
      copy.hidden=!copies.length;
      if(copies.length)noteSplit.textContent="Повторы · "+copies.map(p=>rangeName(p.first,p.last)).join(", ");
    }
  }
  function rebuild(){
    list.replaceChildren();
    for(const part of [...session.tags,...parts]){
      const mine=!!part.title;
      const label=mine?part.title:part.manual?"Моя граница · "+part.label:part.hook?"Припев? · "+part.label:part.label;
      const b=action(list,label,()=>{
        reset();
        if(mine){tag.value=part.title;editing=part;save.textContent="Обновить фразу";}
        select(part.first,part.last);update();
      },mine||part.manual?"userPart":part.theme?"repeatedPart":"");
      b.dataset.from=String(part.first);b.dataset.to=String(part.last);
      if(!part.manual&&(mine||part.theme))node("small",b,rangeName(part.first,part.last));
      if(!mine&&part.theme&&!part.manual){
        if(part.occurrence){
          node("small",b,part.exact?"Точный повтор":"Похожая тема");
          if(!part.exact&&part.common)node("mark",b,"Общее начало · "+rangeName(part.first,part.first+part.common-1));
        }
        if(part.ending)node("small",b,"Разные окончания · проверьте такт "+(part.last+1));
        else if(part.last-part.first>=5||part.confidence<.87)
          node("small",b,part.confidence<.87?"Проверьте границы":"Возможны две темы · уточните границу");
      }
    }
    update();
  }
  rebuild();
  node("small",section,"Метки со знаком вопроса основаны на повторах. Укажите границы на слух или передвиньте ползунок.");
  return update;
}

export function settings(parent,session,select,change,save){
  const panel=node("details",parent,"","handSettings");
  node("summary",panel,"Сопровождение и темп");
  const grid=node("div",panel,"","pianoFields");
  const {config}=session;
  const styles=Object.keys(colors);
  const style=select(grid,"Рисунок левой руки",Object.values(colors),styles.indexOf(config.style));
  const left=select(grid,"Размах левой руки",Array.from({length:8},(_,i)=>(i+5)+" полут."),config.left-5);
  const amount=select(grid,"Плотность",density,config.density);
  const tempo=select(grid,"Стартовый темп",Array.from({length:17},(_,i)=>(40+i*5)+" %"),Math.round((config.tempo-40)/5));
  const status=node("small",panel);
  function rebuild(){
    rememberHands(session);change();
  }
  style.onchange=()=>{config.style=styles[style.selectedIndex];config.styles=[];rebuild();};
  left.onchange=()=>{config.left=left.selectedIndex+5;rebuild();};
  amount.onchange=()=>{config.density=amount.selectedIndex;rebuild();};
  tempo.onchange=()=>{config.tempo=40+tempo.selectedIndex*5;rememberHands(session);save();};
  const part=select(grid,"Для выбранных тактов",Object.values(colors),3);
  const buttons=group(panel);
  action(buttons,"Применить к фразе",()=>{
    const {first,last}=session;
    config.styles=[...config.styles,{first,last,style:styles[part.selectedIndex]}].slice(-64);
    status.textContent=rangeName(first,last)+" · "+colors[styles[part.selectedIndex]];
    rebuild();
  });
  action(buttons,"Везде один рисунок",()=>{config.styles=[];status.textContent="Рисунок применён ко всей песне.";rebuild();});
  node("small",panel,"Правые ноты сохраняются при смене сопровождения. У каждого рисунка своя история правок.");
  return ()=>{tempo.selectedIndex=Math.round((config.tempo-40)/5);};
}
