// One trace per attack. Width encodes MIDI velocity only, the narrow line
// to the left is the expected onset and duration. Work is bounded per frame.
export function traceBuffer() {
  const events=[];
  const active=new Map();
  function release(pitch,beat) {
    const hit=active.get(pitch);
    if(hit) hit.end=Math.max(beat,hit.start);
    active.delete(pitch);
  }
  function attack(pitch,velocity,beat,note) {
    release(pitch,beat);
    const hit={pitch,start:beat,velocity,expected:note?.startBeat,length:note?.durationBeats,end:null};
    events.push(hit);active.set(pitch,hit);
    if(events.length>48) {
      const first=events.shift();
      if(active.get(first.pitch)===first) active.delete(first.pitch);
    }
  }
  return {events,attack,release,clear(){events.length=0;active.clear();}};
}

export function drawTraces(ctx,columns,events,beat,y,px) {
  if(!events?.length) return;
  ctx.save();
  const unit=Math.max(7,Math.min(45,px*.58));
  for(const hit of events) {
    const lane=columns.get(hit.pitch);
    const age=beat-(hit.end??beat);
    if(!lane || age>=2 || hit.start>beat) continue;
    const offset=hit.start-hit.expected;
    const color=hit.expected==null?"#ff948c":Math.abs(offset)<=.14?"#6bffe0":offset<0?"#86caff":"#ffcc80";
    const width=Math.max(2,lane.noteWidth*(hit.velocity==null?.25:.14+.43*hit.velocity/127));
    const left=lane.x-lane.noteWidth*.45;
    const attack=y-3-Math.min(2.7,beat-hit.start)*unit;
    const end=y-3-Math.min(2.7,Math.max(0,age))*unit;
    ctx.globalAlpha=.92*(1-Math.max(0,age)/2);
    if(hit.expected!=null) {
      ctx.fillStyle="#fff";
      const reference=attack-offset*unit;
      ctx.fillRect(left,reference,1.5,Math.max(2,Math.min(y-reference,hit.length*unit)));
      ctx.fillRect(left,Math.min(y-1,reference),lane.noteWidth*.24,1.6);
    }
    ctx.fillStyle=color;
    ctx.fillRect(lane.x-width*.33,attack,width,Math.max(3,end-attack));
    ctx.fillRect(lane.x-width*.33-1,attack,width+2,2);
  }
  ctx.restore();
}
