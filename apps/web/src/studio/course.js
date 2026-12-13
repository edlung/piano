import {createTimeMap} from "../musical-time.js";
import {writeArrangementMidi} from "../midi-writer.js";
import {action,node} from "./elements.js";
import {scope} from "./import-cache.js";
import {learner,completed,nextLesson,updateLearner,pieces,styles,syncLearner} from "./learner.js";
import {preview} from "./listen.js";

const titles=["Первая нота","Три пальца","Пять ступеней","Левая рука","Две руки","Мелодия","Чувство ритма","Пьеса целиком"];
const tips=[
  "Найдите пару чёрных клавиш в центре. Белая сразу слева от пары — до. Нажмите её большим пальцем правой руки. Можно касаться клавиш на экране.",
  "Сыграйте до, ре, ми и вернитесь к до. Большой палец — 1, указательный — 2, средний — 3.",
  "Положите пять пальцев на соседние белые клавиши. Поднимитесь от до до соль и вернитесь.",
  "Перенесите левую руку на октаву ниже. До берите мизинцем, соль — большим пальцем.",
  "Сыграйте две подсвеченные клавиши одновременно. Оставьте кисти свободными.",
  "Выучите первые четыре такта правой рукой. Сначала послушайте, затем повторите по подсказкам.",
  "Сыграйте эту же мелодию после четырёх ударов отсчёта. Продолжайте даже после ошибки.",
  "Соедините две фразы и добавьте бас в начале каждого такта. После отсчёта держите пульс до конца."
];
// Eight bars in C, in a five-finger position. Degrees 1–5 double as fingering.
// Hyphens extend a key. Offbeats in the jazz variation use a 2:1 swing.
const scores={
  classic:["1235","432-","3453","2---","5432","1345","3232","1---"],
  pop:["135-","5532","441-","532-","135-","5532","4323","1---"],
  jazz:["1353","4-32","235-","2-5-","3531","4-32","3232","1---"],
};
const keys=[0,2,4,5,7];
export function courseExercise(profile,index) {
  const {style,level}=profile;
  const notes=[];
  const bpm=({new:55,return:70,regular:85})[level];
  function add(hand,digit,beat,length) {
    const left=hand==="left";
    notes.push({pitch:(left?48:60)+keys[digit-1],hand,startBeat:beat,
      durationBeats:Math.max(.15,length-.08),velocity:left?61:beat%4===0?87:76,finger:left?6-digit:digit});
  }
  function phrase(pattern,hand,step=1) {
    const when=i=>i*step+(style==="jazz" && index>=6 && hand==="right" && i%2?1/3:0);
    for(let i=0;i<pattern.length;i++) {
      if(pattern[i]==="-") continue;
      let j=i+1;
      while(pattern[j]==="-") j++;
      add(hand,Number(pattern[i]),when(i),when(j)-when(i));
    }
  }
  if(index<=3) phrase(["1","12321","123454321"][index-1],"right");
  if(index===4) phrase("13531","left");
  if(index===5) {phrase("1351","right",2);phrase("1511","left",2);}
  if(index>=6) phrase(scores[style].slice(0,index===8?8:4).join(""),"right");
  if(index===8) phrase("15451451","left",4);
  notes.sort((a,b)=>a.startBeat-b.startBeat || a.pitch-b.pitch);
  return {notes,bpm,index,style,kind:"course-"+style+"-"+index,
    title:index===8?pieces[style]:titles[index-1],mode:index>=7?"practice":"wait",
    side:index===4?"left":index===5 || index===8?"both":"right"};
}

export function courseReason(exercise,result,minimum) {
  const data=result.insight;
  if(!data || data.mode!==exercise.mode || data.hand!==exercise.side || result.expected!==exercise.notes.length ||
    result.hits+result.misses!==result.expected) return "Пройдите шаг целиком в заданной партии и режиме.";
  if(result.extras>0)return "Лишних нажатий · "+result.extras+". Повторите без лишних нот.";
  if((exercise.mode==="wait" && result.misses) || !(result.accuracy>=85)) {
    return "Пропущено нот · "+result.misses+". "+(exercise.mode==="wait"?"Сыграйте каждую ноту по подсказке.":"Для зачёта нужна точность от 85 %.");
  }
  if(exercise.mode==="wait")return "";
  if(!(minimum>=80))return "Минимальный темп "+(minimum??0)+" %. Удерживайте от 80 % весь проход.";
  if(!Number.isFinite(data.rhythm) || data.rhythm<60) {
    const mark=Number.isFinite(data.rhythm)?data.rhythm+" %":"без оценки";
    return (result.misses?"":"Все ноты верны. ")+"Ритм "+mark+", нужно от 60 %. Повторите с метрономом.";
  }
  return "";
}
export function qualifies(exercise,result,minimum) {
  return !courseReason(exercise,result,minimum);
}

function file(ex) {
  return writeArrangementMidi({tempoEvents:[{beat:0,bpm:ex.bpm}]},{
    rightHand:ex.notes.filter(n=>n.hand==="right"),leftHand:ex.notes.filter(n=>n.hand==="left"),
  });
}

