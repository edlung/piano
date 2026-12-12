export const stages=["Все ноты","Через одну","Начало такта","Без подсказок"];

// Keep a whole chord visible or hidden. Near-simultaneous MIDI onsets form
// one cue. Rebuild only at the start of a pass, never in the animation loop.
export function cueGroups(notes,barAt) {
  const groups=[],index=new Map();
  for(const n of [...notes].sort((a,b)=>a.startBeat-b.startBeat)) {
    const bar=barAt(n.startBeat);
    let g=groups.at(-1);
    if(!g || g.bar!==bar || n.startBeat-g.beat>.035) {
      const first=!g || g.bar!==bar;
      g={bar,beat:n.startBeat,first,order:groups.length};
      groups.push(g);
    }
    index.set(n.id,g);
  }
  return {groups,index};
}
export function cueShown(group,stage) {
  return !!group && (stage===1 || (stage===2 && group.order%2===0) || (stage===3 && group.first));
}
export function recallPassed(summary) {
  const stamp=summary.insight?.memory;
  return Boolean(stamp && !stamp.assisted && summary.accuracy>=85 &&
    summary.extras<=Math.floor(summary.expected*.1) && stamp.minimum>=stamp.tempo);
}
