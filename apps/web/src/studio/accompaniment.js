import { listenToSource, hasSource } from "./source.js";
import { node,action } from "./elements.js";

export function accompaniment(app) {
  let source=null,player=null,position=null,blocked=false;
  const {doc,state,elements}=app;
  function clear() {
    source?.dispose();player?.remove();source=null;player=null;blocked=false;
    document.body.classList.remove("withSource");
  }
  function sync(beat) {
    if(!player || blocked) return;
    const active=state.playing && !state.countingIn && !app.drill.active() && !app.duet.active() && !app.memory.active() &&
      elements.modeSelect.value!=="wait" && !document.hidden;
    if(!active) {player.pause();return;}
    player.playbackRate=state.tempoPercent/100;
    player.volume=Math.min(1,Math.max(0,(app.motion.volume??70)/100));
    if(beat>=Number(position.max)-.015) {player.pause(); return;}
    const heard=Number(position.value);
    if(player.paused || Math.abs(doc.timeMap.beatToSeconds(heard)-doc.timeMap.beatToSeconds(beat))>.36) {
      position.value=String(beat);
      source.seek();
    }
    if(player.paused) {
      const track=player;
      track.play().catch(error=>{
        if(error.name==="AbortError" || track!==player) return;
        blocked=true;
        app.notify("Запись не воспроизводится. Проверьте формат и нажмите «С оригиналом» повторно.");
      });
    }
  }
  function render(block,bar) {
    if(!hasSource(doc.song)) return;
    node("small",block,"Для совместной игры используйте наушники. В режиме разбора запись приостанавливается.");
    const row=node("div",block,"","labButtons");
    for(const [mode,label] of [["demo","MIDI + оригинал"],["practice","Сыграть с оригиналом"]]) {
      action(row,label,()=>{
        const at=Number(bar.value);
        clear();
        position=document.createElement("input");
        position.max=bar.max;
        position.value=String(at);
        const holder=document.createElement("div");
        source=listenToSource(doc.song,holder,position,doc.timeMap,()=>{});
        player=holder.querySelector("audio");
        player.controls=false;
        player.onloadedmetadata=()=>{source?.seek();sync(app.currentBeat());};
        document.body.classList.add("withSource");
        app.prepare();
        app.setPracticeMode(mode);
        app.seekToBeat(at);
        app.startPlayback();
        sync(at);
      });
    }
    if(player) action(row,"Выключить оригинал",()=>{clear();app.open("compare");});
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden) player?.pause();});
  return {render,sync,clear,pause:()=>player?.pause()};
}
