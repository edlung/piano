// Render the same first-four-bar proposals available in the web editor.
// No provider access, user files or API data are required.
import {readFileSync} from "node:fs";
import {example} from "./phrases.mjs";
import {renderPlan} from "../../apps/web/src/studio/phrase-edit.js";
import {tasks} from "../../apps/web/src/studio/phrase-plan.js";
import {handsFor} from "../../apps/web/src/studio/piano-score.js";
import {writeArrangementMidi} from "../../apps/web/src/midi-writer.js";

const clips={};
for(const id of ["pop","swing","waltz"]){
  const {studio,version,song}=example(id);
  const file=new URL("../../workers/astra/examples/"+id+"/edits.json",import.meta.url);
  const plans=JSON.parse(readFileSync(file,"utf8"));
  const until=studio.bars[3].b;
  const time=beat=>Math.round(1000*studio.map.beatToSeconds(beat));
  const selection={first:0,last:3,hand:"left"};
  function clip(v,title){
    const excerpt=v.notes.filter(n=>n.startBeat<until).map(n=>({
      ...n,durationBeats:Math.min(n.durationBeats,until-n.startBeat)
    }));
    const notes=excerpt.map(n=>[n.pitch,time(n.startBeat),time(n.startBeat+n.durationBeats)-time(n.startBeat),
      Number(n.hand==="right"),n.velocity??72]);
    const midi=Buffer.from(writeArrangementMidi(song,handsFor(excerpt))).toString("base64");
    return {title,notes,midi};
  }
  const variants={before:clip(version,"До правки")};
  for(const {phrase,plan} of plans){
    const v=renderPlan(studio,version,selection,phrase,plan);
    variants[phrase.action]=clip(v,tasks[phrase.action]);
  }
  clips[id]={name:song.title,duration:time(until),arrangements:variants};
}
process.stdout.write(JSON.stringify(clips));
