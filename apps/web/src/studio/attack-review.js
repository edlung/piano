// The input take is immutable. The editable arrangement owns decisions so
// undo, project copies, drafts and the library all restore the same review.
export const scoreNotes=base=>[...base.leftHand,...base.rightHand];

function attack(n) {
  return n && Number.isInteger(n.pitch) && n.pitch>=21 && n.pitch<=108 &&
    Number.isFinite(n.start) && n.start>=0 && Number.isFinite(n.duration) && n.duration>0;
}

function signature(note) {
  return note ? JSON.stringify([note.id,note.pitch,note.startBeat,note.durationBeats]) : "-";
}

export function reviewQueue(song,base) {
  const data=song.analysis?.comparison;
  if(!data || !base) return [];
  const active=scoreNotes(base);
  const current=new Map(active.map(n=>[n.id,n]));
  const initial=new Map(song.notes.map(n=>[n.id,n]));
  const filtered=new Map((data.filteredPrimary??[]).filter(attack).map(n=>[n.id,n]));
  const byPitch=new Map();
  for(const n of active) {
    if(!byPitch.has(n.pitch)) byPitch.set(n.pitch,[]);
    byPitch.get(n.pitch).push(n);
  }
  const results=[];
  function add(key,origin,original,id,proposal) {
    // Imported ids identify notes even after an edit in the main editor.
    // A newly inserted note may also have come from a reference MIDI.
    const pitch=original?.pitch??proposal.pitch;
    const beat=original?.startBeat??proposal.start;
    const live=current.get(id) ?? byPitch.get(pitch)
      ?.find(n=>(!original || !initial.has(n.id)) && Math.abs(n.startBeat-beat)<.04);
    const value=signature(live);
    const changed=value!==signature(original);
    const n=live??original;
    results.push({key,origin,value,changed,
      done:changed || base.reviewedAttacks?.[key]===value,
      id:live?.id,remove:!!live,restore:id,pitch:n?.pitch??proposal.pitch,beat:n?.startBeat??proposal.start,
      duration:n?.durationBeats??proposal.duration,velocity:n?.velocity??proposal?.velocity,
      hand:n?.hand??proposal?.hand,risk:song.analysis?.errorRisk?.[id]??0,
      filtered:origin==="primary" && !original,added:origin==="alternate" && !!original});
  }
  for(const id of new Set([...(data.primaryOnly??[]),...(data.suspect??[])])) {
    const original=initial.get(id);
    const proposal=filtered.get(id);
    if(original || proposal) add("p:"+id,"primary",original,id,proposal);
  }
  for(const [i,n] of (data.alternateOnly??[]).entries()) {
    if(!attack(n)) continue;
    add("t:"+i,"alternate",initial.get(n.addedId),n.addedId,n);
  }
  return results.sort((a,b)=>a.beat-b.beat || b.risk-a.risk || a.pitch-b.pitch);
}

export function confirmAttack(base,n) {
  return {...base,reviewedAttacks:{...base.reviewedAttacks,[n.key]:n.value}};
}

export function changeAttack(base,n) {
  const reviewed=(result,live)=>n.key?confirmAttack(result,{key:n.key,value:signature(live)}):result;
  if(n.remove) {
    return reviewed({...base,leftHand:base.leftHand.filter(m=>m.id!==n.id),
      rightHand:base.rightHand.filter(m=>m.id!==n.id)},null);
  }
  const side=n.hand==="left" || (n.hand!=="right" && n.pitch<60)?"left":"right";
  const key=side+"Hand";
  const note={id:n.restore??"review-"+crypto.randomUUID(),pitch:n.pitch,startBeat:n.beat,durationBeats:n.duration,
    velocity:Math.max(1,Math.min(127,Math.round(n.velocity||76))),hand:side,source:"audio_import"};
  return reviewed({...base,[key]:[...base[key],note].sort((a,b)=>a.startBeat-b.startBeat||a.pitch-b.pitch)},note);
}
