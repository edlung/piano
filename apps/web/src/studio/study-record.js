// A score summary never creates history rows. The shelf can still send a
// bounded diary and preserve results for bars last played many sessions ago.
const sides=["left","right","both","memory"];
const integer=(x,min,max)=>Number.isInteger(x) && x>=min && x<=max;
const timestamp=x=>Number.isSafeInteger(x) && x>0 && x<8640000000000000;
const part=x=>x==="left" || x==="right";
const speed=x=>Number.isFinite(x) && x>=40 && x<=120;
const pct=x=>integer(x,0,100);

export function progressCells(rows) {
  return rows.filter(r=>!r.legacy && sides.includes(r.side)).map(r=>
    [r.bar,sides.indexOf(r.side),Date.parse(r.at),r.accuracy,r.tempo,r.streak]);
}

export function restoreCells(data,layout,context) {
  if(!Array.isArray(data)) return [];
  const result=[];
  for(const item of data) {
    if(!Array.isArray(item)) continue;
    const [bar,channel,at,accuracy,tempo,streak]=item;
    const mask=layout.parts.get(bar);
    if(!mask || !integer(channel,0,3) || (channel<2 && !(mask&(channel+1))) ||
      !timestamp(at) || !pct(accuracy) || !speed(tempo) || !integer(streak,0,5)) continue;
    result.push({...context,score:layout.score,bar,side:sides[channel],at:new Date(at).toISOString(),
      accuracy,tempo,streak,legacy:false});
  }
  return result;
}

// Record only what is needed to start the pass from its first beat.
// Neither the active audio clock, the original score nor MIDI input is portable.
export function resumeOptions(kind,config,layout) {
  if(!config) return null;
  const {first,last,tempo,hand,leadIn}=config;
  if(!integer(first,0,layout.count-1) || !integer(last,first,layout.count-1) ||
    !speed(tempo) || (!part(hand) && hand!=="both") || typeof leadIn!=="boolean") return null;
  let mask=0;
  for(const bar of layout.playable) {
    if(bar>last) break;
    if(bar>=first) mask|=layout.parts.get(bar);
    if(mask===3) break;
  }
  const base={first,last,tempo,hand,leadIn};
  if(kind==="memory") {
    const {stage,autoHelp}=config;
    if(!integer(stage,1,4) || typeof autoHelp!=="boolean" ||
      !(mask&(hand==="left"?1:hand==="right"?2:3))) return null;
    return {...base,stage,autoHelp};
  }
  if(kind!=="duet" || mask!==3 || config.smart!==true) return null;
  const learned=["left","right"].filter(side=>Array.isArray(config.learned) && config.learned.includes(side));
  const scores={};
  for(const side of ["left","right","both"]) {
    const mark=config.scores?.[side];
    if(mark && pct(mark.accuracy) && speed(mark.tempo)) scores[side]={accuracy:mark.accuracy,tempo:mark.tempo};
  }
  // An explicit continuation starts a fresh automatic series with the same
  // learned hands. Never carry a running countdown to another device.
  return {...base,smart:true,learned,scores,weak:part(config.weak)?config.weak:null};
}

export function newestRoute(kind,layout,...sources) {
  let chosen=null;
  for(const entry of sources) {
    if(!entry || !timestamp(entry.at) || chosen && entry.at<=chosen.at) continue;
    const options=resumeOptions(kind,entry.options,layout);
    // A deliberate completion supersedes older saved passes. Malformed values
    // arriving from an older client should not cancel a usable local route.
    if(options || entry.options===null) chosen={at:entry.at,options};
  }
  return chosen;
}
