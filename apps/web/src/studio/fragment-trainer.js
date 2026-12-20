// The sheet reads the same frozen programme used by My Day. Keep attempts
// independent from full recital history, including after a reload or rollback.
import {exerciseSettings,entryActions,failedEntry,focusAction,cues} from "./flow-practice.js";
import {recovery} from "./flow-report.js";
import {restorePart,span,together} from "./continuity.js";
import {connectionPanel} from "./connection-panel.js";
import {scope} from "./import-cache.js";
import {pieceKey,reference} from "./programme-events.js";
import {tag,mergeFragments,forItem,makeEvent,positionOf,achieved,nextPart,streak,dayHere} from "./fragment-events.js";
import {transitions,advice,passed} from "./fragment-joins.js";
import {sections,sectionScore} from "./keyboard-route.js";
import {layout,playable} from "./stage-keys.js";
import {node,action,rangeName,hands} from "./elements.js";
import {pitchName} from "../piano-utils.js";
import {addDays} from "./review-calendar.js";
import {compareBars} from "./stage-pair.js";

export function keyboardJourney(parent,item,app,tools,opened){
  const {score}=item,owner=scope(),key=pieceKey(reference(item));
  const fold=node("details",parent,"","keyboardJourney");
  node("summary",fold,"Пройти по частям");
  const valid=()=>fold.isConnected&&scope()===owner;
  const panel=node("div",fold,"","sectionRoute");
  const status=node("small",fold,"","partNotice");
  status.setAttribute("role","status");
  let route,joins,busy=false,rows=[];
  const feedback=opened?.id===key?opened:null;
  const goal=score.tempo;
  function problem(){
    busy=false;status.textContent="Место не сохранено. Проверьте память и повторите действие.";
    status.scrollIntoView({block:"nearest"});
  }
  async function commit(event){
    if(!valid()||busy)return false;
    busy=true;
    if(!await tools.write(event)){problem();return false;}
    rows=mergeFragments(rows,[event]);busy=false;
    return valid();
  }
  function draw(){
    if(!valid())return;
    panel.replaceChildren();
    const state=positionOf(rows,route,goal);
    const {index,tempo,hold,marks}=state,part=route[index];
    const clip=sectionScore(score,part,tempo);
    const mark=marks[index],all=state.done===route.length;
    const selected=route.filter(p=>achieved(rows,p,tempo).target).length;
    const last=restorePart(score,route,joins,state.last);
    const change=async(i,t,lock=hold,option=route[i])=>{
      if(await commit(makeEvent(item,rows,option,option.mode||"move",i,t,lock)))draw();
    };
    async function run(which=part,repetitions=1,drill=false,localOnly=false,help=false){
      if(!valid()||busy||!speed.reportValidity()||state.conflicts.length)return;
      const pace=speed.valueAsNumber;
      if(which.mode==="flow")which=exerciseSettings(which,feedback?.which??last??part,help);
      const exercise=sectionScore(score,which,pace);
      if(which.mode==="flow"){
        exercise.guide=!!(which.guide&cues.pulse);
        exercise.motion=!!(which.guide&cues.motion);
        exercise.sound=!!(which.guide&cues.sound);
        exercise.reading=!!(which.guide&cues.notes);
        help=!!(which.guide&11);
        if(!help)exercise.partner=null;
      }
      if(!playable(exercise,app)){status.textContent="Для этого упражнения нужен MIDI.";return;}
      status.replaceChildren();
      const source=drill?(feedback?.origin??feedback?.which??part):which;
      if(!localOnly&&!await commit(makeEvent(item,rows,source,source.mode||"move",index,pace,hold))){
        if(valid()){
          status.textContent+=" Можно сыграть без записи позиции и результата.";
          fold.closest(".concertBody")?.querySelector(".retryConcert")?.remove();
          action(status,"Повторить запуск",()=>run(which,repetitions,drill,false,help));
          action(status,"Сыграть без сохранения",()=>run(which,repetitions,drill,true));
        }
        return;
      }
      if(help&&which.mode!=="flow")exercise.reading=true;
      const play=n=>{
        const name=item.title+" · "+rangeName(which.first,which.last)+" · "+hands[which.hand]+
          (drill?" · повтор "+n+" из "+repetitions:which.bridge?" · стык":which.mode==="flow"?" · играть дальше":which.mode?" · фраза":"")+
          (localOnly?" · без сохранения":" · без полного зачёта");
        let sample;
        tools.practice(exercise,name,async result=>{
          if(scope()!==owner)return;
          if(drill&&n<repetitions&&result.complete&&result.hits){play(n+1);return;}
          const ok=passed(result);
          const details={id:key,which,result,sample,tempo:pace,drill,origin:source,localOnly};
          if(localOnly||drill||["stopped","silent"].includes(result.status)){
            tools.restore(details);return;
          }
          const kind=which.mode==="flow"?(ok?"flowWin":"flowMiss"):which.mode==="chain"?(ok?"chainWin":"chainMiss"):ok?"win":"miss";
          const recorded=kind==="flowMiss"?failedEntry(score,which,result):which;
          const e=makeEvent(item,rows,recorded,kind,index,pace,hold);
          if(ok&&!which.bridge&&!which.mode)e.index=nextPart(route,rows.concat(e),index,goal,pace);
          const written=await tools.write(e);
          tools.restore({...details,unsaved:written?null:e});
        },take=>{sample=take;});
      };
      if(help)tools.protect(item,which.first,which.last,()=>play(1));
      else play(1);
    }
    node("strong",panel,"Разобрано по частям · "+state.done+" из "+route.length);
    const summary=node("div",panel,"","partMarks");
    node("small",summary,"На "+goal+" % · "+state.target+" из "+route.length);
    node("small",summary,"В другой день · "+state.confirmed+" из "+route.length);
    const meter=node("progress",panel);
    meter.max=route.length;meter.value=state.target;
    meter.setAttribute("aria-label","Фрагменты в целевом темпе");
    if(marks.some(m=>m.legacy))node("small",panel,"Сохранено из 2.4. Темп прежних фрагментов не подтверждён.");
    if(state.conflicts.length){
      node("small",panel,"На устройствах выбраны разные места. Все достижения сохранены. Откуда продолжить?");
      for(const p of state.conflicts){
        const option=restorePart(score,route,joins,p)??route[p.index];
        const type=option.bridge?"Переход":option.mode==="flow"?"Играть дальше":option.mode?"Фраза":"Фрагмент";
        action(panel,type+" · "+rangeName(option.first,option.last)+" · "+hands[option.hand]+" · "+p.tempo+" %",()=>change(p.index,p.tempo,p.hold,option));
      }
      return;
    }
    if(feedback?.result){
      const {result,which,sample,unsaved}=feedback;
      const note=node("section",panel,"","partVerdict");
      note.tabIndex=-1;note.setAttribute("role","status");
      node("small",note,rangeName(which.first,which.last)+" · "+hands[which.hand]+" · "+feedback.tempo+" %");
      node("p",note,feedback.localOnly?"Локальная игра завершена. Позиция и итог не сохранены.":advice(result));
      entryActions(note,feedback,{score,parts:route,joins,part,run,canPlay:p=>playable(p,app),whole:()=>tools.whole(item,"parts")});
      if(result.flow){
        const brief=result.flow.hand==="both"?"Продолжайте в темпе. Вход в такте "+(result.flow.bar+1)+".":
          hands[result.flow.hand]+" рука · вернитесь в такте "+(result.flow.bar+1)+".";
        node("small",note,brief,"flowReport");
        const detail=node("details",note);
        node("summary",detail,"Разбор ритма");
        node("small",detail,result.flow.text);
        const target=recovery(score,result.flow.bar,which.hand==="both"?result.flow.hand:which.hand,result.flow.back);
        if(target&&playable(target,app))detail.before(action(note,"Играть дальше · такт "+(result.flow.bar+1),()=>run({...target,
          returnTo:which.returnTo,guide:which.guide}),"primaryButton"));
      }
      if(feedback.drill)action(note,"Вернуться к упражнению",()=>run(feedback.origin??part),"primaryButton");
      if(unsaved){
        fold.closest(".concertBody")?.querySelector(".retryConcert")?.remove();
        node("small",note,"Итог остался на этом экране.");
        action(note,"Повторить сохранение",async()=>{
          if(await commit(unsaved)){feedback.unsaved=null;status.textContent="Итог сохранён.";draw();}
        },"primaryButton saveEntry");
      }
      if(!passed(result)&&result.status!=="stopped"&&result.status!=="silent"){
        const retry=()=>run(feedback.drill?feedback.origin??part:which);
        action(note,which.bridge?"Повторить переход":"Повторить фрагмент",retry,"primaryButton");
        const more=node("details",note);
        node("summary",more,"Короткий повтор");
        const bar=result.issues[0]?.bar??which.first;
        const local=tools.barClip(score,which,bar);
        if(local){
          node("small",more,"С отсчётом, без зачёта. После повтора вернётесь к фрагменту.");
          for(const n of [1,2,3])action(more,"Такт "+(bar+1)+" · "+n+" "+(n===1?"раз":"раза"),()=>run(local,n,true));
        }else node("small",more,"Для этого места повторите переход целиком.");
      }
      if(sample?.played?.length&&!which.bridge&&!which.partner&&feedback.tempo===goal&&!score.reading){
        const compare=node("details",note);
        node("summary",compare,"Сравнить исполнение");
        node("small",compare,"До проверки прослушивание будет учтено как подсказка.");
        compareBars(compare,{ref:reference(item),...result,title:item.title},sample,tools.listen,
          (bar,start,source)=>tools.protect(item,source?.first??bar,source?.last??bar,start),
          bar=>{const c=tools.barClip(score,which,bar);if(c)void run(c,1,true);});
      }
    }
    const choice=/** @type {HTMLSelectElement} */(node("select",node("label",panel,"Фрагмент")));
    for(const [i,p] of route.entries())choice.add(new Option((marks[i].target?"✓ ":marks[i].done?"◐ ":"")+
      rangeName(p.first,p.last)+" · "+hands[p.hand],String(i)));
    choice.value=String(index);choice.onchange=()=>change(Number(choice.value),tempo);
    const speed=/** @type {HTMLInputElement} */(node("input",node("label",panel,"Темп, %")));
    speed.type="number";speed.min="40";speed.max="120";speed.value=String(tempo);speed.required=true;
    speed.onchange=()=>{if(speed.reportValidity())void change(index,speed.valueAsNumber,hold,last??part);};
    if(mark.best)node("small",panel,"Лучший точный темп · "+mark.best+" %");
    if(clip.crosses)node("small",panel,"На границе есть удержание или педаль. Проверьте стык отдельно.");
    if(!part.ready)node("small",panel,rangeName(part.first,part.last)+" · для этого диапазона нужен MIDI.");
    else{
      const {starts,keys}=layout(clip);
      const ranges=starts??keys.map(k=>(k+1)*12);
      node("small",panel,"Ряды · "+ranges.map(n=>pitchName(n)+"–"+pitchName(n+11)).join(" и "));
    }
    const current=streak(rows,part,tempo);
    const ready=selected===route.length;
    const pending=joins.find(link=>!achieved(rows,link,tempo).target&&
      (link.ready||app.desk.kit.connected));
    const nextSpeed=Math.min(goal,tempo+5);
    if(last&&(last.bridge||last.mode)){
      const label=last.bridge?"Продолжить переход":last.mode==="chain"?"Продолжить фразу":"Играть дальше";
      action(panel,label+" · "+rangeName(last.first,last.last)+" · "+hands[last.hand],()=>run(last),"primaryButton").disabled=!playable(sectionScore(score,last,tempo),app);
    }
    if(!last&&ready&&pending)action(panel,"Соединить такты "+(pending.first+1)+"–"+(pending.last+1)+" · "+hands[pending.hand],
      ()=>run(pending),"primaryButton");
    const previous=feedback?.which;
    if(!hold&&tempo<goal&&!ready&&previous&&!previous.bridge&&!feedback.drill&&feedback.tempo===tempo&&
       passed(feedback.result)&&streak(rows,previous,tempo)==="win"){
      const i=route.findIndex(p=>p.first===previous.first&&p.last===previous.last&&p.hand===previous.hand);
      if(i>=0&&i!==index)action(panel,"Повторить с такта "+(previous.first+1)+" на "+nextSpeed+" %",()=>change(i,nextSpeed));
    }
    if(!hold&&tempo<goal&&(ready||current==="win"))
      action(panel,"Попробовать "+nextSpeed+" %",()=>change(ready?0:index,nextSpeed),ready&&!pending?"primaryButton":"");
    if(current==="miss"&&tempo>40)action(panel,"Облегчить до "+Math.max(40,tempo-10)+" %",()=>change(index,Math.max(40,tempo-10)));
    const launch=action(panel,(ready?"Повторить":"Продолжить с")+" такта "+(part.first+1),()=>run(),ready?"":"primaryButton");
    if(ready)launch.textContent="Повторить с такта "+(part.first+1);
    launch.disabled=!playable(clip,app);
    if(mark.done&&!ready&&state.target!==route.length)node("small",panel,"Отметка ◐ означает разбор в другом темпе.");
    action(panel,hold?"Предлагать повышение темпа":"Закрепить этот темп",()=>change(index,tempo,!hold,last??part));
    if(joins.length){
      const complete=new Set(joins.map(j=>j.last));
      for(const j of joins)if(!achieved(rows,j,tempo).target)complete.delete(j.last);
      const total=new Set(joins.map(j=>j.last)).size;
      const box=node("details",panel,"","joinList");
      node("summary",box,(complete.size===total?"Переходы проверены на экране":"Переходы")+" · "+complete.size+" из "+total+" · "+tempo+" %");
      box.open=!!feedback?.which?.bridge;
      for(const link of joins){
        const mark=achieved(rows,link,tempo);
        const label=(mark.target?"✓ ":"")+rangeName(link.first,link.last)+" · "+hands[link.hand];
        const ok=link.ready||app.desk.kit.connected;
        node("small",box,link.cue+(ok?"":". Здесь нужен MIDI"));
        action(box,label,()=>run(link)).disabled=!ok;
      }
    }
    const full=playable(score,app);
    connectionPanel(panel,{item,app,tools,route,joins,rows,tempo,part,index,last,hold,feedback,run,commit,draw,ready});
    if(state.target===route.length&&tools.checked(item,rows.filter(e=>e.kind==="win"&&!e.bridge&&e.tempo===goal).at(-1)?.at)){
      action(panel,"Начать новую проверку",async()=>{
        if(await commit(makeEvent(item,rows,part,"renew",index,goal))){
          status.textContent="Сыграйте фрагмент точно в целевом темпе, чтобы открыть новый срок.";
          draw();
        }
      });
    }
    if(all||app.desk.kit.connected||rows.some(e=>e.bridge&&e.kind==="win"&&e.hand==="both"&&e.tempo===goal)){
      const whole=node("div",panel,"","nextRecital");
      node("small",whole,full?"Полное исполнение проверяется отдельно.":"Для полной пьесы подключите MIDI. Фрагменты доступны здесь.");
      if(full)action(whole,"Сыграть пьесу целиком",()=>tools.whole(item,"parts"),"primaryButton");
      const book=rows.filter(e=>e.kind==="book").at(-1);
      const scheduled=book&&!tools.checked(item,book.at);
      if(scheduled)node("small",whole,"Полный прогон · "+book.when);
      const date=/** @type {HTMLInputElement} */(node("input",node("label",whole,"День полного прогона")));
      date.type="date";date.min=dayHere();date.value=scheduled?book.when:addDays(dayHere(),1);
      action(whole,scheduled?"Изменить день":"Назначить день",async()=>{
        if(date.value&&date.reportValidity()&&await commit(makeEvent(item,rows,part,"book",index,tempo,hold,date.value)))draw();
      });
    }
    node("small",panel,tools.hint(),"fragmentSync");
    if(opened?.fromDay)action(panel,"Вернуться к занятию",tools.home);
    focusAction(panel);
    if(opened?.launch&&opened.id===key){
      opened.launch=false;
      if(opened.full&&full)tools.whole(item,"parts");
      else if(opened.bar!=null){
        const both=recovery(score,opened.bar,opened.hand??"both",opened.backBar);
        const exercise=both&&(both.ready||app.desk.kit.connected)?both:
          ["right","left"].map(hand=>recovery(score,opened.bar,hand,opened.backBar)).find(p=>p?.ready);
        if(exercise)void run({...exercise,returnTo:{mode:"whole",hand:"both",first:0,last:0}});
        else status.textContent="Для возврата подключите MIDI.";
      }else if(opened.exercise){
        const {range}=opened;
        const extra=range?.mode?span(score,range.first,range.last,range.hand,range.mode):null;
        if(extra)Object.assign(extra,{anchor:range.anchor,returnTo:range.returnTo,guide:range.guide});
        const suggested=[...route,...joins,...together(score,joins),extra].find(p=>p&&tag(p)===opened.exercise);
        if(!suggested){status.textContent="Позиция изменилась. Выберите фрагмент.";return;}
        speed.value=String(opened.tempo);
        void run(suggested);
      }else if(!ready||opened.manual)void run();
      else panel.querySelector("button")?.focus();
    }else if(feedback){
      const verdict=panel.querySelector(".partVerdict");
      if(verdict instanceof HTMLElement){verdict.focus({preventScroll:true});verdict.scrollIntoView({block:"center"});}
      else panel.querySelector("button")?.focus();
    }
  }
  fold.ontoggle=()=>{
    if(!fold.open||route||!valid())return;
    route=sections(score);if(!route.length)return;
    joins=transitions(score,route);rows=forItem(tools.get().fragments,item);
    draw();
  };
  if(feedback)fold.open=true;
}
