import { sustainedDuration } from "../motion/playing-aids.js";

export const otherHand=hand=>hand==="right"?"left":"right";
export const clampVolume=n=>Number.isFinite(n)?Math.max(0,Math.min(100,n)):60;

export function initialBars(doc,chunk,cursor) {
  const end=Math.max(0,doc.barCount()-1);
  if(chunk.id!=="__full__") {
    return {first:doc.barIndexAtBeat(chunk.startBeat),last:Math.min(end,doc.barIndexAtBeat(chunk.endBeat-1e-6))};
  }
  const first=Math.min(end,doc.barIndexAtBeat(cursor));
  const last=Math.min(end,first+3);
  return {first,last};
}

export function duetScore(doc,first,last) {
  if(!Number.isInteger(first) || !Number.isInteger(last) || first<0 || last<first || last>=doc.barCount()) return null;
  const start=doc.beatAtBarIndex(first);
  const end=Math.min(doc.endBeat(),doc.beatAtBarIndex(last+1));
  if(end<=start) return null;
  const left=doc.onsetsIn(start,end,"left");
  const right=doc.onsetsIn(start,end,"right");
  const from=doc.timeMap.beatToSeconds(start);
  const duration=doc.timeMap.beatToSeconds(end)-from;
  function fraction(beat) {
    return Math.max(0,Math.min(1,(doc.timeMap.beatToSeconds(beat)-from)/duration));
  }
  return {first,last,start,end,left,right,duration,fraction,
    playable:Boolean(left.length && right.length)};
}

// Trim sustained tones at the end of the chosen range, including CC64 tails.
export function noteSeconds(note,doc,end,speed) {
  const stop=Math.min(end,note.startBeat+note.durationBeats);
  const time=beat=>doc.timeMap.beatToSeconds(beat);
  const base=Math.max(0,(time(stop)-time(note.startBeat))/speed);
  return sustainedDuration(doc.song.pedalEvents,note,base,doc.timeMap,speed,end);
}

// Find the nearest contiguous group containing at least one attack per hand.
// On long solos offer the shortest extension needed to reach the other part.
export function findPair(doc,near,length=4) {
  const total=doc.barCount();
  let best=null,bestDistance=Infinity,previous=null;
  const ordered=doc.allNotes().slice().sort((a,b)=>a.startBeat-b.startBeat);
  for(const n of ordered) {
    const bar=doc.barIndexAtBeat(n.startBeat);
    if(previous && previous.hand!==n.hand) {
      const start=Math.min(previous.bar,Math.max(near,bar-length+1));
      const end=Math.min(total-1,Math.max(bar,start+length-1));
      const distance=Math.abs(near-start)+Math.max(0,end-start+1-length);
      if(distance<bestDistance) {
        best={first:start,last:end};
        bestDistance=distance;
      }
    }
    previous={hand:n.hand,bar};
  }
  return best;
}
