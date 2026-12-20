import {withPlan} from "../piano-migration.js";
import {scope} from "./import-cache.js";
import {layoutFor} from "./lesson-path.js";
import {colors,defaults} from "./arranger-style.js";
import {learner} from "./learner.js";
import {speedFor} from "./speed-record.js";
import {previous} from "./journal.js";
import {applyEdits} from "./piano-edits.js";
import {restoreVersions} from "./piano-history.js";

const personal=()=>"piano:hands:17:"+scope();
const clamp=(v,lo,hi,fallback)=>Number.isInteger(v)&&v>=lo&&v<=hi?v:fallback;
const validStyle=s=>typeof s==="string"&&Object.hasOwn(colors,s);
export function readRange(x,count){
  return Number.isInteger(x?.first)&&Number.isInteger(x.last)&&x.first>=0&&x.last>=x.first&&x.last<count?
    {first:x.first,last:x.last}:null;
}
export function rememberedTempo(doc,selection){
  const record=speedFor(previous(doc.documentId),{...selection,hand:"both",score:layoutFor(doc).score});
  const suggested=({new:60,return:75,regular:90})[learner().level];
  return clamp(record?.comfortable??record?.tempo,40,120,suggested??70);
}
export function preferences(raw={},count=0){
  const styles=Array.isArray(raw?.styles)?raw.styles.filter(x=>readRange(x,count)&&validStyle(x.style)).slice(-64)
    .map(x=>({...readRange(x,count),style:x.style})):[];
  return {left:clamp(raw?.left,5,12,9),density:clamp(raw?.density,0,2,1),tempo:clamp(raw?.tempo,40,120,70),
    style:validStyle(raw?.style)?raw.style:"source",styles};
}
export function rememberHands(session){
  const {left,density,tempo}=session.config;
  try{localStorage.setItem(personal(),JSON.stringify({left,right:session.span,density,tempo}));}catch{}
}
export function bookFor(doc,initial,preferred,meta,window){
  const score=layoutFor(doc).score;
  const count=doc.barCount();
  const book=doc.provenance?.piano17;
  const saved=book?.format===1&&book.source===score?book:null;
  let own;
  try{own=JSON.parse(localStorage.getItem(personal())||"null");}catch{}
  const span=clamp(saved?.span??own?.right??meta?.span,5,12,9);
  const range=readRange(saved,count)??readRange(window,count)??{first:0,last:Math.min(3,count-1)};
  const raw=saved?.config??{...defaults,left:span,tempo:rememberedTempo(doc,range),...own};
  const tags=Array.isArray(saved?.tags)?saved.tags.filter(t=>readRange(t,count)&&typeof t.title==="string")
    .slice(-100).map(t=>({...readRange(t,count),title:t.title.slice(0,52)})):[];
  return {...range,voicing:saved&&saved.voicing!==18?17:18,pinned:null,source:score,span,level:clamp(saved?.level??initial,0,2,1),
    hand:saved?.hand==="right"?"right":"left",mode:saved?.mode??preferred,
    config:preferences(raw,count),tags,sections23:saved?.sections23,variants:new Map(),archive:Array.isArray(saved?.variants)?saved.variants.slice(0,16):[],
    courses:Array.isArray(saved?.courses)?saved.courses.slice(0,24):[],manual:saved?.manual===true,
    at:clamp(saved?.at,0,86400000,0),existing:!!saved,tomorrow:saved?.tomorrow};
}

