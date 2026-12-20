// Two independent pending exercises against a large acknowledged programme.
// The API transactions and real browser sync are covered separately.
import assert from "node:assert/strict";
import {exchange} from "../../apps/web/src/studio/programme-sync.js";
import {submission,combine,reference} from "../../apps/web/src/studio/programme-events.js";
import {positionOf} from "../../apps/web/src/studio/fragment-events.js";
const id=()=>crypto.randomUUID();
const score={reading:false,tempo:100,notes:[{pitch:60,velocity:91,startBeat:1}]};
const piece={title:"Luna",remote:"a".repeat(32),docId:id(),edition:"frozen",score};
const ref=reference(piece),{docId,edition,reading,tempo}=ref;
const line=[piece],key=id();
const row={ref,status:"full",hits:6,expected:6,extras:0,accuracy:100,rhythm:95,issues:[]};
const history=Array.from({length:2000},(_,i)=>({id:id(),at:i+1,rows:[row]}));
const exercises=[0,1,2].map(first=>({first,last:first,hand:"both",bridge:false}));
const wins=[0,1].map(i=>({...exercises[i],uid:id(),kind:"win",day:"2026-12-20",at:3000+i,parents:[],
  ref:{docId,edition,reading,tempo},tempo:i===0?60:100,index:i+1,hold:false,when:""}));
const base={programId:key,name:"Вечер",revision:1,history,line,steps:[]};
const known=submission(base);
let bytes=0;
for(const order of [[0,1],[1,0]]){
  const log=new Map();
  const clients=wins.map(win=>({...base,catalogue:[known],fragments:[win],played:[{pitch:76}]}));
  let drop=true;
  const send=async(url,opts)=>{
    const {cursors,item,fragments,positions}=JSON.parse(opts.body);
    assert.equal(cursors[key].h,2000);
    assert.equal(item?.history.length??0,0);
    assert.equal(fragments.length,item?1:0);
    bytes=Math.max(bytes,Buffer.byteLength(opts.body));
    assert(bytes<=4096);
    assert(!/played|audio|velocity|startBeat|pitch|\bnotes\b/.test(opts.body));
    for(const mark of fragments)log.set(mark.uid,mark);
    if(drop){drop=false;throw Error("Reply lost");}
    const delta=[...log.values()].slice(positions[key]?.offset??0);
    return {items:[{...known,history:[],steps:[]}],fragments:{[key]:delta}};
  };
  const deliver=async(i,upload=true)=>{
    const old=clients[i],sync=await exchange(send,old,upload?old:null,()=>true);
    clients[i]={...combine(old,sync.items[0]),catalogue:sync.items};
  };
  await assert.rejects(deliver(order[0]),/Reply lost/);
  for(const i of order)await deliver(i);
  for(const i of order)await deliver(i,false);
  for(const client of clients){
    assert.equal(client.history.length,2000);
    assert.deepEqual(client.fragments,wins);
    const view=positionOf(client.fragments,exercises,100);
    assert.deepEqual([view.done,view.target,view.conflicts.length],[2,1,2]);
  }
}
console.log("Two orders, dropped response, retry and 2000 prior runs · max bytes",bytes);
