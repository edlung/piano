import {parseMidi} from "../midi.js";
import {createTimeMap} from "../musical-time.js";
import {scoreNotes} from "./attack-review.js";

export const toleranceMs=100;
export const maxReferenceBytes=2*1024*1024;

export function readReference(buffer) {
  if(buffer.byteLength>maxReferenceBytes) throw Error("Выберите MIDI до 2 МБ.");
  let song;
  try { song=parseMidi(buffer,"reference",{exactTempo:true}); }
  catch {throw Error("Не удалось прочитать MIDI. Выберите файл .mid или .midi.");}
  if(!song.ticksPerBeat || ![0,1].includes(song.format) ||
    song.tempoEvents.some(e=>!Number.isFinite(e.bpm) || e.bpm<5 || e.bpm>600))
    throw Error("Для сверки нужен MIDI типа 0 или 1 с общей шкалой времени.");
  if(song.notes.length>40000) throw Error("Слишком много нот. Выберите фрагмент до 40 000 нот.");
  const map=createTimeMap(song);
  const notes=song.notes.filter(n=>n.channel!==9 && n.pitch>=21 && n.pitch<=108).map(n=>({
    pitch:n.pitch,velocity:n.velocity,time:map.beatToSeconds(n.startBeat),
    end:map.beatToSeconds(n.endTick/song.ticksPerBeat),
  })).sort((a,b)=>a.time-b.time || a.pitch-b.pitch);
  if(!notes.length) throw Error("В эталоне нет фортепианных нот. Ударные не учитываются.");
  return notes;
}

function group(notes) {
  const rows=new Map();
  for(const n of notes) {
    if(!rows.has(n.pitch)) rows.set(n.pitch,[]);
    rows.get(n.pitch).push(n);
  }
  return rows;
}

// The earliest compatible pair maximises the count for a fixed time window.
// Prefer a closer duplicate if it cannot serve the next onset. Each key is
// processed in chronological order and each attack is consumed at most once.
function compare(reference,notes,map) {
  const expected=group(reference);
  const found=group(notes.map(n=>({...n,time:map.beatToSeconds(n.startBeat)})).sort((a,b)=>a.time-b.time));
  const errors=[];
  let matched=0;
  const window=toleranceMs/1000+1e-8;
  for(const pitch of new Set([...expected.keys(),...found.keys()])) {
    const a=expected.get(pitch)??[],b=found.get(pitch)??[];
    let i=0,j=0;
    const drop=()=>{
      const n=b[j++];
      errors.push({id:n.id,pitch,beat:n.startBeat,duration:n.durationBeats,remove:true});
    };
    const miss=()=>{
      const n=a[i++];
      errors.push({pitch,beat:n.startBeat,duration:n.durationBeats,velocity:n.velocity,remove:false});
    };
    while(i<a.length && j<b.length) {
      const t=a[i].time,u=b[j].time,delta=Math.abs(t-u);
      if(t<u-window) miss();
      else if(u<t-window) drop();
      else if(j+1<b.length && Math.abs(b[j+1].time-t)<delta && (!a[i+1] || b[j+1].time<a[i+1].time-window)) drop();
      else if(i+1<a.length && Math.abs(a[i+1].time-u)<delta && (!b[j+1] || a[i+1].time<b[j+1].time-window)) miss();
      else {i++;j++;matched++;}
    }
    while(i<a.length) miss();
    while(j<b.length) drop();
  }
  const summary={matched,missing:reference.length-matched,extra:notes.length-matched};
  errors.sort((a,b)=>a.beat-b.beat || a.pitch-b.pitch);
  return {summary,errors};
}

// Positive offset means the sound starts later than the reference. Never
// stretch a different performance into a perfect score or shift automatically.
export function assessReference(doc,reference,offsetMs=0) {
  const {song,timeMap:map,baseArrangement}=doc;
  const end=map.beatToSeconds(song.durationBeats);
  const shift=offsetMs/1000;
  const target=[];
  for(const n of reference) {
    const time=n.time+shift;
    if(time<-.000001 || time>=end) continue;
    const startBeat=map.secondsToBeat(Math.max(0,time));
    const length=map.secondsToBeat(Math.min(end,n.end+shift))-startBeat;
    target.push({pitch:n.pitch,velocity:n.velocity,time,startBeat,durationBeats:Math.max(1/64,length)});
  }
  const outside=reference.length-target.length;
  if(!target.length) return {outside,target,errors:[],report:null};
  const initial=compare(target,song.notes,map);
  const current=compare(target,scoreNotes(baseArrangement),map);
  const report={toleranceMs,offsetMs,outside,expected:target.length,before:initial.summary,after:current.summary};
  return {outside,target,errors:current.errors,report};
}
