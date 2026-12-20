import {describeFlow} from "./flow-report.js";

// Persist only indices in the pinned score. No performance time, raw pitch or rendered text.
const fields=["bar","missed","beats","first","back","streak","again","hand","longest",
  "longestBar","longestBeats","stable","stableBar"];
const count=n=>Number.isInteger(n)&&n>=0&&n<=1000000;
const hands=["left","right","both"];
const optional=["beats","first","back","longestBeats","stable","stableBar"];
function valid(g){
  return g&&Object.keys(g).length===fields.length&&fields.every(k=>{
    if(k==="hand")return hands.includes(g.hand);
    if(k==="again")return typeof g[k]==="boolean";
    return count(g[k])||g[k]===null&&optional.includes(k);
  })&&g.missed>0&&g.longest>=g.missed&&
    (g.first==null)===(g.back==null)&&(g.stable==null)===(g.stableBar==null);
}
export function compact(f){
  if(!f||f.longestBar==null)return null;
  const list=[f,...(f.voices??[])].map(g=>Object.fromEntries(fields.map(k=>[k,g[k]])));
  return checkFlow(list)?list:null;
}
export function checkFlow(list){
  return Array.isArray(list)&&list.length>0&&list.length<=3&&list.every(valid)&&
    new Set(list.map(g=>g.hand)).size===list.length;
}
export function expand(list){
  if(!checkFlow(list))throw Error("Некорректный отчёт");
  const [focus,...voices]=list;
  return {...focus,voices,text:(focus.hand!=="both"?"Общей остановки не было. ":"")+list.map(describeFlow).join(" ")};
}
export function validEntry(e){
  const r=e.returnTo;
  if(r!==undefined&&(!r||Object.keys(r).length!==4||!count(r.first)||!count(r.last)||r.first>r.last||
    r.last-r.first>7||!hands.includes(r.hand)||!["part","bridge","chain","whole"].includes(r.mode)))return false;
  if(e.kind==="review"){
    const a=e.reports;
    return Array.isArray(a)&&a.length>0&&a.length<=3&&a.every(v=>v&&Object.keys(v).length===2&&
      count(v.slot)&&v.slot<=2&&checkFlow(v.flow))&&new Set(a.map(v=>v.slot)).size===a.length;
  }
  if(e.reports!==undefined)return false;
  if(e.guide!==undefined&&(!count(e.guide)||e.guide>15))return false;
  return (r===undefined&&e.guide===undefined)||["flowStart","flowWin","flowMiss","flowLater"].includes(e.kind);
}
// One immutable, independently paged record per recital. 2.6 can still read the recital.
export function reportsFor(history,sent){
  const out=[];
  for(const run of history){
    if(!run.id||sent.has(run.id)||!run.rows.every(row=>row.ref?.remote))continue;
    const reports=run.rows.map((row,slot)=>({slot,flow:compact(row.flow)})).filter(v=>v.flow);
    if(!reports.length)continue;
    const {docId,edition,tempo,reading}=run.rows[reports[0].slot].ref;
    out.push({uid:run.id,ref:{docId,edition,tempo,reading},at:run.at,day:new Date(run.at).toISOString().slice(0,10),
      kind:"review",first:0,last:0,hand:"both",tempo,bridge:false,hold:false,index:0,parents:[],when:"",reports});
  }
  return out;
}
export function enrich(history,fragments){
  const facts=new Map();
  for(const e of fragments??[])if(e.kind==="review")facts.set(e.uid,e);
  if(!facts.size)return history;
  return history.map(h=>{
    const data=facts.get(h.id);
    if(!data||data.at!==h.at)return h;
    const rows=h.rows.slice();
    for(const {flow,slot} of data.reports)if(rows[slot]&&!rows[slot].flow)rows[slot]={...rows[slot],flow:expand(flow)};
    return {...h,rows};
  });
}
