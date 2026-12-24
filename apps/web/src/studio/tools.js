import { feedback } from "./feedback.js";
import { midiCapture } from "./expression.js";
import { performanceView } from "../motion/performance.js";
import { accompaniment } from "./accompaniment.js";
import { takes } from "./takes.js";
import { acousticPiano } from "./acoustic.js";
import { node,action } from "./elements.js";
import { exportScore } from "./musicxml.js";
import { icon } from "../motion/icons.js";

export function studioTools(app) {
  const {doc,state}=app;
  const display=performanceView(app);
  const recorder=takes(app);
  const midi=midiCapture(app);
  const backing=accompaniment(app);
  const mic=acousticPiano(app);
  const quiet=action(document.body,"",mic.stop,"micOff");
  quiet.innerHTML=icon("mic")+"<span>Выключить микрофон</span>";
  quiet.title="Выключить микрофон";
  quiet.setAttribute("aria-label",quiet.title);
  action(document.body,"Остановить запись",()=>{
    app.stopPlayback({showPartial:true,keepSelection:true});
    app.open("takes");
  },"stopTake");
  action(document.body,"Выключить оригинал",backing.clear,"sourceOff");
  function render(panel) {
    const block=node("section",panel,"","studioBlock");
    node("h3",block,"Игра и звук");
    const row=node("div",block,"","labButtons");
    action(row,"Записать исполнение",()=>app.open("takes"),"primaryButton");
    action(row,"Дуэт",()=>app.open("duet"));
    action(row,"Выразительность MIDI",()=>app.open("expression"));
    action(row,"Аккорды и упражнения",()=>app.open("mentor"));
    action(row,"Очередь записей",()=>app.open("batch"));
    node("h3",block,"Вид занятия");
    node("small",block,"При игре с оценкой тонкая белая линия показывает ноту пьесы. Мятный след означает точное нажатие, голубой — раньше доли, янтарный — позже, коралловый — лишнюю ноту. Ширина следа зависит от силы MIDI, длина — от удержания. В режиме уменьшенного движения след скрыт.");
    const controls=node("div",block,"","labButtons");
    action(controls,display.staff.visible()?"Скрыть нотный стан":"Показать нотный стан",()=>{
      display.staff.toggle();app.close();app.draw();
    });
    action(controls,display.active()?"Выйти из концерта":"Режим концерта",()=>{
      app.close();display.concert(!display.active());
    });
    action(controls,"Скачать MusicXML",()=>{
      if(doc.song) app.downloadBlob(exportScore(doc),"Piano.musicxml","application/vnd.recordare.musicxml+xml");
    });
    mic.render(panel);
  }
  const guide=feedback(app);
  return {feedback:guide,display,recorder,backing,mic,midi,render,
    release:p=>{guide.release(p);midi.release(p);recorder.release(p);},pedal:down=>{midi.pedal(down);recorder.pedal(down);display.tick(app.currentBeat());},
    reset(){recorder.finish();midi.clear();backing.clear();mic.stop();display.concert(false);}};
}
