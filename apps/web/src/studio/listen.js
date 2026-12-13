import {phrasePlayer} from "./phrase-audio.js";
import {node,action} from "./elements.js";

// A short preview uses a separate generation and never starts an attempt.
export function preview(app,parent,title,select,player=phrasePlayer(app)) {
  const button=action(parent,title,()=>{
    const {notes,first,last,tempo=100}=select();
    const sec=b=>app.doc.timeMap.beatToSeconds(b);
    const reference=notes.filter(n=>n.startBeat>=first && n.startBeat<last)
      .map(n=>({pitch:n.pitch,velocity:n.velocity??75,time:sec(n.startBeat),
        length:Math.max(.04,sec(Math.min(last,n.startBeat+n.durationBeats))-sec(n.startBeat))}))
      .sort((a,b)=>a.time-b.time);
    if(!reference.length) {player.stop();app.notify("На этом участке нет нот.");return;}
    if(button.getAttribute("aria-pressed")!=="true") {
      app.tools.backing.pause();
      for(const audio of parent.closest(".studioPanel")?.querySelectorAll("audio")??[]) audio.pause();
    }
    player.play({reference,start:sec(first),duration:sec(last)-sec(first)},"reference",button,cursor,tempo/100);
  });
  button.setAttribute("aria-pressed","false");
  const cursor=node("i",button,"","clipCursor");
  cursor.hidden=true;
  button.classList.add("clipPreview");
  return player;
}
