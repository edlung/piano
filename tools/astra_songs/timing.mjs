// Use the editor clock and the same input as the bundled examples.
import {readFileSync} from "node:fs";
import {timelineTrackToSong} from "../../apps/web/src/audio-import.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {astraScores} from "../../apps/web/src/studio/astra-score.js";

const rows=[];
for(const id of ["pop","swing","waltz"]){
  const file=new URL("../../workers/astra/examples/"+id+"/score.json",import.meta.url);
  const song=timelineTrackToSong(JSON.parse(readFileSync(file,"utf8")).timelineTrack);
  const map=createTimeMap(song);
  const {local,vision,hybrid}=astraScores({song,timeMap:map,barCount:()=>map.barCount(song.durationBeats),
    beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar,allNotes:()=>song.notes});
  const ms=b=>Math.round(1000*map.beatToSeconds(b));
  const events=score=>score.notes.map(n=>[n.pitch,ms(n.startBeat),ms(n.startBeat+n.durationBeats)-ms(n.startBeat),n.role]);
  rows.push({id,local:events(local),vision:events(vision),hybrid:events(hybrid),matched:hybrid.matched,moved:hybrid.moved});
}
process.stdout.write(JSON.stringify(rows));
