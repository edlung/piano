import assert from "node:assert/strict";
import { matches,pieceMidi,savedWhen } from "../apps/web/src/studio/shelf-list.js";
import { createDeposit,draftProject,sourceKey } from "../apps/web/src/studio/deposit.js";
import { parseMidi } from "../apps/web/src/midi.js";
import { buildProjectSnapshot } from "../apps/web/src/project-store.js";

// Finding a piece: any case, any order of words, ё as е, nothing typed.
assert.ok(matches("Лунная соната — Бетховен","бетховен лун"));
assert.ok(matches("Полёт шмеля","полет"));
assert.ok(matches("Etude",""));
assert.ok(!matches("Лунная соната","вальс"));

// When it was saved, as one would say it.
{
  const now=new Date(2026,0,1,9,30);
  assert.equal(savedWhen(new Date(2026,0,1,8,5),now),"сегодня, 08:05");
  assert.equal(savedWhen(new Date(2025,11,31,23,59),now),"вчера, 23:59");
  assert.equal(savedWhen(new Date(2026,11,24),new Date(2026,11,30)),"24 декабря");
  assert.match(savedWhen(new Date(2024,4,9),now),/^9 мая 2024/);
  assert.equal(savedWhen("",now),"");
}

// The same file has the same key in any profile and in none.
assert.equal(sourceKey("midi:120:ab12"),"midi:120:ab12");
assert.equal(sourceKey("profile:u-1:midi:120:ab12"),"midi:120:ab12");
assert.equal(sourceKey("midi:120:ab12-0f0e"),null);
assert.equal(sourceKey("example:5:ab"),null);

const notes=pitch=>[0,1,2].map(startBeat=>({id:pitch+":"+startBeat,pitch,startBeat,durationBeats:.9,velocity:80}));
const song={title:"Etude",notes:notes(60),tracks:[],tempoEvents:[{beat:0,bpm:90}],timeSignature:{numerator:3,denominator:4}};
const project=buildProjectSnapshot({song,arrangement:{rightHand:notes(67),leftHand:notes(43),practiceChunks:[]},
  documentId:"doc-1",revision:4,provenance:{sourceKey:"midi:9:aa"}});

// The download holds the notes as they are played now, not those of the file.
{
  const midi=parseMidi(pieceMidi(project).buffer);
  assert.deepEqual([...new Set(midi.notes.map(n=>n.pitch))].sort(),[43,67]);
  assert.throws(()=>pieceMidi({song:null}));
}
// A piece saved from its draft starts at the first revision and keeps its place.
{
  const data=draftProject({project,position:{beat:7}},"midi:1:bb");
  assert.equal(data.revision,1);
  assert.equal(data.provenance.sourceKey,"midi:9:aa");
  assert.deepEqual(data.provenance.lesson,{position:{beat:7},sessions:[]});
}

// --- new pieces find their way to the library ------------------------------------

const store=new Map();
const globals={
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>void store.set(k,v),removeItem:k=>void store.delete(k)},
  window:{addEventListener(){}},document:{addEventListener(){},hidden:false},
};
const before={};
for(const [name,value] of Object.entries({...globals,fetch:null})) {
  before[name]=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
}
store.set("piano_auth_token","t");store.set("piano_auth_user",JSON.stringify({user_id:"u",username:"u"}));

function setUp({shelf=[],fail=null}={}) {
  for(const key of [...store.keys()]) if(key.startsWith("piano:library")) store.delete(key);
  const seen={posts:[],bound:[],recorded:[],told:[],fail};
  /** @type {any} */(globalThis).fetch=async(url,options={})=>{
    if(seen.fail==="offline") throw new TypeError("Failed to fetch");
    if(options.method==="POST") {
      if(seen.fail) return new Response(JSON.stringify({detail:"no"}),{status:Number(seen.fail)});
      seen.posts.push(JSON.parse(options.body));
      return new Response(JSON.stringify({ok:true,id:"p"+seen.posts.length}));
    }
    return new Response(JSON.stringify(shelf));
  };
  const links=new Set();
  const app=/** @type {any} */({
    doc:{revision:4,song},state:{currentRecentId:"profile:u:midi:9:aa"},
    drafts:{read:async id=>id.includes("gone")?null:id.includes("copy")
      ?{project:{...project,provenance:{}},position:{beat:1}}:{project,position:{beat:1}}},
    notify:(text,options)=>seen.told.push({text,...options}),
    recent:{guests:async()=>[{id:"midi:9:aa",kind:"midi"},{id:"midi:7:cc-old-copy",kind:"midi"},{id:"example:1:d",kind:"example"}]},
  });
  const deposit=createDeposit({app,owner:()=>"u",snapshot:()=>structuredClone(project),openRemote:id=>seen.told.push({opened:id}),
    sync:{known:id=>links.has(id),bind:(...a)=>{seen.bound.push(a);links.add(app.state.currentRecentId);},
      record:r=>{seen.recorded.push(r);links.add(r.local);},schedule(){}}});
  return {app,deposit,seen};
}
const waiting=()=>JSON.parse(store.get("piano:library:waiting:1:u")??"[]");
const HERE="profile:u:midi:9:aa";

