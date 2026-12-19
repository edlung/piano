// Fixed scores and repeat labels, independent of the detector or any
// model output. Quarter beats here. Timing truth uses the project clock.
import {createTimeMap} from "../../apps/web/src/musical-time.js";
import {pathToFileURL} from "node:url";

export const studies=[
  {id:"rest",beats:4,bpm:92,form:"ABACA",motif:[60,63,null,69],at:[0,.75,2,3]},
  {id:"rearticulate",beats:4,bpm:115,form:"ABA",motif:[66,66,66,69,69],at:[0,.5,1,2,3]},
  {id:"syncopate",beats:4,bpm:102,form:"ABCA",motif:[72,69,63,66],at:[.25,1.5,2.75,3.5]},
  {id:"rubato",beats:3,bpm:77,changes:[119,87],form:"ABA",motif:[60,66,69],at:[0,.75,2]},
  {id:"compound",beats:3,eighths:true,bpm:108,form:"ABACB",motif:[69,66,63,69],at:[0,.5,1.5,2.5]},
  {id:"through",beats:4,bpm:114,form:"ABCDE",motif:[60,69,63,72],at:[0,1,1.75,3]},
];
export function composeStudy(s){
  const {beats,bpm,motif,at,form}=s;
  const tempoEvents=[{beat:0,bpm},...(s.changes??[]).map((bpm,i)=>({beat:(i+1)*4*beats,bpm}))];
  const meterEvents=[{beat:0,numerator:s.eighths?6:beats,denominator:s.eighths?8:4}];
  const total=form.length*4;
  const song={tempoEvents,meterEvents,durationBeats:total*beats};
  const map=createTimeMap(song),notes=[],repeats=[];
  function add(hand,pitch,startBeat,durationBeats){
    notes.push({id:String(notes.length),hand,pitch,startBeat,durationBeats,velocity:hand==="left"?56:80});
  }
  for(let i=0;i<total;i++){
    const index=Math.floor(i/4),block=form.charCodeAt(index)-65;
    if(i%4===0&&form.indexOf(form[index])<index)repeats.push(i);
    add("left",[48,51,54,57][(i+block)%4],i*beats,.62);
    for(const [j,t] of at.entries()){
      if(motif[j]==null)continue;
      const step=(motif[j]-60)/3;
      const degree=(step+Math.floor((i%4)/2)+block*(1+j%3))%5;
      add("right",60+3*degree,i*beats+t,.32);
    }
  }
  const sec=b=>map.beatToSeconds(b);
  const reference=notes.map(n=>[.2+sec(n.startBeat),n.pitch,sec(n.startBeat+n.durationBeats)-sec(n.startBeat)]);
  return {song,map,total,notes,reference,repeats};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(JSON.stringify(Object.fromEntries(studies.map(s=>[s.id,composeStudy(s).reference]))));
}
