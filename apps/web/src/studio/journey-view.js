import {goalCard} from "./goal-card.js";
import {recentGoal,targetFor} from "./performance-goal.js";
import {routeContext} from "./section-route.js";
import {node,action,rangeName} from "./elements.js";
import {journeys,neighbours,stages,stepRange} from "./journey-plan.js";
import {lessonPlan} from "./phrase-course.js";
import {sameTheme} from "./song-form.js";
import {assignments} from "./study-agenda.js";

function jump(target,origin){
  if(target.tagName==="DETAILS")target.open=true;
  target.tabIndex=-1;
  target.scrollIntoView({block:"start"});target.focus({preventScroll:true});
  if(origin)target.onkeydown=e=>{
    if(e.key!=="Escape"||e.target.matches("input,select"))return;
    e.preventDefault();e.stopPropagation();
    origin.focus({preventScroll:true});origin.scrollIntoView({block:"center"});
  };
}
export function journeyView({app,head,hero,save,session,intent,parts,bars,listen,choose,commit,read}){
  const count=bars.length;
  const map=head.querySelector(".themeMap");
  const repair=head.querySelector(".repairNotes");
  const sound=head.querySelector(".handSettings:not(.repairNotes)");
  const caption=node("span",hero,"","partName");
  hero.querySelector(".editionLine").after(caption);
  const nav=node("nav",hero,"","phraseNav");
  nav.setAttribute("aria-label","Работа с фразой");
  hero.querySelector(".startPhrase").after(nav);
  const mapLink=action(nav,"Карта песни",()=>jump(map,mapLink));
  const joinLink=action(nav,"По частям",()=>jump(route,joinLink));
  const shortcuts=node("div",hero,"","phraseNav");
  const music=action(shortcuts,"Звучание",()=>jump(sound,music));
  const revise=action(shortcuts,"Правка",()=>jump(repair,revise));
  save.tabIndex=-1;
  const more=action(shortcuts,"Экспорт",()=>jump(save,more));
  hero.after(map);
  const fields=head.querySelector(".rangeInputs");
  map.querySelector(".themeRow").after(fields);
  if(intent.back){
    const back=action(repair,"К исходной фразе · "+rangeName(intent.back.first,intent.back.last),()=>{
      choose(intent.back.first,intent.back.last);jump(hero,revise);
    });
    repair.querySelector("summary").after(back);
  }
  const sounds=node("div",map,"","pianoButtons");
  const tags=node("div",map,"","progressLine");
  const route=node("details",head,"","songJourney");
  map.after(route);
  route.hidden=joinLink.hidden=count<2;
  node("summary",route,"От перехода к целой песне");
  node("small",route,"Выберите часть на карте или задайте два соседних отрывка. Начните с двух тактов по обе стороны стыка.");
  const grid=node("div",route,"","pianoFields");
  const keys=["first","split","last"];
  const inputs=["Начало","Стык","Конец"].map((name,i)=>{
    const field=/** @type {HTMLInputElement} */(node("input",node("label",grid,name)));
    field.type="number";field.min="1";field.max=String(count);field.step="1";
    field.setAttribute("aria-label",["Первый такт первой части","Первый такт второй части","Последний такт второй части"][i]);
    field.oninput=()=>update();
    return field;
  });
  const note=node("small",route);note.setAttribute("role","status");
  const buttons=node("div",route,"","pianoButtons");
  const launch=action(buttons,"Начать",()=>start(current),"primaryButton");
  const reset=action(buttons,"Заново с перехода",()=>start({...current,stage:"bridge",failures:0}));
  const full=action(buttons,"Контроль всей песни",()=>start({...current,stage:"whole",failures:0}));
  const skip=action(buttons,"Следующая часть",()=>{
    const pair=context.advance(current);
    if(pair){inputs.forEach((f,i)=>{f.value=String(pair[keys[i]]+1);});update();launch.focus();}
  });
  const goal=goalCard(app,hero,session,count,commit,choose,start);
  let current,locked,score,context,stamp="",firstRun=true;
  function start(task){
    if(locked||!task||!commit())return;
    const issue=intent.issue;intent.issue=null;
    listen.stop();app.journey.start(task,read(),context.advance,intent.budget,issue);
  }
  function update(){
    const [first,split,last]=inputs.map(f=>f.valueAsNumber-1);
    const book=app.doc.provenance?.piano17;
    const {config}=session;
    const tempo=config.tempo;
    const saved=context.active;
    const completed=new Set([...(book?.courses??[]),...assignments(book,count)].filter(t=>t?.step==="done").map(t=>t.key));
    tags.replaceChildren();
    const learned=[];
    for(const part of [...session.tags,...parts]){
      if(!completed.size)break;
      if(completed.has(lessonPlan({...session,...part},read(),bars,"").key))
        learned.push(part.title??rangeName(part.first,part.last));
    }
    for(const [label,items] of [["Фразы",learned],["Переходы",saved.filter(t=>t.bridge).map(t=>t.split+" → "+(t.split+1))],
      ["Вместе",saved.filter(t=>t.joined).map(t=>rangeName(t.first,t.last))]]){
      if(items.length)node("span",tags,label+" · "+[...new Set(items)].join(", "));
    }
    const best=context.rows.filter(t=>t.bridge||t.joined).sort((a,b)=>b.tempo-a.tempo)[0];
    if(best)node("span",tags,"Лучший темп · "+best.tempo+" % · "+best.split+" → "+(best.split+1)+" · цель "+tempo+" %");
    if(saved.some(t=>t.dynamicsChanged))node("span",tags,"Ноты освоены · динамику проверьте заново.");
    if(saved.some(t=>!t.same&&!saved.some(x=>x.split===t.split&&x.same)))
      node("span",tags,"Есть изменения · проверьте затронутые части.");
    const runs=saved.reduce((s,t)=>s+(t.runs??0),0);
    if(runs)node("span",tags,"Целиком · "+runs+" при "+tempo+" %");
    const progress=recentGoal(book?.practice20,session.edition20);
    if(progress.wins.length)node("span",tags,progress.label+" · "+tempo+" %");
    if(count<2)return;
    const valid=inputs.every(f=>f.checkValidity()&&Number.isInteger(f.valueAsNumber))&&first<split&&split<=last;
    launch.disabled=full.disabled=reset.disabled=skip.disabled=locked||!valid;
    if(!valid){note.textContent="Стык должен быть после начала и не позже конца.";return;}
    current=context.make({first,split,last});
    const upcoming=context.advance(current);
    skip.disabled=locked||!upcoming;
    skip.hidden=!upcoming;
    if(upcoming)skip.textContent="Следующий стык · "+upcoming.split+" → "+(upcoming.split+1);
    const has=(a,b)=>read().notes.some(n=>n.startBeat>=bars[a].a&&n.startBeat<bars[b].b);
    const range=stepRange(current,count);
    const rest=!has(Math.max(first,split-2),split-1)||!has(split,Math.min(last,split+1));
    const changed=intent.journey&&(intent.journey.section?intent.journey.section!==current.section:intent.journey.score!==score);
    note.textContent=(changed?"Ноты изменились. Проверьте границы нового задания. ":"")+
      rangeName(first,split-1)+" → "+rangeName(split,last)+" · обе руки · "+tempo+" %"+
      (rest?" · В переходе есть пустая часть. Передвиньте стык.":"");
    launch.textContent=stages[current.stage]+" · "+rangeName(range.first,range.last);
    launch.disabled||=rest&&current.stage!=="whole";reset.disabled||=rest;
    reset.hidden=current.stage==="bridge";
    full.hidden=current.stage==="whole";
  }
  return blocked=>{
    const {first,last}=session;
    const title=session.tags.find(t=>t.first===first&&t.last===last)??session.tags.find(t=>t.first<=first&&t.last>=first);
    const part=parts.find(p=>p.first<=first&&p.last>=first);
    caption.textContent=title?.title??(part?.theme?part.label:"");
    locked=blocked;
    score=lessonPlan({...session,first:0,last:count-1},read(),bars,"").key;
    context=routeContext(session,read(),bars,app.doc.timeMap,score,journeys(app.doc.provenance?.piano17,count),parts);
    session.edition20=targetFor(session.goal20,{...session,full:context.full,tempo:session.config.tempo},count).id;
    const value=JSON.stringify([session.tags,first,last]);
    if(value!==stamp){
      const pair=(firstRun&&intent.journey)||neighbours(parts,session.tags,first,last,count);
      if(pair)inputs.forEach((f,i)=>{f.value=String(pair[keys[i]]+1);});
      stamp=value;
    }
    sounds.replaceChildren();
    const others=sameTheme(parts,first,last);
    if(others.length)for(const [i,span] of [{first,last},...others].entries()){
      const label=i?"Сравнить · "+rangeName(span.first,span.last):"Исходная фраза";
      const b=action(sounds,label,()=>listen.phrase(b,read().notes,span.first,span.last,session.config.tempo/100));
      b.setAttribute("aria-pressed","false");b.disabled=locked;
    }
    if(part?.boundary){
      const edge=part.first;
      const button=action(sounds,"Послушать границу · такт "+(edge+1),()=>listen.phrase(button,read().notes,
        Math.max(0,edge-1),Math.min(count-1,edge+1),session.config.tempo/100));
      button.disabled=locked;
    }
    sounds.hidden=!sounds.childElementCount;
    update();
    goal(context,count>1?current:null,read(),locked);
    if(intent.goal&&firstRun){
      const card=hero.querySelector(".concertGoal");card.open=true;
      requestAnimationFrame(()=>jump(card,card.querySelector("summary")));
    }
    if(firstRun){
      firstRun=false;
      if(intent.auto&&!intent.short&&intent.journey&&!launch.disabled&&
          (intent.journey.section?current.section===intent.journey.section&&
           (intent.journey.stage!=="whole"||current.full===intent.journey.full):current.score===intent.journey.score)){
        queueMicrotask(()=>{if(head.isConnected&&!launch.disabled)start(intent.journey?.stage==="whole"?{...current,stage:"whole"}:current);});
      }else if(intent.journey||intent.repair!=null)requestAnimationFrame(()=>{
        if(head.isConnected)jump(intent.journey?route:repair,intent.journey?joinLink:revise);
      });
    }
  };
}