try {
  // The open piece is saved, linked, and the profile is told once.
  {
    const {deposit,seen}=setUp();
    deposit.offer(HERE,"midi:9:aa");await deposit.flush();
    assert.equal(seen.posts.length,1);
    assert.equal(seen.posts[0].revision,1);
    assert.deepEqual(seen.bound,[["p1","doc-1",1]]);
    assert.equal(seen.told.length,1);
    deposit.offer(HERE,"midi:9:aa");await deposit.flush();
    assert.equal(seen.posts.length,1,"a linked piece is not sent again");
    assert.deepEqual(waiting(),[]);
  }
  // Without a network it waits, and goes from its draft when another is open.
  {
    const {app,deposit,seen}=setUp({fail:"offline"});
    deposit.offer(HERE,"midi:9:aa");await deposit.flush();
    assert.equal(waiting().length,1);
    seen.fail=null;app.state.currentRecentId="profile:u:midi:1:ff";
    await deposit.flush();
    assert.equal(seen.posts.length,1);
    assert.deepEqual(seen.recorded.map(r=>[r.local,r.id,r.documentId]),[[HERE,"p1","doc-1"]]);
    assert.deepEqual(seen.bound,[]);
    assert.deepEqual(waiting(),[]);
  }
  // Already there from another device: it is offered, not doubled. A copy made on purpose is saved.
  {
    const shelf=[{id:"far",title:"Etude",sourceKey:"midi:9:aa"}];
    const {deposit,seen}=setUp({shelf});
    deposit.offer(HERE,"midi:9:aa");await deposit.flush();
    assert.equal(seen.posts.length,0);
    seen.told[0].action.run();
    assert.deepEqual(seen.told[1],{opened:"far"});
    deposit.offer(HERE,"midi:9:aa",true);await deposit.flush();
    assert.equal(seen.posts.length,1);
  }
  // Refused for good: said once, not repeated for ever. A draft that is gone is let go.
  {
    const {deposit,seen}=setUp({fail:"422"});
    deposit.offer(HERE,"midi:9:aa");await deposit.flush();
    assert.equal(seen.told.at(-1).type,"error");
    assert.deepEqual(waiting(),[]);
    deposit.offer("profile:u:gone","midi:3:ab");await deposit.flush();
    assert.deepEqual(waiting(),[]);
  }
  // The button pressed meanwhile waits, and finds the piece already there.
  {
    const {app,deposit,seen}=setUp();
    deposit.offer(HERE,"midi:9:aa");
    const linked=await deposit.turn(async()=>seen.bound.length);
    assert.equal(linked,1);
    await assert.rejects(deposit.turn(async()=>{throw Error("no");}));
    app.state.currentRecentId="profile:u:midi:2:dd";
    deposit.offer(app.state.currentRecentId,"midi:2:dd");await deposit.flush();
    assert.equal(seen.posts.length,2,"a failure does not stop the queue");
  }
  // Switched off: nothing leaves the device.
  {
    const {deposit,seen}=setUp();
    deposit.setAutomatic(false);
    assert.equal(deposit.automatic(),false);
    deposit.offer(HERE,"midi:9:aa");await deposit.flush();
    assert.equal(seen.posts.length,0);
    deposit.setAutomatic(true);
    assert.equal(deposit.automatic(),true);
  }
  // Pieces from before signing in: untouched examples and those already there are left out.
  {
    const {deposit,seen}=setUp();
    const rest=await deposit.guests([{sourceKey:"midi:9:aa"}]);
    assert.deepEqual(rest.map(row=>row.key),["midi:7:cc-old-copy"],"the draft says which file it was");
    const rows=await deposit.guests([]);
    assert.equal(rows.length,2);
    assert.equal(await deposit.carry(rows),2);
    assert.equal(seen.posts.length,2);
    const there=seen.posts.map(data=>({sourceKey:data.provenance.sourceKey}));
    assert.deepEqual(await deposit.guests(there),[],"nothing moves twice");
  }
} finally {
  for(const [name,descriptor] of Object.entries(before))
    if(descriptor) Object.defineProperty(globalThis,name,descriptor); else delete globalThis[name];
}
console.log("Shelf tests passed.");
