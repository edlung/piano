// Round-trip strictly synthetic fragment history in memory, without any API or file writes.
import {randomUUID} from "node:crypto";
import {packHistory,unpackHistory} from "../../apps/web/src/studio/programme-periods.js";
const docId=randomUUID(),edition="a",tempo=100,reading=false;
const ref={docId,edition,tempo,reading};
const line=[{title:"Luna",remote:null,docId,edition,score:{tempo,reading}}];
const fragments=[];
for(let i=0;i<65536;i++){
  const parent=fragments.at(-1)?.uid;
  fragments.push({ref,uid:randomUUID(),at:Date.parse("2026-12-20T12:00Z")+i,day:"2026-12-20",
    kind:i%2?"win":"move",tempo,first:0,last:2,hand:"both",index:0,hold:false,bridge:false,
    when:"",parents:parent?[parent]:[]});
  if(![32766,32767,32768,65535].includes(i))continue;
  const exported=JSON.stringify(packHistory({line,history:[],steps:[],fragments}));
  const target={line,history:[],steps:[]};
  let received;
  try{
    received=unpackHistory(JSON.parse(exported),target).fragments.length;
  }catch(error){
    received=error.message;
  }
  if(received!==fragments.length)throw Error(String(received));
  console.log("events",fragments.length,"bytes",Buffer.byteLength(exported),"read",received);
}
