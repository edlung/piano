// Only genuine MIDI note-on/off and CC64 messages reach this sampler.
// Measurements live for one attempt. Explicitly saved takes keep them locally.
export function midiCapture(app) {
  const {doc,state,elements}=app;
  const held=new Map();
  let pedalDown=false;
  const now=()=>Math.max(0,state.attempt.secondsAt(doc.timeMap,app.currentBeat()));
  function begin() {
    held.clear();
    state.midiPass=elements.modeSelect.value==="practice"?{
      keys:new Map(),pedal:pedalDown?[{time:0,down:true}]:[],start:state.attempt.start,
      end:app.selectedChunk().endBeat,
    }:null;
  }
  function release(pitch) {
    const key=held.get(pitch);
    if(!key) return;
    held.delete(pitch);
    if(state.playing && !state.paused) key.length=Math.max(.005,now()-key.start);
  }
  function attack(pitch,velocity,result) {
    const pass=state.midiPass;
    if(!pass) return;
    release(pitch);
    if(!result.note) return;
    const key={velocity,start:now()};
    pass.keys.set(result.note.id,key);
    held.set(pitch,key);
  }
  function pedal(down) {
    if(down===pedalDown) return;
    pedalDown=down;
    if(state.midiPass && (state.playing || state.paused)) state.midiPass.pedal.push({time:now(),down});
  }
  return {begin,attack,release,pedal,clear:()=>{held.clear();state.midiPass=null;}};
}

function windows(events,end) {
  const spans=[];
  let start=null;
  for(const e of events) {
    const at=Math.max(0,Math.min(end,e.time));
    if(e.down) start??=at;
    else if(start!=null) {
      if(at>start) spans.push([start,at]);
      start=null;
    }
  }
  if(start!=null && start<end) spans.push([start,end]);
  return spans;
}

export function pedalStats(expected,actual,end) {
  const a=windows(expected,end),b=windows(actual,end);
  const total=spans=>spans.reduce((sum,[s,e])=>sum+e-s,0);
  const reference=total(a),played=total(b);
  let common=0,i=0,j=0;
  while(i<a.length && j<b.length) {
    common+=Math.max(0,Math.min(a[i][1],b[j][1])-Math.max(a[i][0],b[j][0]));
    if(a[i][1]<b[j][1]) i++; else j++;
  }
  return {reference,played,presses:b.length,
    agreement:reference?Math.round(common*100/(reference+played-common)):null};
}

export function addExpression(row,doc,state) {
  const pass=state.midiPass;
  if(!pass?.keys.size || row.mode!=="practice") return;
  const seconds=beat=>state.attempt.secondsAt(doc.timeMap,beat);
  const end=row.partial?Math.max(0,...row.notes.slice(-128).map(n=>n.time)):seconds(pass.end);
  const events=(doc.song.pedalEvents??[]).filter(p=>p.beat<=pass.end)
    .map(p=>({time:seconds(p.beat),down:p.value>=64}));
  const points=[],matched=new Map(row.reference.map(n=>[n.id,n]));
  for(const n of row.notes) {
    const key=pass.keys.get(n.expectedId);
    const ref=matched.get(n.expectedId);
    if(!key || !ref) continue;
    n.velocity=key.velocity;
    n.midi=true;
    if(Number.isFinite(key.length)) {n.length=key.length;n.released=true;}
    points.push({time:ref.time,hand:ref.hand,pitch:ref.pitch,bar:ref.bar,
      target:ref.velocity,played:key.velocity,hold:key.length,length:Math.min(ref.length,end-ref.time)});
  }
  if(!points.length) return;
  row.expression=summarizeExpression(points,pedalStats(events,pass.pedal,end));
}

const mean=xs=>Math.round(xs.reduce((a,b)=>a+b,0)/xs.length);
export function summarizeExpression(points,pedal) {
  const dynamics=points.filter(p=>Number.isFinite(p.target));
  const held=points.filter(p=>Number.isFinite(p.hold) && p.length>0);
  const left=dynamics.filter(p=>p.hand==="left"),right=dynamics.filter(p=>p.hand==="right");
  const gap=field=>left.length && right.length?mean(right.map(p=>p[field]))-mean(left.map(p=>p[field])):null;
  return {
    hits:points.length,velocity:mean(points.map(p=>p.played)),
    target:dynamics.length?mean(dynamics.map(p=>p.target)):null,
    range:new Set(points.map(p=>p.played)).size,
    balance:gap("played"),expectedBalance:gap("target"),
    hold:held.length?mean(held.map(p=>Math.round(1000*p.hold))):null,
    expectedHold:held.length?mean(held.map(p=>Math.round(1000*p.length))):null,
    held:held.length,pedal,
  };
}
