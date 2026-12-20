// Section guesses are based on notes in score time. Keep the original beat
// grid (including changes of meter) and never name a chorus just by its index.
const tick=n=>Math.round(n*480);
const labels="ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function features(bar){
  const upper=bar.notes.filter(n=>n.hand==="right").sort((a,b)=>a.startBeat-b.startBeat||b.pitch-a.pitch);
  const beats=bar.b-bar.a;
  const voices=upper.filter((n,i)=>!i||n.startBeat-upper[i-1].startBeat>.07);
  return {pulses:voices.slice(0,24).map(n=>[Math.round(16*(n.startBeat-bar.a)/beats),n.pitch]),
    beats:tick(beats),root:bar.chord?.root};
}
function likeness(a,b){
  if(a.beats!==b.beats)return 0;
  const m=a.pulses,n=b.pulses;
  if(!m.length||!n.length)return m.length===n.length?.36:0;
  let sum=0,last=-1;
  for(const [t,p] of m){
    let best=-1,credit=0;
    for(let j=last+1;j<n.length;j++){
      const [u,q]=n[j];
      if(u>t+1)break;
      if(Math.abs(t-u)>1)continue;
      const gain=(t===u?.28:.18)+(p===q?.60:p%12===q%12?.35:Math.abs(p-q)<=2?.08:0);
      if(gain>credit){best=j;credit=gain;}
    }
    if(best>=0){sum+=credit;last=best;}
  }
  return sum/Math.max(m.length,n.length)+(a.root!=null&&a.root===b.root?.12:0);
}
export function repeatScore(a,b){
  if(!a.length||a.length!==b.length)return 0;
  const attacks=a.flatMap(v=>v.pulses);
  if(attacks.length<4||new Set(attacks.map(p=>p[1])).size<2)return 0;
  return a.reduce((acc,x,i)=>acc+likeness(x,b[i]),0)/a.length;
}
export function detectForm(score){
  const bars=score.bars,patterns=bars.map(features);
  const size=bars.length>=8?4:2;
  const blocks=[],themes=[];
  let active=0;
  for(let i=0;i<bars.length;i+=size){
    const sample=patterns.slice(i,i+size);
    if(!sample.some(f=>f.pulses.length)&&bars.slice(i,i+size).every(b=>!b.notes.length))continue;
    let best=0,group;
    for(const g of themes.slice(-96)){
      const value=repeatScore(g.sample,sample);
      if(value>best&&value>=.74){group=g;best=value;}
    }
    if(!group){group={sample,items:[],label:""};themes.push(group);}
    if(group.items.length===1)group.label=labels[active++]??String(active);
    const part={first:i,last:i+sample.length-1,confidence:best,energy:sample.reduce((v,b)=>v+b.pulses.length,0)};
    group.items.push(part);blocks.push(part);
  }
  const candidates=themes.filter(t=>t.items.length>=2&&t.items[0].energy>=6);
  const hook=candidates.filter(t=>t.items.length>=3&&t.items.slice(1).every(b=>b.confidence>=.82))
    .sort((a,b)=>b.items.length-a.items.length||b.items[0].energy-a.items[0].energy)[0];
  for(const g of themes)g.items.forEach((part,i)=>{
    part.theme=g.label;
    part.occurrence=i;
    part.hook=g===hook;
    part.label=g.label?(i?"Повтор ":"Тема ")+g.label:"Такты "+(part.first+1)+"–"+(part.last+1);
  });
  return blocks;
}
export function sameTheme(parts,first,last){
  const group=parts.find(p=>p.first<=first&&p.last>=last&&p.theme);
  if(!group)return [];
  return parts.filter(p=>p.theme===group.theme&&p!==group)
    .map(p=>({first:p.first+first-group.first,last:p.first+last-group.first}));
}
export function restoreWindow(doc,seconds){
  const index=t=>Math.max(0,Math.min(doc.barCount()-1,doc.barIndexAtBeat(doc.timeMap.secondsToBeat(t))));
  if(!Array.isArray(seconds)||seconds.length!==2||!seconds.every(Number.isFinite)||seconds[1]<=seconds[0])return null;
  return {first:index(seconds[0]),last:index(seconds[1]-.001)};
}
