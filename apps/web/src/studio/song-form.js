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
// Use note-bearing anchors instead of a grid of four-bar downbeats. Keep
// recent matches bounded even in long pieces with a repeated ostinato.
function locate(patterns,legacy){
  const byOpening=new Map(),pairs=[];
  const similarity=(a,b)=>likeness(patterns[a],patterns[b]);
  const min=patterns.length>=8?3:2;
  for(const [j,bar] of patterns.entries()){
    if(!bar.pulses.length)continue;
    const key=bar.beats+"-"+bar.pulses[0][1];
    const bucket=byOpening.get(key)??[];
    for(const i of bucket){
      if(j-i<min||similarity(i,j)<.74)continue;
      if(i>0&&similarity(i-1,j-1)>=.74&&j-i>min)continue;
      let length=1,total=similarity(i,j),weak=0;
      const limit=Math.min(j-i,patterns.length-j,16);
      while(length<limit){
        const value=similarity(i+length,j+length);
        if(value<.68){
          if(weak||value<.3||length+1>=limit||similarity(i+length+1,j+length+1)<.82)break;
          weak++;
        }
        total+=value;length++;
      }
      // Two near-identical bars can anchor a short cadence, but a
      // solitary shared prefix cannot establish a recurring section.
      const varied=!legacy&&length>=2&&length<limit&&total/length>=.90&&
        patterns[i+length].root!=null&&patterns[i+length].root===patterns[j+length].root&&
        patterns[i+length].beats===patterns[j+length].beats&&
        Math.min(patterns[i+length].pulses.length,patterns[j+length].pulses.length)>=1&&
        Math.min(patterns[i+length].pulses.length,patterns[j+length].pulses.length)*3<=
          Math.max(patterns[i+length].pulses.length,patterns[j+length].pulses.length)*2;
      if((length<min&&!varied)||total/length<.77)continue;
      const sample=patterns.slice(i,i+length);
      const confidence=repeatScore(sample,patterns.slice(j,j+length));
      if(confidence<.77)continue;
      const lastA=patterns[i+length],lastB=patterns[j+length];
      // Preserve a short varied ending without absorbing an unrelated bar.
      let ending=false;
      if(varied||length<limit&&length>=3&&lastA?.pulses.length&&lastB?.pulses.length&&
        lastA.root===lastB.root&&lastA.beats===lastB.beats&&
        Math.min(lastA.pulses.length,lastB.pulses.length)<=Math.max(lastA.pulses.length,lastB.pulses.length)/2){
        ending=true;length++;
      }
      pairs.push({i,j,length,ending,confidence});
    }
    bucket.push(j);
    if(bucket.length>48)bucket.shift();
    byOpening.set(key,bucket);
  }
  return pairs.sort((a,b)=>b.length*b.confidence-a.length*a.confidence||a.i-b.i||a.j-b.j);
}

// Two back-to-back cycles can contain separate phrases. A long break
// between cycles suggests a standalone reprise instead. Leave ambiguous
// subdivisions visible for review and never change saved dynamics.
function subdivisions(pair,patterns){
  const {i,j,length:n,ending}=pair;
  const gap=j-i-n;
  if(n<6||gap>1||gap===1&&patterns[j-1].pulses.length||pair.confidence<.88)return [pair];
  let best=null,rating=-Infinity;
  for(let k=3;k<=Math.min(8,n-2);k++){
    const tail=n-k;
    if(tail>8||tail<3&&(!ending||k%4!==0))continue;
    const strong=(a,len)=>repeatScore(patterns.slice(i+a,i+a+len),patterns.slice(j+a,j+a+len));
    const core=tail-Number(ending);
    if(strong(0,k)<.88||(core===1?likeness(patterns[i+k],patterns[j+k]):strong(k,core))<.85)continue;
    const edge=(p)=>1-likeness(patterns[p-1],patterns[p]);
    const contrast=(edge(i+k)+edge(j+k))/2;
    // Use the repeated pitch as a boundary cue only for a varied ending.
    // Short varied cadences often follow a complete four-bar phrase.
    const pulses=patterns[i+k].pulses;
    const pivot=pulses[0]?.[0]===0&&patterns[i+k-1].pulses.at(-1)?.[1]===pulses[0]?.[1];
    // A full closing phrase is a useful prior for a repeated cycle beginning
    // on the downbeat. After an anacrusis keep the opening grid instead.
    const closing=i===0&&!ending;
    const fit=contrast+(closing?.08:.32)*Number(k%4===0)+(closing?.48:.10)*Number(tail%4===0)+
      .32*Number(pivot&&ending)+.30*Number(tail===2)-.09*Math.abs(k-tail);
    if(contrast<.26||fit<=rating)continue;
    rating=fit;best=k;
  }
  if(!best)return [pair];
  return [{...pair,length:best,ending:false,boundary:true},
    {...pair,i:i+best,j:j+best,length:n-best,boundary:true}];
}

