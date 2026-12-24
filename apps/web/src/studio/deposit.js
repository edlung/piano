import { listProjects,saveProject } from "../project-store.js";

// New pieces go to the profile's library by themselves. A piece waits in a
// small list on this device until Mac mini has confirmed it, so opening one
// without a network only delays its way there.
const waitingKey=user=>"piano:library:waiting:1:"+user;
const offKey=user=>"piano:library:manual:1:"+user;
const toldKey=user=>"piano:library:told:1:"+user;

function get(key) {
  try {return JSON.parse(localStorage.getItem(key)??"null");}
  catch {return null;}
}
function put(key,value) {
  try {
    if(value==null) localStorage.removeItem(key);
    else localStorage.setItem(key,JSON.stringify(value));
  } catch { /* A private tab may only sync during its lifetime. */ }
}

/** The document as it lies in the drafts of this device, ready for the library. */
export function draftProject(draft,key) {
  const {project,position}=draft;
  return {...project,revision:1,provenance:{...project.provenance,sourceKey:project.provenance?.sourceKey??key,
    lesson:{position,sessions:[]}}};
}
/** What the same file is called wherever it was opened: the id without owner and copy. */
export const sourceKey=id=>/^(?:profile:[^:]+:)?((?:midi|audio|arrangement|project):\d+:[0-9a-f]+)$/.exec(id)?.[1]??null;

/** Refused for good: sending the same piece again would not help. */
const refused=status=>status>=400 && status<500 && ![401,408,425,429].includes(status);

export function createDeposit({app,owner,sync,snapshot,openRemote}) {
  const {doc,state,drafts,notify}=app;
  let running=Promise.resolve();

  const automatic=()=>Boolean(owner()) && !get(offKey(owner()));
  function setAutomatic(on) {
    put(offKey(owner()),on?null:1);
    if(!on) put(waitingKey(owner()),null);
  }
  const waiting=user=>{const rows=get(waitingKey(user));return Array.isArray(rows)?rows:[];};
  const settled=(user,local)=>{
    const rest=waiting(user).filter(row=>row.local!==local);
    put(waitingKey(user),rest.length?rest:null);
  };

  /** A piece has just been opened: `separate` is a copy made on purpose. */
  function offer(local,key,separate=false) {
    if(!automatic() || sync.known(local)) return;
    const user=owner();
    put(waitingKey(user),[...waiting(user).filter(row=>row.local!==local),{local,key,separate}].slice(-50));
    void flush();
  }

  async function send(user,{local,key,separate},shelf) {
    const twin=!separate && key && shelf.find(row=>row.sourceKey===key);
    const current=state.currentRecentId===local;
    if(twin) {
      settled(user,local);
      if(current) notify("«"+twin.title+"» уже есть в библиотеке на Mac mini.",{
        action:{label:"Открыть оттуда",run:()=>openRemote(twin.id)}});
      return;
    }
    const revision=doc.revision,song=doc.song;
    const draft=current?null:await drafts.read(local);
    if(!current && !draft) {settled(user,local);return;}
    const data=draft?draftProject(draft,key):{...snapshot(),revision:1};
    const result=await saveProject(data);
    if(!result.ok || !result.id) throw Error("Not saved");
    shelf.push({id:result.id,title:data.song.title,sourceKey:data.provenance.sourceKey});
    settled(user,local);
    if(owner()!==user) return;
    if(state.currentRecentId===local && doc.song===song) {
      sync.bind(result.id,data.documentId,1);
      // Edits made while the first copy was on its way.
      if(doc.revision!==revision) sync.schedule();
    } else sync.record({local,source:data.documentId,id:result.id,documentId:data.documentId,revision:1});
    if(!get(toldKey(user))) {
      put(toldKey(user),1);
      notify("Новые пьесы сами попадают в библиотеку на Mac mini. Это можно изменить в «Моих пьесах».");
    }
  }

  async function run() {
    const user=owner();
    if(!user || !waiting(user).length) return;
    const shelf=await listProjects();
    for(const row of waiting(user)) {
      if(owner()!==user) return;
      if(sync.known(row.local)) {settled(user,row.local);continue;}
      try {await send(user,row,shelf);}
      catch(error) {
        if(!refused(error.status)) throw error;
        settled(user,row.local);
        notify("Mac mini не принял пьесу. Она осталась на этом устройстве.",{type:"error"});
      }
    }
  }
  /** Without a network the list simply waits for the next occasion. */
  function flush() {
    const locked=async()=>{
      if(navigator.locks?.request) await navigator.locks.request("piano-deposit",run);
      else await run();
    };
    running=running.then(locked).catch(()=>{});
    return running;
  }
  /** Something else that saves pieces, once those on their way have arrived. */
  function turn(task) {
    const done=running.then(task);
    running=done.then(()=>{},()=>{});
    return done;
  }
  window.addEventListener("online",()=>void flush());
  document.addEventListener("visibilitychange",()=>{if(!document.hidden) void flush();});

  /** Pieces opened here before signing in, which the profile does not have yet. */
  async function guests(shelf) {
    const have=new Set(shelf.map(row=>row.sourceKey).filter(Boolean));
    const rows=[];
    for(const entry of await app.recent.guests()) {
      const draft=await drafts.read(entry.id);
      // Its own id serves a copy whose file is unknown: it must not move twice.
      const key=draft?.project.provenance?.sourceKey??sourceKey(entry.id)??entry.id;
      if(have.has(key)) continue;
      if(draft && (entry.kind!=="example" || draft.dirty)) rows.push({entry,key,draft});
    }
    return rows;
  }
  /** @returns {Promise<number>} how many have arrived */
  async function carry(rows) {
    let done=0;
    for(const {key,draft} of rows) {
      const result=await saveProject(draftProject(draft,key));
      if(!result.ok) throw Error("Not saved");
      done++;
    }
    return done;
  }
  return {offer,flush,turn,automatic,setAutomatic,guests,carry};
}