export function variantId(session,astra){
  const {mode,level,span,config}=session;
  const prefix=astra?mode+(mode==="hybrid"?"-2-":"-"):"";
  const base=prefix+level+"-"+span;
  return config.left===span&&config.density===1&&config.style==="source"&&!config.styles.length?base:
    base+JSON.stringify([config.left,config.density,config.style,config.styles]);
}
export function restoreVariant(score,current,initial,session){
  const entry=session.archive.find(x=>x?.id===current.variant);
  current.dismissed=new Set(Array.isArray(entry?.dismissed)?entry.dismissed.filter(x=>typeof x==="string").slice(0,500):[]);
  if(!entry)return session.existing?[initial]:restoreVersions(score,current.id,initial);
  const history=[initial];
  if(Array.isArray(entry.edits))for(const edit of entry.edits.slice(0,64)){
    try{
      if(!readRange(edit?.selection,score.bars.length))throw Error();
      history.push({...applyEdits(score,history.at(-1),edit.selection,edit.changes),edit});
    }catch{current.incompatible=true;break;}
  }
  return history;
}
// Carry accepted melody edits to a newly created accompaniment. Renumber
// note ids by replaying just the right hand, without copying bass edits.
export function carryMelody(score,history,base){
  const next=[base];
  for(let i=1;i<history.length;i++){
    const {selection,changes}=history[i].edit;
    if(selection.hand!=="right")continue;
    const current=next.at(-1);
    const old=history[i-1].notes.filter(n=>n.hand==="right");
    const fresh=current.notes.filter(n=>n.hand==="right");
    if(old.length!==fresh.length||old.some((n,j)=>n.pitch!==fresh[j].pitch||n.startBeat!==fresh[j].startBeat||
      n.durationBeats!==fresh[j].durationBeats||n.velocity!==fresh[j].velocity))throw Error("Мелодии различаются.");
    const ids=new Map(old.map((n,j)=>[n.id,fresh[j].id]));
    const edit={selection,changes:changes.map(row=>({...row,revision:current.revision,
      keep:row.keep.map(id=>ids.get(id)),review:row.review.map(id=>ids.get(id))}))};
    next.push({...applyEdits(score,current,selection,edit.changes),edit});
  }
  return next;
}
export function setBook(doc,piano17){
  doc.setIdentity({documentId:doc.documentId,revision:doc.revision,provenance:withPlan(doc.provenance,piano17)});
}
export function writeBook(app,session,current,position){
  if(!current?.history?.length||current.incompatible)return false;
  const {doc}=app;
  const {mode,span,level,config,source,tags,first,last,hand,manual,courses}=session;
  const at=Math.max(0,Math.round(position*1000));
  const variant=current.variant;
  const edits=current.history.slice(1).map(v=>v.edit);
  if(edits.length>64)return false;
  const record={id:variant,edits,dismissed:[...current.dismissed].slice(-500)};
  session.archive=[record,...session.archive.filter(v=>v?.id!==variant)].slice(0,16);
  const v=current.history.at(-1);
  const begin=doc.beatAtBarIndex(first),end=doc.beatAtBarIndex(Math.min(first+8,last+1));
  // A short, numeric preview lets the owner compare conflicting versions
  // without loading someone else's document over the local draft.
  const time=x=>doc.timeMap.beatToSeconds(x)-doc.timeMap.beatToSeconds(begin);
  const preview=v.notes.filter(n=>n.startBeat>=begin&&n.startBeat<end).slice(0,256).map(n=>
    [n.pitch,time(n.startBeat),time(Math.min(end,n.startBeat+n.durationBeats))-time(n.startBeat),n.velocity??72]);
  const prior=doc.provenance?.piano17;
  const carried=prior?.source===source?prior:null;
  const value={format:1,voicing:session.voicing,source,mode,level,span,first,last,hand,config,tags,sections23:session.sections23,manual,at,
    practice20:{...carried?.practice20,edition:session.edition20,control:session.goal20?.chosen?session.control20:undefined,goal:session.goal20??carried?.practice20?.goal},
    assignments:carried?.assignments??[],journeys:carried?.journeys??[],
    variants:session.archive,courses:carried?.courses??courses,preview,tomorrow:carried?.tomorrow??null};
  setBook(doc,JSON.parse(JSON.stringify(value)));
  return true;
}

export function saveBook(app){
  app.drafts.started();
  const stored=app.drafts.snapshot();
  if(app.library.linked())void app.library.schedule();
  return stored;
}