export function detectForm(score,legacy=false){
  const bars=score.bars,patterns=bars.map(features);
  const slots=new Array(bars.length),themes=[];
  const free=(i,n)=>!slots.slice(i,i+n).some(Boolean);
  function add(first,n,group,confidence,ending=false,boundary=false){
    const energy=patterns.slice(first,first+n).reduce((v,p)=>v+p.pulses.length,0);
    const part={first,last:first+n-1,confidence,energy,ending,boundary};
    slots.fill(part,first,first+n);
    group.push(part);
  }
  const candidates=locate(patterns,legacy);
  for(const {i,j,length,confidence,ending,boundary=false} of legacy?candidates:candidates.flatMap(p=>subdivisions(p,patterns))){
    if(!free(j,length))continue;
    let group=themes.find(items=>items[0].first===i&&items[0].last===i+length-1);
    if(!group){
      if(!free(i,length))continue;
      group=[];themes.push(group);add(i,length,group,confidence,false,boundary);
    }
    add(j,length,group,confidence,ending,boundary);
  }
  themes.sort((a,b)=>a[0].first-b[0].first);
  const hook=themes.filter(g=>g.length>=3&&g[0].energy>=6&&g.every(b=>b.confidence>=.82))
    .sort((a,b)=>b.length-a.length||b[0].energy-a[0].energy)[0];
  // Compare the complete two-hand score on its own tick grid, including rests.
  const signature=bar=>JSON.stringify([tick(bar.b-bar.a),bar.notes.map(n=>
    [n.hand,n.pitch,tick(n.startBeat-bar.a),tick(n.durationBeats)]).sort()]);
  const signatures=bars.map(signature);
  themes.forEach((group,k)=>group.sort((a,b)=>a.first-b.first).forEach((p,i)=>{
    if(i){
      p.common=0;
      while(p.first+p.common<=p.last&&signatures[group[0].first+p.common]===signatures[p.first+p.common])p.common++;
      p.exact=p.first+p.common>p.last;
    }
    p.theme=labels[k]??String(k+1);p.occurrence=i;p.hook=group===hook;
    p.label=(i?"Повтор ":"Тема ")+p.theme+(p.ending?" · вариация":"")+(p.boundary?" · уточните границу":"");
  }));
  const blocks=[];
  for(let i=0;i<bars.length;){
    if(slots[i]){blocks.push(slots[i]);i=slots[i].last+1;continue;}
    const first=i;
    while(i<bars.length&&!slots[i]&&i-first<4)i++;
    if(bars.slice(first,i).some(b=>b.notes.length))
      blocks.push({first,last:i-1,theme:"",occurrence:0,hook:false,confidence:0,
        label:first+1===i?"Такт "+i:"Такты "+(first+1)+"–"+i});
  }
  return blocks;
}
export function sameTheme(parts,first,last){
  const group=parts.find(p=>p.first<=first&&p.last>=last&&p.theme);
  if(!group)return [];
  return parts.filter(p=>p.theme===group.theme&&p!==group&&p.last-p.first>=last-group.first)
    .map(p=>({first:p.first+first-group.first,last:p.first+last-group.first}));
}
export function restoreWindow(doc,seconds){
  const index=t=>Math.max(0,Math.min(doc.barCount()-1,doc.barIndexAtBeat(doc.timeMap.secondsToBeat(t))));
  if(!Array.isArray(seconds)||seconds.length!==2||!seconds.every(Number.isFinite)||seconds[1]<=seconds[0])return null;
  return {first:index(seconds[0]),last:index(seconds[1]-.001)};
}

// Retain the accents used to generate saved 1.7 accompaniment.
export function legacyForm(score){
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
