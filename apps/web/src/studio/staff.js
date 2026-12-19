// A conservative reader for a straight, cropped, single staff with filled
// noteheads. Refuse ambiguous geometry. No camera, network or stored image.
const group=(values,threshold)=>{
  const runs=[];
  for(let j=0;j<values.length;j++){
    if(values[j]<threshold)continue;
    const first=j;
    while(j+1<values.length&&values[j+1]>=threshold)j++;
    runs.push({first,last:j,center:(j+first)/2,width:j-first+1});
  }
  return runs;
};
const pitch=(step,bass)=>{
  const index=(bass?4:2)+step;
  return (bass?43:64)+Math.floor(index/7)*12+[0,2,4,5,7,9,11][(index%7+7)%7]-(bass?7:4);
};

export function readStaff(pixels,w,h,count,bass=false) {
  if(count<2||count>4||w*h*4!==pixels.length)return null;
  const rows=new Uint32Array(h);
  const ink=new Uint8Array(w*h);
  for(let i=0;i<ink.length;i++){
    const at=i*4;
    if(pixels[at+3]>120 && pixels[at]+pixels[at+1]+pixels[at+2]<430){
      ink[i]=1;rows[Math.floor(i/w)]++;
    }
  }
  const lines=group(rows,w*.48);
  if(lines.length!==5)return null;
  const top=lines[0].center,base=lines[4].center,unit=(base-top)/4;
  if(unit<6||unit>w/16||lines.some((l,i)=>Math.abs(l.center-top-i*unit)>unit*.12||l.width>unit*.29))return null;
  const low=Math.max(0,Math.floor(top-unit*1.8)),high=Math.min(h-1,Math.ceil(base+unit*1.8));
  const stems=new Uint16Array(w);
  for(let x=0;x<w;x++)for(let y=Math.ceil(top);y<=base;y++)stems[x]+=ink[y*w+x];
  const limits=group(stems,unit*3.65).map(line=>line.center);
  if(limits.length===count-1)limits.unshift(0);
  if(limits.length===count&&limits[0]<w*.25)limits.push(w-1);
  if(limits.length!==count+1)return null;
  const dark=new Uint16Array(w);
  for(let y=low;y<=high;y++){
    if(lines.some(l=>y>=l.first&&y<=l.last))continue;
    for(let x=0;x<w;x++)dark[x]+=ink[y*w+x];
  }
  const result=[];
  for(let k=0;k<count;k++){
    const start=limits[k],end=limits[k+1];
    const marks=group(dark,unit*.42).filter(c=>c.center>start+.5*unit&&c.center<end-.5*unit);
    const notes=[];
    for(const c of marks){
      if(c.width<unit*.55||c.width>unit*1.72)continue;
      let mass=0,weighted=0;
      const values=[];
      for(let y=low;y<=high;y++){
        if(lines.some(l=>y>=l.first&&y<=l.last))continue;
        let n=0;
        for(let x=c.first;x<=c.last;x++)n+=ink[y*w+x];
        if(n>=unit*.41){mass+=n;weighted+=n*y;values.push(y);}
      }
      if(mass<unit*unit*.24||values.at(-1)-values[0]>unit*1.2)continue;
      const y=weighted/mass,pos=(base-y)*2/unit,step=Math.round(pos);
      if(Math.abs(pos-step)>.38||step< -3||step>11)return null;
      notes.push({pitch:pitch(step,bass),x:c.center,y,r:unit*.8});
    }
    if(!notes.length||notes.length>24)return null;
    result.push(notes);
  }
  return result;
}
