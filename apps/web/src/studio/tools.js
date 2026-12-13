import { feedback } from "./feedback.js";
import { midiCapture } from "./expression.js";
import { performanceView } from "../motion/performance.js";
import { accompaniment } from "./accompaniment.js";
import { takes } from "./takes.js";
import { microphone } from "./microphone.js";
import { node,action } from "./elements.js";
import { exportScore } from "./musicxml.js";

export function studioTools(app) {
  const {doc,state}=app;
  const display=performanceView(app);
  const recorder=takes(app);
  const midi=midiCapture(app);
  const backing=accompaniment(app);
  const mic=microphone(app,pitch=>{
    if(!state.playing || app.elements.modeSelect.value==="demo") return;
    app.triggerInputPitch(pitch,78,true);
    app.elements.inputStatus.textContent="Микрофон · "+app.pitchName(pitch);
  },pitch=>{
    state.activePitches.delete(pitch);
    recorder.release(pitch);
    app.updateKeyboard();
  });
  action(document.body,"Выключить микрофон",mic.stop,"micOff");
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
    const sound=node("section",panel,"","studioBlock");
    node("h3",sound,"Акустическое пианино");
    node("p",sound,"Экспериментальный режим. Включите микрофон и сыграйте по одной ноте в наушниках. Звук анализируется на устройстве и не отправляется на сервер.");
    action(sound,mic.active()?"Отключить микрофон":"Включить микрофон",async()=>{
      if(mic.active()) {mic.stop();app.open("tools");return;}
      const retain=app.disposeWithPanel(mic.stop);
      await mic.start();
      if(mic.active()){
        retain();
        app.prepare();app.setPracticeMode("wait");app.startPlayback();
      }
    });
  }
  const guide=feedback(app);
  return {feedback:guide,display,recorder,backing,mic,midi,render,
    release:p=>{guide.release(p);midi.release(p);recorder.release(p);},pedal:down=>{midi.pedal(down);recorder.pedal(down);display.tick(app.currentBeat());},
    reset(){recorder.finish();midi.clear();backing.clear();mic.stop();display.concert(false);}};
}
