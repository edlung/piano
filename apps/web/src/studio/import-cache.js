import { table } from "./storage.js";
import { getStoredUser,isAuthenticated } from "../auth-client.js";
import { attachSource } from "./source.js";

const database=table("transcriptions-v2");
export function scope() {
  return isAuthenticated()?getStoredUser()?.user_id ?? "unknown":"local";
}
export async function fingerprint(file,backend,band=false,start=0,end=null) {
  if(!file?.arrayBuffer || file.size>100*1024*1024 || typeof indexedDB==="undefined" || !globalThis.crypto?.subtle) return null;
  const owner=scope();
  try {
    const digest=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
    const hex=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
    return JSON.stringify([backend==="ensemble"?"analysis-6":"analysis-3",owner,backend,!!band,start??0,end,hex]);
  } catch {return null;}
}
export function withSource(result,file,start=0,end=null,key=null) {
  if(key && result.timelineTrack && file) {
    const digest=JSON.parse(key).at(-1);
    result.timelineTrack.analysis??={};
    result.timelineTrack.analysis.sourceProof={digest,start:start??0,end};
  }
  if(file?.name && result.timelineTrack) result.timelineTrack.name=file.name.replace(/\.[^.]+$/,"").trim()||"Запись";
  attachSource(result,file,start,end);
  return result;
}
export async function cached(key) {
  if(!key || JSON.parse(key)[1]!==scope()) return null;
  const row=await database.get(key).catch(()=>null);
  if(!row?.track?.notes?.length || row.owner!==scope() || Date.now()-row.created>30*86400000) return null;
  return {jobId:row.jobId,timelineTrack:row.track,analysis:row.analysis,fromCache:true};
}
export async function rememberImport(key,result) {
  if(!key || JSON.parse(key)[1]!==scope() || !result.timelineTrack?.notes?.length) return;
  try {
    await database.put({id:key,created:Date.now(),jobId:result.jobId,owner:scope(),track:result.timelineTrack,analysis:result.analysis});
    const rows=(await database.all()).filter(r=>r.owner===scope()).sort((a,b)=>b.created-a.created);
    for(const old of rows.slice(8)) await database.remove(old.id);
  } catch { /* The regular import and local draft work without a cache. */ }
}
export async function clearImports() {
  for(const row of await database.all()) if(row.owner===scope()) await database.remove(row.id);
}