export function starterCourse(app) {
  const {doc,elements,state}=app;
  const button=action(elements.resultCard,"",()=>{},"courseContinue");
  elements.resultCard.querySelector(".resultStudy").before(button);
  const bridge=action(elements.resultCard,"Выбрать свою пьесу",()=>app.open("bridge"),"courseBridge");
  button.after(bridge);
  bridge.hidden=button.hidden=true;
  let active=null,report=null;
  function hide() {bridge.hidden=button.hidden=true;button.classList.remove("lessonContinue");}
  function clear() {active=null;report=null;hide();}
  function begin(ex) {
    active={ex,owner:scope(),id:doc.documentId,version:doc.version};
  }
  function valid() {
    return active && active.owner===scope() && active.id===doc.documentId && active.version===doc.version &&
      active.ex.kind===doc.song?.exerciseKind && active.ex.style===learner().style;
  }
  function score(result) {
    report=null;
    if(!valid()) return;
    const {ex}=active;
    const reason=courseReason(ex,result,state.attempt.minimumTempo);
    const passed=!reason;
    if(passed) {
      const id=ex.style+"-"+ex.index;
      if(!updateLearner({marks:{[id]:result.accuracy}})) app.notify("Прогресс доступен в этой вкладке. Проверьте хранилище.");
    }
    report={result,passed,ex,reason};
  }
  function result(summary) {
    hide();
    if(!valid() || !report || report.result!==summary) return;
    const {passed,ex}=report;
    const next=passed?nextLesson(learner()):ex.index;
    button.replaceChildren();
    node("small",button,passed?"Шаг "+ex.index+" пройден":report.reason);
    node("strong",button,next?(passed?"Дальше · ":"Ещё раз · ")+titles[next-1]:"Курс пройден · посмотреть итоги");
    node("span",button,"›").setAttribute("aria-hidden","true");
    button.onclick=()=>{
      if(!valid()) return app.open("course");
      if(next) void launch(courseExercise(learner(),next));
      else app.open("month");
    };
    button.classList.add("lessonContinue");
    button.hidden=false;
    bridge.hidden=!(passed && ex.index===8);
  }
  async function launch(ex) {
    if(ex.style!==learner().style) return app.open("course");
    return app.study(file(ex),ex.title,ex);
  }
  function render(panel) {
    const p=learner(),marks=completed(p);
    const owner=scope();
    let touched=false;
    if(owner!=="local") void syncLearner().then(ok=>{
      if(ok && panel.isConnected && owner===scope() && !touched && JSON.stringify(learner())!==JSON.stringify(p)) app.open("course");
    });
    panel.addEventListener("click",()=>{touched=true;},{once:true,capture:true});
    const head=node("section",panel,"","studioBlock academyLead");
    node("small",head,styles[p.style]+" · "+marks.filter(Boolean).length+" из 8 шагов","academyKicker");
    node("h3",head,"С нуля до пьесы «"+pieces[p.style]+"»");
    const path=node("div",head,"","coursePath");
    const card=node("section",panel,"","studioBlock courseLesson");
    let player;
    function show(i) {
      player?.stop();
      const ex=courseExercise(p,i);
      card.replaceChildren();
      for(const b of path.children) b.setAttribute("aria-pressed",String(Number(b.getAttribute("data-step"))===i));
      node("small",card,i+" / 8   ·   "+(i>=7?ex.bpm+" уд/мин":"Без спешки")+(marks[i-1]?"   ·   Рекорд "+marks[i-1]+" %":""),"academyKicker");
      node("h3",card,titles[i-1]);
      node("p",card,tips[i-1]);
      const notes=node("div",card,"","courseNotes");
      notes.setAttribute("aria-label","Первые ноты и пальцы");
      for(const n of ex.notes.slice(0,8)) {
        const tile=node("span",notes,"",n.hand);
        node("b",tile,["До","Ре","Ми","Фа","Соль"][keys.indexOf(n.pitch%12)]);
        node("small",tile,(n.hand==="left"?"Л":"П")+" "+n.finger);
      }
      const controls=node("div",card,"","labButtons");
      const timeMap=createTimeMap({tempoEvents:[{beat:0,bpm:ex.bpm}]});
      player=preview({...app,doc:{timeMap}},controls,"Послушать пример",()=>({notes:ex.notes,first:0,
        last:Math.max(...ex.notes.map(n=>n.startBeat+n.durationBeats))+.1}));
      action(controls,i===1?"Сыграть первую ноту":"Начать шаг "+i,()=>{player.stop();return launch(ex);},"primaryButton").dataset.startStep=String(i);
      node("small",card,i>=7?"Для зачёта нужны точность от 85 %, ритм от 60 %, скорость от 80 % и ни одной лишней ноты.":
        "Играйте по подсказкам. Для зачёта пройдите весь шаг без ошибок.");
    }
    titles.forEach((title,n)=>{
      const step=action(path,"",()=>show(n+1));
      step.dataset.step=String(n+1);
      step.classList.toggle("done",!!marks[n]);
      step.setAttribute("aria-label","Шаг "+(n+1)+" · "+title+(marks[n]?" · пройден":""));
      node("span",step,marks[n]?"✓":n+1);
    });
    show(nextLesson(p)||8);
    const nav=node("div",panel,"","labButtons");
    if(marks[7])action(nav,"Выбрать свою пьесу",()=>app.open("bridge"),"primaryButton");
    action(nav,"Мой день",()=>app.open("home"));
    action(nav,"Стиль и скорость курса",()=>app.open("profile"));
    action(nav,"Проверить устройство",()=>app.open("device"));
  }
  return {render,begin,clear,score,result,hide,launch,report:()=>valid()?report:null};
}
