"""Replay the three saved arrangements and count right-hand attacks. Offline only."""

import json
import subprocess

from tools.astra_lab.five.measure import match
from tools.astra_songs.songs import SONGS, compose

js = """
import {example} from './tools/astra_songs/phrases.mjs';
import {astraScores,astraWork} from './apps/web/src/studio/astra-score.js';
const rows={};
for(const id of ["pop","swing","waltz"]){
  const {song,studio}=example(id);
  const map=studio.map;
  const scores=astraScores({song,timeMap:map,barCount:()=>map.barCount(song.durationBeats),
    beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar,allNotes:()=>song.notes});
  rows[id]={};
  for(const [mode,score] of Object.entries(scores)){
    const work=astraWork(score,1,9);
    while(!work.advance()){}
    const ms=b=>Math.round(map.beatToSeconds(b)*1000);
    rows[id][mode]=work.result().notes.filter(n=>n.hand==="right").map(n=>
      [n.pitch,ms(n.startBeat),ms(n.startBeat+n.durationBeats)-ms(n.startBeat),"lead"]);
  }
}
console.log(JSON.stringify(rows));
"""
rows = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", js]))
for mode in ("local", "vision", "studio", "hybrid"):
    total = [0] * 5
    for i, song in enumerate(SONGS):
        ref = [n[:4] for n in compose(i)[0] if n[3] == "lead"]
        out = rows[song.genre][mode]
        row = [len(ref), len(out), *(match(ref, out, t)["hits"] for t in (25, 50, 100))]
        total = [a + b for a, b in zip(total, row, strict=True)]
        print(mode, song.genre, row)
    print(mode, "total", total)
    if mode == "hybrid":
        assert total[0] == 748 and total[3] >= 741 and total[1] - total[3] <= 6
