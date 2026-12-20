// Independent section labels, frozen before changing the detector or audio
// filter. A letter plus a number gives a motif and its length in bars.
// A dash is a rest. A star changes the final bar of a repeated theme.
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {pathToFileURL} from "node:url";
/** @type {Array<[string,string,number,number]>} */
export const pieces=[
  ["pickup","X1 A4 B3 A4",109,4],
  ["split","A6 B3 A6*",114,4],
  ["dotted","X2 A3 -1 B4 A3",98,3],
  ["turn","X1 A5 B2 A5*",118,4],
  ["breath","A4 -2 B3 A4 -1 A4",106,4],
  ["pulse","X1 A4 B3 A4 B3",97,3],
  ["river","X3 A5 B4 C3",121,4],
  ["stream","X2 D4 A3 C4 E3",91,3],
];
export function study([id,form,bpm,meter]){
  const events=[{beat:0,bpm}];
  if(id==="pulse"||id==="split")events.push({beat:meter*6,bpm:84},{beat:meter*10,bpm:120});
  const song={tempoEvents:events,meterEvents:[{beat:0,numerator:meter,denominator:4}]};
  const map=createTimeMap(song);
  const notes=[],sections=[],truth=[],initial=new Map();
  let total=0;
  const add=(startBeat,pitch,durationBeats,hand)=>notes.push({
    id:"s"+notes.length,startBeat,pitch,durationBeats,hand,velocity:hand==="left"?63:82});
  for(const token of form.split(" ")){
    const theme=token[0],size=Number(token[1]);
    const start=total;
    total+=size;
    if(theme==="-")continue;
    if(initial.has(theme))truth.push([initial.get(theme),start,size]);
    else initial.set(theme,start);
    sections.push([theme,start,size]);
    let state=(theme.charCodeAt(0)*3517+id.charCodeAt(0)*751)>>>0;
    const pick=m=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return (state>>>12)%m;};
    for(let i=0;i<size;i++){
      const bar=(start+i)*meter,short=i===size-1&&token.endsWith("*");
      const pickup=theme==="X"&&i===0;
      if(!pickup)add(bar,48+3*pick(4),.72,"left");
      for(let j=0;j<meter;j++){
        const p=60+3*pick(5);
        if(pickup&&j<meter-1||short&&j>1)continue;
        const off=pick(3)===1?.25:0;
        add(bar+j+off,short?60+(p-57)%15:p,.36,"right");
      }
    }
  }
  song.durationBeats=total*meter;
  const sec=b=>map.beatToSeconds(b);
  const reference=notes.map(n=>[.2+sec(n.startBeat),n.pitch,sec(n.startBeat+n.durationBeats)-sec(n.startBeat)]);
  return {id,notes,song,total,map,truth,sections,reference};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(JSON.stringify(Object.fromEntries(pieces.map(p=>[p[0],study(p).reference]))));
}
