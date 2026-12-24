import { createPitchWindow } from "../pitch-window.js";

// These are suggestions for a local position, not prescribed fingering.
// Avoid unusable stretches, thumb on black keys where possible, or more
// than five fingers per hand. Group chord tones before assigning digits.
export function fingerHints(notes) {
  const fingers = new Map();
  const black = pitch=>[1,3,6,8,10].includes(pitch%12);
  for (const hand of ["left","right"]) {
    const part = notes.filter(n=>n.hand===hand).sort((a,b)=>a.startBeat-b.startBeat || a.pitch-b.pitch);
    let anchor=null;
    for (let i=0;i<part.length;) {
      let end=i+1;
      while(end<part.length && part[end].startBeat-part[i].startBeat<.04) end++;
      const chord=part.slice(i,end).sort((a,b)=>a.pitch-b.pitch);
      i=end;
      const low=chord[0].pitch, high=chord.at(-1).pitch;
      if(chord.length>5 || high-low>12) continue;
      const next=part[i]?.pitch ?? high;
      if(anchor===null || low<anchor || high>anchor+7) anchor=next<low ? high-7 : low;
      let min=1;
      for(const [j,n] of chord.entries()) {
        const limit=5-(chord.length-1-j);
        const spread=high-low;
        let digit=spread>=7 ? 1+Math.round((n.pitch-low)*4/spread) : 1+Math.round((n.pitch-anchor)*4/7);
        if (black(n.pitch) && digit===(hand==="right"?1:5)) digit=hand==="right"?2:4;
        digit=Math.max(min,Math.min(limit,digit));
        fingers.set(n.id,hand==="right"?digit:6-digit);
        min=digit+1;
      }
    }
  }
  for(const n of notes) if(Number.isInteger(n.suggestedFinger) && n.suggestedFinger>=1 && n.suggestedFinger<=5) fingers.set(n.id,n.suggestedFinger);
  return fingers;
}

export function followWindow(current,notes) {
  if(!notes.length) return current;
  const pitches=notes.map(n=>n.pitch);
  const lo=Math.min(...pitches),hi=Math.max(...pitches);
  if(lo>=current.low && hi<=current.high) return current;
  const span=Math.max(current.span,hi-lo+5);
  const low=Math.max(21,Math.min(109-span,Math.round((lo+hi-span+1)/2)));
  return createPitchWindow({low,high:low+span-1});
}

export function playingAids({state,motion,elements,doc,setPitchWindow}) {
  let fingers = new Map(),version=-1;
  let previous=0;
  const keys = elements.keyboard;
  function move(next,{chord=false}={}) {
    const old=state.pitchWindow;
    if (old.low===next.low && old.high===next.high) return;
    // A tap leaves its button focused after pointerup. In wait mode the
    // next chord must remain playable even when it crosses the visible range.
    const focused=keys.contains(document.activeElement);
    if (state.activePitches.size || (focused && !chord)) return;
    setPitchWindow(next);
    if(focused) keys.querySelector('.key[tabindex="0"]')?.focus({preventScroll:true});
    state.expectedKeySignature="";
    if (motion.reduced || !keys.animate) return;
    const offset=Math.max(-25,Math.min(25,(next.low-old.low)*100/old.span));
    for(const layer of [elements.canvas,keys]) {
      layer.animate([{translate:offset+"% 0",opacity:.78},{translate:"0 0",opacity:1}],
        {duration:235,easing:"cubic-bezier(.2,.65,.3,1)"});
    }
  }
  function follow(beat) {
    if(!motion.enabled || !motion.follow || state.activePitches.size || performance.now()-previous<180) return;
    previous=performance.now();
    const coming=doc.notesIn(beat,beat+1.2,elements.handModeSelect.value);
    move(followWindow(state.pitchWindow,coming));
  }
  function label(key,note) {
    const badge=key.querySelector(".fingerHint");
    if(!motion.enabled || !motion.fingers || !note) { badge?.remove(); return; }
    if(version!==doc.version) {
      fingers=fingerHints(doc.allNotes());
      version=doc.version;
    }
    const digit=fingers.get(note.id);
    if(!digit) { badge?.remove();return; }
    const el=badge ?? document.createElement("span");
    el.className="fingerHint";
    el.setAttribute("aria-hidden","true");
    el.textContent=String(digit);
    if(!badge) key.append(el);
  }
  function streak(count) {
    if (!motion.enabled || motion.reduced || !motion.sparks || count<4 || count%4 || !keys.animate) return;
    keys.animate([{boxShadow:"0 -1px 2px #bb9bff22"},{boxShadow:"0 -5px 30px #bb9bffcc",offset:.26},
      {boxShadow:"0 -1px 2px #bb9bff00"}],{duration:600,easing:"ease-out"});
  }
  return {move,follow,label,streak};
}

export function sustainedDuration(events,note,base,timeMap,speed,endBeat) {
  if(!Array.isArray(events) || !events.length) return base;
  const at=note.startBeat+note.durationBeats;
  let lo=0,hi=events.length;
  while(lo<hi) {
    const mid=(lo+hi)>>1;
    if(events[mid].beat<=at) lo=mid+1;
    else hi=mid;
  }
  if (!lo || events[lo-1].value<64) return base;
  // A continuous pedal may send many intermediate CC64 values before release.
  while (events[lo]?.value>=64) lo++;
  if (!events[lo]) return base;
  const tail=timeMap.beatToSeconds(Math.min(endBeat,events[lo].beat))-timeMap.beatToSeconds(at);
  return base+Math.max(0,Math.min(6,tail/speed));
}
