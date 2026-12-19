import {alignOnsets} from "./onset-match.js";
import {composer,mapScore,playability} from "./piano-score.js";

const tick=b=>Math.round(b*480);
const end=n=>tick(n.startBeat+n.durationBeats);

// Quantize both endpoints on the same clock. Rounding the length separately
// could turn two consecutive attacks into an overlap after MIDI export.
function read(row,map,limit,left,id) {
  if(!Array.isArray(row)||row.length!==4)return null;
  const [pitch,t,d,x]=row;
  if(![pitch,t,d].every(Number.isSafeInteger)||pitch<21||pitch>(left?60:108)||
     t<0||d<1||d>600000||t>=600000)return null;
  if(left?(!Number.isInteger(x)||x<1||x>127):!["bass","lead","pad"].includes(x))return null;
  const a=tick(map.secondsToBeat(t/1000)),b=Math.min(limit,tick(map.secondsToBeat((t+d)/1000)));
  if(!Number.isFinite(a+b)||a<0||b<=a)return null;
  const right=!left&&x==="lead";
  return {id,pitch,startBeat:a/480,durationBeats:(b-a)/480,velocity:left?x:right?78:52,
    hand:right?"right":"left",generated:left,role:right?"melody":left?"arranged_bass":"bass"};
}

function ranges(values){
  return Array.isArray(values)?values.slice(0,38).filter(g=>Array.isArray(g)&&g.length===2&&
    g.every(Number.isInteger)&&g[0]>=0&&g[1]>g[0]&&g[1]<=600000):[];
}

export function astraScores(doc) {
  const local=mapScore(doc),meta=doc.song.analysis?.astra;
  const scores={local};
  if(!Array.isArray(meta?.events)||!meta.events.length||meta.events.length>20000||
    meta.localWindows?.length>=meta.windows)return scores;
  const limit=tick(doc.song.durationBeats);
  const notes=meta.events.map((row,i)=>read(row,local.map,limit,false,"vision-"+i)).filter(Boolean);
  if(!notes.length)return scores;
  const map=rows=>mapScore({
    song:doc.song,timeMap:doc.timeMap,allNotes:()=>rows,barCount:()=>doc.barCount(),
    beatAtBarIndex:i=>doc.beatAtBarIndex(i),barIndexAtBeat:b=>doc.barIndexAtBeat(b)
  });
  const vision=map(notes);
  scores.vision=vision;
  if(meta.mode==="studio"&&Array.isArray(meta.left)&&meta.left.length&&meta.left.length<=10000){
    const left=meta.left.map((row,i)=>read(row,local.map,limit,true,"studio-"+i)).filter(Boolean);
    if(left.length)scores.studio={...vision,left,gaps:ranges(meta.gaps)};
  }
  const review=ranges(meta.melodyGaps);
  const timing=alignOnsets(notes,local.notes,local.map,limit);
  if(review.length||timing.moved){
    const upper=local.notes.filter(n=>{
      if(n.hand!=="right"||n.pitch<55)return false;
      const ms=Math.round(local.map.beatToSeconds(n.startBeat)*1000);
      return review.some(([a,b])=>ms>=a&&ms<b);
    });
    if(upper.length||timing.moved){
      const hybrid=map([...timing.notes,...upper]);
      for(const score of [vision,hybrid]){
        for(const bar of score.bars){
          const start=score.map.beatToSeconds(bar.a)*1000;
          const end=score.map.beatToSeconds(bar.b)*1000;
          bar.review ||= review.some(([a,b])=>start<b&&end>a);
        }
      }
      scores.hybrid={...scores.studio,...hybrid,review,moved:timing.moved,matched:timing.matched,filled:upper.length};
    }
  }
  return scores;
}

function arrange(score,base) {
  const {level,span}=base;
  const {map,gaps}=score;
  const right=base.notes.filter(n=>n.hand==="right");
  const fallback=base.notes.filter(n=>n.hand==="left"&&gaps.some(([a,b])=>{
    const t=Math.round(1000*map.beatToSeconds(n.startBeat));
    return t>=a&&t<b;
  }));
  const removed=[];
  const candidates=[];
  let i=0,previous=-Infinity;
  for(const n of score.left.slice().sort((a,b)=>a.startBeat-b.startBeat||a.pitch-b.pitch)){
    // Reserve even future melody notes before a new bass attack is accepted.
    while(i<right.length&&end(right[i])<=tick(n.startBeat))i++;
    let crosses=false;
    for(let j=i;j<right.length&&tick(right[j].startBeat)<end(n);j++){
      if(end(right[j])>tick(n.startBeat)&&right[j].pitch<=n.pitch){crosses=true;break;}
    }
    if(crosses||(!level&&n.startBeat-previous<1.95)){
      removed.push({note:n,reason:crosses?"Мелодия":"Плотность"});
      continue;
    }
    candidates.push(n);
    previous=n.startBeat;
  }
  const {accepted,errors}=playability([...right,...candidates,...fallback],map,level,span,true);
  const usable=accepted.some(n=>n.id.startsWith("studio-"));
  if(!usable||accepted.filter(n=>n.hand==="right").length!==right.length||
      playability(accepted,map,level,span).errors.length)return {...base,localLeft:true};
  return {...base,notes:accepted,skipped:[...base.skipped.filter(e=>e.note.hand==="right"),...removed,...errors]};
}

export function astraWork(score,level,span){
  const work=composer(score,level,span);
  return !score.left?work:{...work,result:()=>arrange(score,work.result())};
}
