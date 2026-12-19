// Inputs are derived exclusively from the three fixed compositions.
import {readFileSync} from "node:fs";
import {timelineTrackToSong} from "../../apps/web/src/audio-import.js";
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {astraScores,astraWork} from "../../apps/web/src/studio/astra-score.js";
import {describePhrase} from "../../apps/web/src/studio/phrase-plan.js";

export function example(id){
  const path=new URL("../../workers/astra/examples/"+id+"/score.json",import.meta.url);
  const song=timelineTrackToSong(JSON.parse(readFileSync(path,"utf8")).timelineTrack);
  const map=createTimeMap(song);
  const {studio}=astraScores({song,timeMap:map,barCount:()=>map.barCount(song.durationBeats),
    beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar,allNotes:()=>song.notes});
  const work=astraWork(studio,1,9);
  while(!work.advance()){}
  return {studio,version:{...work.result(),revision:1},song};
}
const cases=[];
for(const id of ["pop","swing","waltz"]){
  const {studio,version}=example(id);
  for(const action of ["simple","flow","concert","pulse","soft"]){
    const selection={first:0,last:3,hand:"left"};
    cases.push({id,phrase:describePhrase(studio,version,selection,action)});
  }
}
if(process.argv[1]?.endsWith("phrases.mjs"))process.stdout.write(JSON.stringify(cases));
