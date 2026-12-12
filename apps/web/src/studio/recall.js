import {renderResume} from "./resume-line.js";
import {action,hands,node,rangeName} from "./elements.js";
import {savePosition,returnToScore} from "./return-to-score.js";
import {renderMemory} from "./recall-view.js";

import {stages,cueGroups,cueShown,recallPassed} from "./recall-cues.js";

export function recallController(app) {
  const {doc,elements,state}=app;
  let current=null,selection=null,errors=0,help=null;
  const strip=node("div",elements.rollArea,"","recallStrip");
  const status=node("strong",strip);
  status.setAttribute("role","status");
  const hint=action(strip,"Подсказка",assist);
  action(strip,"К пьесе",restore);
  const card=elements.resultCard;
  const recap=node("div",card,"","recallRecap");
  card.querySelector(".resultStudy").before(recap);
  const outcome=node("small",recap);
  const next=action(recap,"",()=>advance(),"recallNext");
  action(recap,"К пьесе",restore);
  function clear() {
    if(current) state.passCountIn=undefined;
    current=null;help=null;errors=0;strip.hidden=recap.hidden=true;
    document.body.classList.remove("recalling","independentPlay");
  }
  clear();
  function valid() {
    return current && current.origin.song===doc.song && current.version===doc.version &&
      elements.modeSelect.value==="practice" && elements.handModeSelect.value===current.hand;
  }
  function choose(opts) {
    selection=opts;
    app.open("memory");
    selection=null;
  }
  function render(panel) {
    if(!selection) renderResume(panel,app,"memory");
    renderMemory(panel,app,selection??(valid()?current:null),begin);
  }
  function begin(options) {
    const {first,last,hand,stage,tempo,leadIn=true,autoHelp=true}=options;
    const notes=doc.onsetsIn(doc.beatAtBarIndex(first),Math.min(doc.endBeat(),doc.beatAtBarIndex(last+1)),hand);
    if(!notes.length) {app.notify("Здесь нет нот выбранной партии.");return;}
    const origin=current?.origin??savePosition(app);
    const cues=cueGroups(notes,b=>doc.barIndexAtBeat(b));
    app.prepare();
    app.tools.backing.pause();
    app.setPracticeMode("practice");app.setHandMode(hand);
    app.selectBarRange(first,last);
    app.setTempoPercent(tempo);
    elements.chunkSelect.dispatchEvent(new Event("change"));
    current={first,last,hand,stage,tempo,leadIn,autoHelp,origin,cues,version:doc.version};
    app.startPlayback({leadIn});
  }
  function restore() {
    const origin=current?.origin;
    clear();returnToScore(app,origin);
  }
  function update() {
    if(!current) return;
    if(!valid()) return clear();
    strip.hidden=!elements.resultCard.hidden;
    recap.hidden=elements.resultCard.hidden;
    document.body.classList.toggle("recalling",!strip.hidden);
    document.body.classList.toggle("independentPlay",!strip.hidden && current.stage===4);
    hint.hidden=current.stage===1;
    if(!help) status.textContent=current.stage+"/4 · "+stages[current.stage-1];
  }
  function start() {
    if(!valid()) return;
    current.assisted=false;help=null;errors=0;
    app.checkpoints.remember("memory",current);
    update();
  }
  function assist() {
    if(!valid() || !state.playing || current.stage===1 || help) return;
    const beat=app.currentBeat();
    const group=current.cues.groups.find(g=>g.beat>=beat-.12 && !cueShown(g,current.stage));
    if(!group) {status.textContent="Скрытых нот больше нет";return;}
    help={group,at:performance.now()};
    current.assisted=true;
    status.textContent="Подсказка · т. "+(group.bar+1);
    errors=0;app.draw();
  }
  function missed(n=1) {
    if(!current || !current.autoHelp || help || current.stage===1) return;
    errors+=n;
    if(errors>=2) assist();
  }
  function tick(beat) {
    if(help && beat>help.group.beat+.46) {help=null;update();}
  }
  function filter(notes) {
    if(!current) return notes;
    const {cues,stage}=current;
    return notes.filter(n=>{
      const group=cues.index.get(n.id);
      return cueShown(group,stage) || Boolean(help && group===help.group);
    });
  }
  function opacity(note,beat) {
    if(!help || current?.cues.index.get(note.id)!==help.group || app.motion.reduced) return 1;
    return Math.max(0,Math.min(1,(performance.now()-help.at+16)/135,(help.group.beat+.46-beat)/.27));
  }
  function metadata() {
    if(!valid()) return {};
    const {stage,assisted,tempo}=current;
    return {memory:{stage,assisted,tempo,minimum:state.attempt.minimumTempo}};
  }
  function result(summary) {
    if(!valid()) return;
    const {stage,first,last,hand}=current;
    current.passed=recallPassed(summary);
    const caption=current.assisted?"Была подсказка":current.passed?"Пройдено":"Цель 85 % · держите темп";
    outcome.textContent=caption+" · "+rangeName(first,last)+" · "+hands[hand];
    next.textContent=current.passed?(stage===4?"Готово · Карта освоения":(stage+1)+"/4 · "+stages[stage]):"Повторить · "+stages[stage-1];
    update();
  }
  function advance() {
    if(!valid()) return;
    if(current.passed && current.stage===4) {restore();app.open("mastery");return;}
    begin({...current,stage:current.stage+Number(current.passed)});
  }
  function afterPass(summary) {
    if(!valid() || !summary.insight?.memory) return {};
    const stage=current.stage+Number(recallPassed(summary));
    return {memory:stage>4?null:{...current,stage}};
  }
  return {render,choose,clear,update,start,filter,opacity,assist,missed,tick,metadata,result,
    afterPass,resume:begin,
    hit:()=>{errors=0;},active:()=>!!valid(),leadIn:()=>valid()?current.leadIn:undefined};
}
